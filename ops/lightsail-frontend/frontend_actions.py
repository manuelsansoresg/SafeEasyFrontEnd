#!/usr/bin/env python3
"""Build exact main commits as an unprivileged user and request safe activation."""

from __future__ import annotations

import fcntl
import html
import json
import os
import re
import selectors
import shutil
import subprocess
import sys
import time
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urljoin, urlparse, urlunparse

sys.path.insert(0, "/opt/drooopy-deploy")
import drooopy_deploy as deploy


REPO = "manuelsansoresg/SafeEasyFrontEnd"
REPO_URL = "https://github.com/manuelsansoresg/SafeEasyFrontEnd.git"
RELEASES = Path("/srv/drooopy/frontend/releases")
ROOT = Path("/srv/drooopy/frontend-actions")
STAGING = ROOT / "staging"
MIRROR = ROOT / "mirror.git"
LOCK = ROOT / "deploy.lock"
NODE_BIN = Path("/opt/node-v24.12.0/bin")
BUILD_ENV = Path("/etc/drooopy-frontend-actions.env")
MAX_WAIT_SECONDS = 42 * 60
SHA = re.compile(r"[0-9a-f]{40}\Z")


def require(condition: bool, message: str) -> None:
    if not condition:
        raise RuntimeError(message)


def git(*args: str, timeout: int = 60, check=True) -> str:
    return subprocess.check_output(
        ["git", "-C", str(MIRROR), *args], text=True, timeout=timeout,
        stderr=subprocess.STDOUT,
    ).strip()


def latest_main() -> str:
    result = subprocess.check_output(
        ["git", "ls-remote", REPO_URL, "refs/heads/main"],
        text=True, timeout=30, stderr=subprocess.STDOUT,
    ).strip()
    return result.split()[0] if result else ""


def fetch_exact(sha: str) -> None:
    require(SHA.fullmatch(sha) is not None, "invalid_full_sha")
    if not MIRROR.exists():
        subprocess.run(["git", "init", "--bare", str(MIRROR)],
                       check=True, timeout=30, capture_output=True)
        git("remote", "add", "origin", REPO_URL)
    git("fetch", "--no-tags", "origin", "+refs/heads/main:refs/remotes/origin/main",
        timeout=180)
    head = git("rev-parse", "refs/remotes/origin/main")
    require(head == sha, f"superseded_by_main_{head[:12]}")
    git("cat-file", "-e", f"{sha}^{{commit}}")
    require(latest_main() == sha, "superseded_by_remote_main")


def service_info() -> tuple[str, Path]:
    active = subprocess.check_output(["systemctl", "is-active", "drooopy-frontend.service"],
                                     text=True).strip()
    enabled = subprocess.check_output(["systemctl", "is-enabled", "drooopy-frontend.service"],
                                      text=True).strip()
    require(active == "active" and enabled == "enabled", "frontend_service_not_active_and_enabled")
    props = subprocess.check_output(
        ["systemctl", "show", "drooopy-frontend.service", "-p", "User", "-p",
         "Group", "-p", "WorkingDirectory", "-p", "ExecStart"], text=True,
    )
    require("User=drooopy" in props and "Group=drooopy" in props,
            "unexpected_frontend_service_identity")
    require("WorkingDirectory=/srv/drooopy/frontend/current" in props,
            "unexpected_frontend_working_directory")
    require("npm start" in props and "--port 3000" in props, "unexpected_frontend_start_command")
    node = subprocess.check_output([str(NODE_BIN / "node"), "--version"], text=True).strip()
    npm = subprocess.check_output([str(NODE_BIN / "npm"), "--version"], text=True).strip()
    require(node.startswith("v24."), "node_24_required")
    return f"node={node} npm={npm}", Path("/srv/drooopy/frontend/current")


def environment_check() -> dict[str, str]:
    subprocess.run(["sudo", "-n", "/usr/local/sbin/refresh-drooopy-frontend-env"],
                   check=True, timeout=15, stdout=subprocess.DEVNULL)
    env_path = BUILD_ENV
    require(env_path.is_file() and os.access(env_path, os.R_OK), "frontend_environment_unreadable")
    values = deploy.env_file(env_path)
    require(values.get("API_INTERNAL_URL") == "http://127.0.0.1:8080",
            "unexpected_internal_api_url")
    require(values.get("NEXT_PUBLIC_SITE_URL") == "https://drooopy.com",
            "unexpected_public_site_url")
    for name in ("NEXT_PUBLIC_API_BASE_URL", "NEXT_PUBLIC_API_URL"):
        value = values.get(name, "")
        if value:
            require(value == "/api" or value == "https://drooopy.com/api",
                    f"unsafe_{name}")
    ws = values.get("NEXT_PUBLIC_WS_URL", "")
    if ws:
        parsed = urlparse(ws)
        require(parsed.scheme == "wss" and parsed.hostname in ("drooopy.com", "www.drooopy.com"),
                "unsafe_next_public_ws_url")
    return values


def check(sha: str, *, lock_held: bool = False) -> None:
    if lock_held:
        _check_locked(sha)
        return
    with LOCK.open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        _check_locked(sha)


def _check_locked(sha: str) -> None:
    node_info, current_link = service_info()
    values = environment_check()
    active_name = os.readlink(current_link)
    require(Path(active_name).name.startswith("frontend-") and "/releases/" in active_name,
            "invalid_current_release")
    require(deploy.health("http://127.0.0.1:8081/"), "local_frontend_unavailable")
    require(os.access(STAGING, os.W_OK | os.X_OK), "staging_directory_not_writable")
    require(os.access(ROOT, os.W_OK | os.X_OK), "deployment_directory_not_writable")
    require(os.access(ROOT / "npm-cache", os.W_OK | os.X_OK), "npm_cache_not_writable")
    sudo_rules = subprocess.check_output(["sudo", "-n", "-l"], text=True, timeout=15)
    require("activate-drooopy-frontend" in sudo_rules and
            "refresh-drooopy-frontend-env" in sudo_rules,
            "required_limited_sudo_rules_missing")
    frontend_resource_gate()
    require(deploy.health("https://drooopy.com/"), "public_frontend_unavailable")
    fetch_exact(sha)
    package = json.loads(git("show", f"{sha}:package.json"))
    scripts = package.get("scripts", {})
    require(all(scripts.get(key) for key in ("test", "build", "start")),
            "missing_frontend_scripts")
    require(scripts["build"] == "rm -rf .next/cache && next build",
            "unexpected_build_cache_cleanup")
    require("legacy-peer-deps=true" in git("show", f"{sha}:.npmrc"),
            "npm_legacy_peer_deps_missing")
    git("cat-file", "-e", f"{sha}:src/app/deploy-version/route.ts")
    print(f"check_ok sha={sha} active={Path(active_name).name} {node_info} env=valid", flush=True)


def frontend_resource_gate() -> None:
    available, swap_used = deploy.resources()
    disk = shutil.disk_usage("/srv/drooopy")
    require(available >= 1536 * 1024**2, "insufficient_available_memory")
    # The instance already has 2 GiB of configured swap. A small amount of
    # resident old pages is normal; build_command stops a build at 1.4 GiB.
    require(swap_used <= 1024 * 1024**2, "swap_pressure_too_high")
    require(disk.free >= 15 * 1024**3, "insufficient_disk")
    require(os.getloadavg()[0] <= 3.0, "cpu_load_too_high")
    for port in (8080, 3000, 5432):
        require(deploy.health(f"http://127.0.0.1:{port}/" if port != 5432 else None,
                              port=port), f"active_service_unavailable_{port}")


def run_command(argv: list[str], *, cwd: Path, env: dict[str, str], timeout: int,
                log: Path) -> None:
    proc = subprocess.Popen(argv, cwd=cwd, env=env, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT,
                            start_new_session=True)
    started = time.monotonic()
    selector = selectors.DefaultSelector()
    selector.register(proc.stdout, selectors.EVENT_READ)
    log.touch(mode=0o600, exist_ok=True)
    log.chmod(0o600)
    with log.open("a") as output:
        try:
            while proc.poll() is None:
                if time.monotonic() - started > timeout:
                    raise RuntimeError("build_timeout")
                available = 0
                swap_used = 0
                for item in Path("/proc/meminfo").read_text().splitlines():
                    key, value = item.split(":", 1)
                    if key == "MemAvailable":
                        available = int(value.split()[0]) * 1024
                    elif key == "SwapTotal":
                        swap_used += int(value.split()[0]) * 1024
                    elif key == "SwapFree":
                        swap_used -= int(value.split()[0]) * 1024
                if available < 300 * 1024**2 or swap_used > 1400 * 1024**2:
                    raise RuntimeError("build_resource_limit")
                for key, _ in selector.select(timeout=1):
                    chunk = os.read(key.fd, 8192)
                    if chunk:
                        if output.tell() < 8 * 1024 * 1024:
                            output.write(chunk[: 8 * 1024 * 1024 - output.tell()].decode(
                                "utf-8", "replace"))
                            output.flush()
                    else:
                        selector.unregister(key.fileobj)
                if proc.poll() is not None:
                    break
            remaining, _ = proc.communicate(timeout=5)
            if remaining and output.tell() < 8 * 1024 * 1024:
                output.write(remaining[: 8 * 1024 * 1024 - output.tell()].decode(
                    "utf-8", "replace"))
            if proc.returncode:
                raise RuntimeError(f"build_command_failed_{proc.returncode}")
        finally:
            if proc.poll() is None:
                os.killpg(proc.pid, 15)
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    os.killpg(proc.pid, 9)
                    proc.wait(timeout=5)
            selector.close()


def write_metadata(release: Path, sha: str, status: str,
                   previous: str | None = None) -> None:
    metadata = {"repo": REPO, "sha": sha, "created_at": datetime.now(timezone.utc).isoformat(),
                "status": status, "previous_path": previous}
    temporary = release / ".deploy.json.tmp"
    temporary.write_text(json.dumps(metadata, indent=2) + "\n")
    os.replace(temporary, release / ".deploy.json")


def build_release(sha: str, log: Path) -> Path:
    name = "frontend-" + sha + "-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex[:6]
    release = STAGING / name
    release.mkdir(mode=0o750)
    archive = subprocess.Popen(["git", "-C", str(MIRROR), "archive", "--format=tar", sha],
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    extracted = subprocess.run(["tar", "-x", "-C", str(release)], stdin=archive.stdout,
                               capture_output=True, timeout=60)
    archive.stdout.close()
    archive.wait(timeout=60)
    require(archive.returncode == 0 and extracted.returncode == 0, "git_archive_failed")
    write_metadata(release, sha, "preparing")

    env = os.environ.copy()
    env.update(deploy.env_file(BUILD_ENV))
    env.update({"NODE_ENV": "production", "NODE_OPTIONS": "--max-old-space-size=1400",
                "npm_config_cache": str(ROOT / "npm-cache"),
                "PATH": str(NODE_BIN) + ":/usr/local/bin:/usr/bin:/bin"})
    try:
        run_command([str(NODE_BIN / "npm"), "ci", "--include=dev", "--no-audit", "--no-fund"],
                    cwd=release, env=env, timeout=900, log=log)
        test_env = env | {"NODE_ENV": "test"}
        run_command([str(NODE_BIN / "npm"), "test"], cwd=release, env=test_env,
                    timeout=600, log=log)
        run_command([str(NODE_BIN / "npm"), "run", "build"], cwd=release, env=env,
                    timeout=1200, log=log)
        require((release / ".next" / "BUILD_ID").is_file(), "missing_next_build_id")
        write_metadata(release, sha, "validated")
        preview_frontend(release, env, sha)
        print(f"build_ok sha={sha} release={name}", flush=True)
        return release
    except Exception:
        if release.exists() and not release.is_symlink() and release.parent == STAGING:
            shutil.rmtree(release)
        raise
    finally:
        try:
            subprocess.run([str(NODE_BIN / "npm"), "cache", "clean", "--force",
                            "--cache", str(ROOT / "npm-cache")], check=True,
                           timeout=120, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            print("npm_cache_cleanup_failed", flush=True)


def preview_frontend(release: Path, env: dict[str, str], sha: str) -> None:
    process = subprocess.Popen(
        ["node", str(release / "node_modules/next/dist/bin/next"), "start",
         "--hostname", "127.0.0.1", "--port", "3300"],
        cwd=release, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    try:
        url = "http://127.0.0.1:3300/"
        if not deploy.wait_http(url, 45):
            raise RuntimeError("preview_health_failed")
        if not deploy.wait_version(url + "deploy-version", sha, 30):
            raise RuntimeError("preview_version_mismatch")
    finally:
        try:
            os.killpg(process.pid, 15)
        except ProcessLookupError:
            pass
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, 9)


def wait_job(process: subprocess.Popen[str], timeout: int = 360) -> str:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        line = process.stdout.readline() if process.stdout else ""
        if line:
            print(line.rstrip(), flush=True)
            if "activation_ok " in line:
                return line.strip()
            if "activation_failed " in line:
                raise RuntimeError(line.strip())
        elif process.poll() is not None:
            raise RuntimeError("activation_helper_exited")
        else:
            time.sleep(0.2)
    process.terminate()
    raise RuntimeError("activation_timeout")


def deploy_sha(sha: str) -> None:
    lock_file = LOCK.open("a")
    fcntl.flock(lock_file, fcntl.LOCK_EX | fcntl.LOCK_NB)
    check(sha, lock_held=True)
    active_sha = deploy.read_version("http://127.0.0.1:8081/deploy-version")
    if active_sha == sha and deploy.read_version("https://drooopy.com/deploy-version") == sha:
        print(f"already_active sha={sha}", flush=True)
        return
    log_dir = ROOT / "logs"
    log_dir.mkdir(exist_ok=True)
    log = log_dir / f"deploy-{sha}-{int(time.time())}.log"
    release = build_release(sha, log)
    require(latest_main() == sha, "superseded_before_activation")
    cmd = ["sudo", "-n", "/usr/local/sbin/activate-drooopy-frontend", sha, release.name]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, errors="replace")
    output = wait_job(proc)
    code = proc.wait(timeout=30)
    require(code == 0 and "activation_ok " in output, "activation_failed")
    local_health = deploy.health("http://127.0.0.1:8081/")
    local_sha = deploy.read_version("http://127.0.0.1:8081/deploy-version")
    require(local_health and local_sha == sha, "local_sha_verification_failed")
    require(deploy.read_version("https://drooopy.com/deploy-version") == sha,
            "public_sha_verification_failed")
    verify_public_routes(sha)
    print(f"deploy_ok sha={sha} release={release.name} log={log}", flush=True)


def verify_public_routes(sha: str) -> None:
    for route in ("/", "/login", "/api/business-types", "/api/backend/business-types"):
        request = urllib.request.Request("https://drooopy.com" + route,
                                        headers={"User-Agent": "curl/8.5.0"})
        with urllib.request.urlopen(request, timeout=20) as response:
            require(response.status == 200, f"public_route_failed_{route}_{response.status}")
            body = response.read(5 * 1024 * 1024)
            if route in ("/", "/login"):
                require(b"<html" in body.lower(), f"frontend_html_missing_{route}")
            elif route.startswith("/api"):
                require(response.headers.get_content_type() == "application/json",
                        f"api_content_type_invalid_{route}")
    version = deploy.read_version("https://drooopy.com/deploy-version")
    require(version == sha, "public_version_mismatch")
    request = urllib.request.Request("https://drooopy.com/",
                                    headers={"User-Agent": "curl/8.5.0"})
    with urllib.request.urlopen(request, timeout=20) as response:
        markup = response.read(8 * 1024 * 1024).decode("utf-8", "replace")
    links = [html.unescape(match) for match in re.findall(r"(?:src|href)=[\"']([^\"']+)", markup)]
    for extension in (".js", ".css"):
        asset = next((value for value in links
                      if value.startswith("/_next/static/") and extension in value.split("?", 1)[0]), None)
        require(asset is not None, f"missing_static_{extension}")
        request = urllib.request.Request(urljoin("https://drooopy.com", asset),
                                        headers={"User-Agent": "curl/8.5.0"})
        with urllib.request.urlopen(request, timeout=20) as response:
            require(response.status == 200, f"static_asset_failed_{extension}_{response.status}")
    image = next((value for value in links if value.startswith("/_next/image/")), None)
    require(image is not None, "missing_frontend_image")
    parsed = urlparse(image)
    query = parse_qs(parsed.query)
    query["w"] = ["640"]
    query["q"] = ["75"]
    image_url = urlunparse(parsed._replace(query=urlencode(query, doseq=True)))
    request = urllib.request.Request(urljoin("https://drooopy.com", image_url),
                                    headers={"User-Agent": "curl/8.5.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        require(response.status == 200 and response.headers.get_content_type().startswith("image/"),
                "optimized_image_failed")


def main() -> int:
    if len(sys.argv) != 3 or sys.argv[1] not in ("check", "deploy") or not SHA.fullmatch(sys.argv[2]):
        print("usage: frontend_actions.py {check|deploy} <40-character-sha>", file=sys.stderr)
        return 2
    try:
        if sys.argv[1] == "check":
            check(sys.argv[2])
        else:
            deploy_sha(sys.argv[2])
        return 0
    except (RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired,
            OSError, json.JSONDecodeError, BlockingIOError) as exc:
        print(f"frontend_deploy_error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
