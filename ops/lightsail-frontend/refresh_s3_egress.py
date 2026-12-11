#!/usr/bin/env python3
"""Keep only current us-east-1 S3 egress available to the Next.js service."""

from __future__ import annotations

import ipaddress
import json
import os
import socket
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path


UNIT_DIR = Path("/etc/systemd/system/drooopy-frontend.service.d")
DROPIN = UNIT_DIR / "zz-s3-egress.conf"
IP_RANGES_URL = "https://ip-ranges.amazonaws.com/ip-ranges.json"
S3_HOST = "drooopy-storage.s3.us-east-1.amazonaws.com"
FRONTEND_HEALTH = "http://127.0.0.1:8081/"


def command(*args: str, timeout: int = 60) -> None:
    subprocess.run(args, check=True, timeout=timeout, stdin=subprocess.DEVNULL,
                   stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def download_prefixes() -> list[str]:
    request = urllib.request.Request(IP_RANGES_URL,
                                     headers={"User-Agent": "Drooopy-Frontend-Egress/1.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        data = json.load(response)
    prefixes = {
        entry["ip_prefix"]
        for entry in data.get("prefixes", [])
        if entry.get("region") == "us-east-1" and entry.get("service") == "S3"
    }
    prefixes.update(
        entry["ipv6_prefix"]
        for entry in data.get("ipv6_prefixes", [])
        if entry.get("region") == "us-east-1" and entry.get("service") == "S3"
    )
    networks = sorted({str(ipaddress.ip_network(item, strict=True)) for item in prefixes})
    if not data.get("createDate") or not 1 <= len(networks) <= 256:
        raise RuntimeError("aws_s3_prefix_data_invalid")
    resolved = {ipaddress.ip_address(item[4][0]) for item in
                socket.getaddrinfo(S3_HOST, 443, type=socket.SOCK_STREAM)}
    if not resolved or any(not any(address in ipaddress.ip_network(net) for net in networks)
                           for address in resolved):
        raise RuntimeError("s3_dns_outside_official_prefixes")
    return networks


def render(prefixes: list[str]) -> str:
    lines = [
        "# Generated from the official AWS ip-ranges.json; do not edit by hand.",
        "[Service]",
        "IPAddressDeny=any",
        "IPAddressAllow=",
        "IPAddressAllow=localhost",
    ]
    lines.extend(f"IPAddressAllow={prefix}" for prefix in prefixes)
    return "\n".join(lines) + "\n"


def healthy() -> bool:
    request = urllib.request.Request(FRONTEND_HEALTH,
                                     headers={"User-Agent": "curl/8.5.0"})
    try:
        with urllib.request.urlopen(request, timeout=6) as response:
            return response.status == 200
    except Exception:
        return False


def write_atomic(content: str) -> None:
    UNIT_DIR.mkdir(mode=0o755, parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix=".zz-s3-egress.", dir=UNIT_DIR, text=True)
    try:
        with os.fdopen(fd, "w") as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(name, 0o644)
        os.chown(name, 0, 0)
        os.replace(name, DROPIN)
    finally:
        Path(name).unlink(missing_ok=True)


def restore(old: str | None) -> None:
    if old is None:
        DROPIN.unlink(missing_ok=True)
    else:
        write_atomic(old)
    command("/usr/bin/systemctl", "daemon-reload", timeout=30)
    command("/usr/bin/systemctl", "restart", "drooopy-frontend.service")
    if not healthy():
        raise RuntimeError("frontend_unhealthy_after_egress_rollback")


def main() -> int:
    if os.geteuid() != 0:
        raise RuntimeError("root_required")
    content = render(download_prefixes())
    previous = DROPIN.read_text() if DROPIN.exists() else None
    if previous == content:
        print("s3_egress_unchanged", flush=True)
        return 0
    write_atomic(content)
    try:
        command("/usr/bin/systemctl", "daemon-reload", timeout=30)
        command("/usr/bin/systemctl", "restart", "drooopy-frontend.service")
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline and not healthy():
            time.sleep(1)
        if not healthy():
            raise RuntimeError("frontend_health_failed_after_egress_update")
    except Exception:
        restore(previous)
        raise
    print("s3_egress_updated frontend_restart=healthy", flush=True)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"s3_egress_update_error: {exc}", flush=True)
        raise SystemExit(1)
