#!/usr/bin/env python3
"""Keep the active Drooopy release and two rollback generations per service."""

from __future__ import annotations

import argparse
import json
import shutil
import time
from pathlib import Path


APP_ROOT = Path("/srv/drooopy")
KINDS = ("frontend", "backend")
KEEP_RELEASES = 3
MIN_AGE_SECONDS = 2 * 60 * 60


def release_directory(path: Path, releases: Path) -> Path:
    resolved = path.resolve(strict=True)
    if resolved.parent != releases or not resolved.is_dir():
        raise RuntimeError(f"release path is outside {releases}: {path}")
    return resolved


def protected_releases(root: Path, kind: str, releases: Path) -> set[Path]:
    current_link = root / kind / "current"
    if not current_link.is_symlink():
        raise RuntimeError(f"missing current release link: {current_link}")
    current = release_directory(current_link, releases)
    protected = {current}
    ancestor = current
    for _ in range(KEEP_RELEASES - 1):
        metadata = ancestor / ".deploy.json"
        if not metadata.is_file():
            break
        previous_name = json.loads(metadata.read_text()).get("previous_path")
        if not previous_name:
            break
        previous = release_directory(Path(previous_name), releases)
        if previous in protected:
            break
        protected.add(previous)
        ancestor = previous
    return protected


def plan(root: Path, now: float | None = None,
         kinds: tuple[str, ...] = KINDS) -> dict[str, list[Path]]:
    now = time.time() if now is None else now
    result: dict[str, list[Path]] = {}
    for kind in kinds:
        releases = (root / kind / "releases").resolve(strict=True)
        entries = [
            path for path in releases.iterdir()
            if path.is_dir() and not path.is_symlink()
        ]
        protected = protected_releases(root, kind, releases)
        if not protected.issubset(set(entries)):
            raise RuntimeError(f"protected release is missing for {kind}")
        keep = set(protected)
        for path in sorted(entries, key=lambda item: item.stat().st_mtime, reverse=True):
            if len(keep) >= KEEP_RELEASES:
                break
            keep.add(path)
        result[kind] = [
            path for path in entries
            if path not in keep and now - path.stat().st_mtime >= MIN_AGE_SECONDS
        ]
    return result


def prune(root: Path, apply: bool, kinds: tuple[str, ...] = KINDS) -> None:
    candidates = plan(root, kinds=kinds)
    for kind in kinds:
        paths = candidates[kind]
        print(f"{kind}: {len(paths)} old releases", flush=True)
        for path in sorted(paths):
            print(f"  {'remove' if apply else 'would remove'} {path.name}", flush=True)
            if apply:
                # Recheck the active and rollback links in case a deploy switched them.
                if path not in plan(root, kinds=kinds)[kind]:
                    raise RuntimeError(f"release became protected: {path}")
                shutil.rmtree(path)

    if "frontend" not in kinds:
        return
    cache_root = root / "shared" / "next-cache"
    if cache_root.is_dir():
        remaining = {path.name for path in (root / "frontend" / "releases").iterdir()}
        for path in cache_root.iterdir():
            if (path.is_dir() and not path.is_symlink() and path.name not in remaining
                    and time.time() - path.stat().st_mtime >= MIN_AGE_SECONDS):
                print(f"  {'remove' if apply else 'would remove'} orphaned cache {path.name}", flush=True)
                if apply:
                    shutil.rmtree(path)
    if not apply:
        return
    staging_root = Path("/srv/drooopy/frontend-actions/staging")
    if staging_root.is_dir():
        for path in staging_root.iterdir():
            if (path.is_dir() and not path.is_symlink()
                    and time.time() - path.stat().st_mtime >= MIN_AGE_SECONDS):
                print(f"  remove stale build {path.name}", flush=True)
                shutil.rmtree(path)
    static_root = Path("/var/www/drooopy-static")
    frontend_releases = root / "frontend" / "releases"
    retained_assets = set()
    for release in frontend_releases.iterdir():
        static_dir = release / ".next" / "static"
        if release.is_dir() and static_dir.is_dir():
            retained_assets.update(path.relative_to(static_dir) for path in static_dir.rglob("*")
                                  if path.is_file() and not path.is_symlink())
    if static_root.is_dir():
        cutoff = time.time() - MIN_AGE_SECONDS
        for path in static_root.rglob("*"):
            if path.is_file() and not path.is_symlink() and path.relative_to(static_root) not in retained_assets:
                if path.stat().st_mtime < cutoff:
                    path.unlink()
        for directory in sorted((path for path in static_root.rglob("*") if path.is_dir()),
                                key=lambda path: len(path.parts), reverse=True):
            try:
                directory.rmdir()
            except OSError:
                pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true", help="delete candidates after a dry run")
    parser.add_argument("--kind", choices=KINDS, action="append")
    args = parser.parse_args()
    prune(APP_ROOT, args.apply, tuple(args.kind) if args.kind else KINDS)
