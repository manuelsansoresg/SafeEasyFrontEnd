#!/usr/bin/env python3
"""Root-only atomic frontend activation and rollback controller."""

from __future__ import annotations

import hashlib
import grp
import json
import os
import pwd
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


APP = Path("/srv/drooopy/frontend")
RELEASES = APP / "releases"
STAGING = Path("/srv/drooopy/frontend-actions/staging")
INCOMING = APP / "incoming"
STATIC = Path("/var/www/drooopy-static")
CACHE_ROOT = Path("/srv/drooopy/shared/next-cache")
REPO_URL = "https://github.com/manuelsansoresg/SafeEasyFrontEnd.git"
SHA = re.compile(r"[0-9a-f]{40}\Z")
NAME = re.compile(r"frontend-[0-9a-f]{40}-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{6}\Z")
DROOOPY_UID = pwd.getpwnam("drooopy").pw_uid
DROOOPY_GID = grp.getgrnam("drooopy").gr_gid
WWW_DATA_GID = grp.getgrnam("www-data").gr_gid


def run(*args: str, timeout=45) -> None:
    subprocess.run(args, check=True, timeout=timeout, stdin=subprocess.DEVNULL,
                   stdout=subprocess.DEVNULL)


def main_sha() -> str:
    output = subprocess.check_output(["/usr/bin/git", "ls-remote", REPO_URL,
                                      "refs/heads/main"], text=True,
                                     timeout=30, stderr=subprocess.DEVNULL).strip()
    return output.split()[0] if output else ""


def safe_release(sha: str, name: str) -> Path:
    if not SHA.fullmatch(sha) or not NAME.fullmatch(name) or not name.startswith("frontend-" + sha + "-"):
        raise RuntimeError("invalid_release_identity")
    path = STAGING / name
    if path.is_symlink() or not path.is_dir() or path.resolve().parent != STAGING.resolve():
        raise RuntimeError("unsafe_release_path")
    if not (path / ".next" / "BUILD_ID").is_file():
        raise RuntimeError("release_build_id_missing")
    metadata = json.loads((path / ".deploy.json").read_text())
    if metadata.get("sha") != sha or metadata.get("status") != "validated":
        raise RuntimeError("release_metadata_mismatch")
    return path


def copy_assets(release: Path) -> None:
    source = release / ".next" / "static"
    if not source.is_dir() or not STATIC.is_dir():
        raise RuntimeError("missing_static_assets")
    for original in source.rglob("*"):
        if original.is_symlink():
            raise RuntimeError("static_symlink_denied")
        if not original.is_file():
            continue
        relative = original.relative_to(source)
        target = STATIC / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            if target.is_symlink() or hashlib.sha256(original.read_bytes()).digest() != hashlib.sha256(target.read_bytes()).digest():
                raise RuntimeError("static_asset_collision")
            continue
        temporary = target.with_name(target.name + ".tmp-" + os.urandom(6).hex())
        try:
            shutil.copyfile(original, temporary)
            os.chown(temporary, 0, WWW_DATA_GID)
            os.chmod(temporary, 0o644)
            os.replace(temporary, target)
        finally:
            temporary.unlink(missing_ok=True)
    for directory in [STATIC, *[p for p in STATIC.rglob("*") if p.is_dir() and not p.is_symlink()]]:
        os.chown(directory, 0, WWW_DATA_GID)
        os.chmod(directory, 0o755)


def prepare_release(release: Path) -> None:
    cache = release / ".next" / "cache"
    shared_cache = CACHE_ROOT / release.name
    if cache.is_symlink():
        if cache.resolve() != shared_cache:
            raise RuntimeError("unexpected_release_cache_symlink")
    elif cache.exists():
        if shared_cache.exists():
            raise RuntimeError("shared_cache_collision")
        os.replace(cache, shared_cache)
        cache.symlink_to(shared_cache)
    else:
        shared_cache.mkdir(mode=0o2770)
        cache.symlink_to(shared_cache)
    release_root = release.resolve(strict=True)
    for directory, subdirs, files in os.walk(release, followlinks=False):
        current = Path(directory)
        if current == release / ".next" / "cache":
            continue
        for name in list(subdirs):
            item = current / name
            if item.is_symlink():
                if item == cache and item.resolve() == shared_cache.resolve():
                    subdirs.remove(name)
                    continue
                if not os.path.isabs(os.readlink(item)):
                    try:
                        item.resolve(strict=True).relative_to(release_root)
                    except (OSError, ValueError):
                        raise RuntimeError("release_directory_symlink_target_denied") from None
                    subdirs.remove(name)
                    continue
                raise RuntimeError("release_directory_symlink_denied")
        os.chown(current, -1, DROOOPY_GID)
        os.chmod(current, 0o750)
        for name in files:
            item = current / name
            if item.is_symlink():
                if os.path.isabs(os.readlink(item)):
                    raise RuntimeError("release_symlink_denied")
                try:
                    item.resolve(strict=True).relative_to(release_root)
                except (OSError, ValueError):
                    raise RuntimeError("release_symlink_target_denied") from None
                continue
            os.chown(item, -1, DROOOPY_GID)
            mode = item.stat().st_mode
            os.chmod(item, 0o750 if mode & 0o111 else 0o640)
    for directory, _, files in os.walk(shared_cache):
        current = Path(directory)
        os.chown(current, DROOOPY_UID, DROOOPY_GID)
        os.chmod(current, 0o2770)
        for name in files:
            item = current / name
            if item.is_symlink():
                raise RuntimeError("cache_symlink_denied")
            os.chown(item, DROOOPY_UID, DROOOPY_GID)
            os.chmod(item, 0o660)


def write_metadata(release: Path, sha: str, status: str, previous: Path | None) -> None:
    metadata = {"repo": "manuelsansoresg/SafeEasyFrontEnd", "sha": sha,
                "status": status, "previous_path": str(previous) if previous else None}
    temporary = release / ".deploy.json.tmp"
    temporary.write_text(json.dumps(metadata, indent=2) + "\n")
    os.chown(temporary, -1, DROOOPY_GID)
    os.chmod(temporary, 0o640)
    os.replace(temporary, release / ".deploy.json")


def switch(release: Path) -> None:
    temporary = APP / ".current.actions.next"
    temporary.unlink(missing_ok=True)
    temporary.symlink_to(release)
    os.replace(temporary, APP / "current")


def fetch_version(url: str) -> str:
    request = urllib.request.Request(url, headers={"Cache-Control": "no-cache",
                                                   "User-Agent": "curl/8.5.0"})
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            if response.status != 200 or "no-store" not in response.headers.get("Cache-Control", ""):
                return ""
            return json.load(response).get("sha", "")
    except (urllib.error.URLError, TimeoutError, ValueError):
        return ""


def wait_expected(sha: str | None, seconds=50) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen("http://127.0.0.1:8081/", timeout=4) as response:
                local_ok = 200 <= response.status < 400
        except Exception:
            local_ok = False
        local_sha = fetch_version("http://127.0.0.1:8081/api/deploy-version") if local_ok else ""
        public_sha = fetch_version("https://drooopy.com/api/deploy-version") if local_ok else ""
        if local_ok and ((sha and local_sha == sha and public_sha == sha) or
                         (sha is None and (not public_sha or local_sha == public_sha))):
            return True
        time.sleep(1)
    return False


def restore(previous: Path) -> None:
    switch(previous)
    run("/usr/bin/systemctl", "restart", "drooopy-frontend.service")
    previous_sha = ""
    meta = previous / ".deploy.json"
    if meta.is_file():
        previous_sha = json.loads(meta.read_text()).get("sha", "")
    # Releases predating the version endpoint cannot prove their SHA over HTTP.
    # Require the SHA only when that release actually contains the endpoint.
    has_version_endpoint = (previous / "src/app/api/deploy-version/route.ts").is_file()
    if not wait_expected(previous_sha if has_version_endpoint else None):
        raise RuntimeError("rollback_health_failed")


def activate(sha: str, name: str) -> None:
    staged = safe_release(sha, name)
    current_link = APP / "current"
    if not current_link.is_symlink():
        raise RuntimeError("current_link_missing")
    previous = current_link.resolve(strict=True)
    if previous.name == name:
        raise RuntimeError("release_already_active")
    if main_sha() != sha:
        raise RuntimeError("superseded_before_activation")
    incoming = INCOMING / name
    if incoming.exists() or incoming.is_symlink():
        raise RuntimeError("incoming_release_collision")
    INCOMING.mkdir(mode=0o700, exist_ok=True)
    os.chown(INCOMING, 0, 0)
    os.chmod(INCOMING, 0o700)
    os.replace(staged, incoming)
    release = incoming
    try:
        copy_assets(release)
        prepare_release(release)
        if main_sha() != sha:
            raise RuntimeError("superseded_before_activation")
        final_release = RELEASES / name
        if final_release.exists() or final_release.is_symlink():
            raise RuntimeError("final_release_collision")
        write_metadata(release, sha, "active", previous)
        os.replace(release, final_release)
    except Exception:
        if release.exists() and not release.is_symlink() and release.parent == INCOMING:
            shutil.rmtree(release)
        raise
    release = final_release
    switch(release)
    try:
        run("/usr/bin/systemctl", "restart", "drooopy-frontend.service")
        if not wait_expected(sha):
            raise RuntimeError("post_activation_version_check_failed")
        run("/usr/bin/python3", "/opt/drooopy-deploy/prune_releases.py", "--apply",
            "--kind", "frontend", timeout=180)
        print(f"activation_ok sha={sha} release={name}", flush=True)
    except Exception as exc:
        restore(previous)
        print(f"activation_failed {exc}; restored={previous.name}", flush=True)
        raise


def rollback_current() -> None:
    link = APP / "current"
    if not link.is_symlink():
        raise RuntimeError("current_link_missing")
    current = link.resolve(strict=True)
    metadata = json.loads((current / ".deploy.json").read_text())
    previous_value = metadata.get("previous_path")
    if not previous_value:
        raise RuntimeError("no_previous_release")
    previous = Path(previous_value).resolve(strict=True)
    if previous.parent != RELEASES.resolve() or not (previous / ".next" / "BUILD_ID").is_file():
        raise RuntimeError("unsafe_previous_release")
    previous_sha = ""
    previous_metadata = previous / ".deploy.json"
    if previous_metadata.is_file():
        previous_sha = json.loads(previous_metadata.read_text()).get("sha", "")
    switch(previous)
    try:
        run("/usr/bin/systemctl", "restart", "drooopy-frontend.service")
        if not wait_expected(previous_sha or None):
            raise RuntimeError("rollback_health_failed")
        print(f"rollback_ok active={previous.name} sha={previous_sha or 'unknown'}", flush=True)
    except Exception:
        switch(current)
        run("/usr/bin/systemctl", "restart", "drooopy-frontend.service")
        if not wait_expected(metadata.get("sha")):
            raise RuntimeError("rollback_and_restore_failed")
        raise


def recovery_self_test() -> None:
    """Force a staged version-check failure and exercise activation rollback in temp paths."""
    import tempfile
    with tempfile.TemporaryDirectory(prefix="drooopy-frontend-recovery-") as temp:
        root = Path(temp)
        app = root / "frontend"
        releases = app / "releases"
        staging = root / "actions" / "staging"
        incoming = app / "incoming"
        releases.mkdir(parents=True)
        staging.mkdir(parents=True)
        old_sha = "a" * 40
        new_sha = "b" * 40
        old = releases / "old-release"
        old.mkdir()
        (old / ".deploy.json").write_text(json.dumps({"sha": old_sha, "status": "active"}))
        new_name = f"frontend-{new_sha}-20261210T000000Z-a1b2c3"
        staged = staging / new_name
        (staged / ".next").mkdir(parents=True)
        (staged / ".next" / "BUILD_ID").write_text("test\n")
        (staged / ".deploy.json").write_text(json.dumps({"sha": new_sha, "status": "validated"}))
        (app / "current").symlink_to(old)

        globals_before = {key: globals()[key] for key in
                          ("APP", "RELEASES", "STAGING", "INCOMING", "main_sha",
                           "copy_assets", "prepare_release", "run", "wait_expected")}
        try:
            globals().update({"APP": app, "RELEASES": releases, "STAGING": staging,
                              "INCOMING": incoming, "main_sha": lambda: new_sha,
                              "copy_assets": lambda _release: None,
                              "prepare_release": lambda _release: None,
                              "run": lambda *args, timeout=45: None,
                              "wait_expected": lambda value, seconds=50: value in (None, old_sha)})
            try:
                activate(new_sha, new_name)
            except RuntimeError as exc:
                if str(exc) != "post_activation_version_check_failed":
                    raise
            else:
                raise RuntimeError("recovery_self_test_expected_activation_failure")
            if (app / "current").resolve() != old:
                raise RuntimeError("recovery_self_test_restore_failed")
            if not (releases / new_name).is_dir():
                raise RuntimeError("recovery_self_test_release_missing")
        finally:
            globals().update(globals_before)
    print("recovery_self_test_ok", flush=True)


def main() -> int:
    if len(sys.argv) == 2 and sys.argv[1] == "--rollback":
        try:
            rollback_current()
            return 0
        except Exception as exc:
            print(f"rollback_error {exc}", file=sys.stderr)
            return 1
    if len(sys.argv) == 2 and sys.argv[1] == "--recovery-self-test":
        recovery_self_test()
        return 0
    if len(sys.argv) != 3:
        print("usage: activate-drooopy-frontend.py <sha> <release-name>", file=sys.stderr)
        return 2
    try:
        activate(sys.argv[1], sys.argv[2])
        return 0
    except Exception as exc:
        print(f"activation_error {exc}", file=sys.stderr, flush=True)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
