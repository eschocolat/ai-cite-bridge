#!/usr/bin/env python3
"""Build the Chrome-loadable bundle and a Chrome Web Store upload ZIP.

Usage: python3 scripts/package.py

Outputs
  dist/ai-cite-bridge/                 → "Load unpacked" this folder in chrome://extensions
  dist/releases/ai-cite-bridge-v<ver>.zip → upload to the Chrome Web Store developer dashboard
  dist/releases/ai-cite-bridge-v<ver>.zip.sha256

The bundle contains only runtime files (manifest at the ZIP root). Tests,
node_modules, docs and scripts are never packaged.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
DIST = ROOT / "dist"
BUNDLE = DIST / "ai-cite-bridge"
RELEASES = DIST / "releases"

REQUIRED_INJECTED = ["lib/extractor-core.js", "lib/site-adapters.js", "content/content.js"]
FIXED_ZIP_TIME = (2026, 12, 17, 0, 0, 0)


def fail(msg: str) -> None:
    print(f"[package] ERROR: {msg}", file=sys.stderr)
    sys.exit(1)


def validate(manifest: dict) -> list[str]:
    errors: list[str] = []
    if manifest.get("manifest_version") != 3:
        errors.append("manifest_version must be 3")
    perms = set(manifest.get("permissions", []))
    if perms != {"activeTab", "storage", "scripting"}:
        errors.append(f"unexpected permissions: {sorted(perms)}")
    for forbidden in ("host_permissions", "content_scripts", "web_accessible_resources", "background"):
        if forbidden in manifest:
            errors.append(f"unexpected manifest key: {forbidden}")

    popup_rel = manifest["action"]["default_popup"]
    if not (SRC / popup_rel).is_file():
        errors.append(f"missing popup: {popup_rel}")
    for size, rel in manifest.get("icons", {}).items():
        if not (SRC / rel).is_file():
            errors.append(f"missing icon {size}: {rel}")
    for rel in REQUIRED_INJECTED:
        if not (SRC / rel).is_file():
            errors.append(f"missing injected file: {rel}")

    popup_html = (SRC / popup_rel).read_text(encoding="utf-8")
    for ref in re.findall(r'<script src="([^"]+)"', popup_html):
        target = (SRC / popup_rel).parent / ref
        if not target.is_file():
            errors.append(f"popup references missing script: {ref}")
    for ref in re.findall(r'<link rel="stylesheet" href="([^"]+)"', popup_html):
        target = (SRC / popup_rel).parent / ref
        if not target.is_file():
            errors.append(f"popup references missing stylesheet: {ref}")
    if re.search(r"<script>", popup_html):
        errors.append("inline <script> found in popup.html (MV3 CSP)")
    return errors


def collect_files() -> list[Path]:
    skip_names = {".DS_Store", "Thumbs.db"}
    files = []
    for p in sorted(SRC.rglob("*")):
        if p.is_dir():
            continue
        if p.name in skip_names or p.suffix in (".map", ".md"):
            continue
        if any(part.startswith(".") or part == "__MACOSX" for part in p.relative_to(SRC).parts):
            continue
        files.append(p)
    return files


def write_zip(files: list[Path], zip_path: Path) -> None:
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for p in files:
            arcname = p.relative_to(SRC).as_posix()
            info = zipfile.ZipInfo(arcname, date_time=FIXED_ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (0o644 & 0xFFFF) << 16
            zf.writestr(info, p.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)


def main() -> None:
    manifest_path = SRC / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    errors = validate(manifest)
    if errors:
        for e in errors:
            print(f"[package] ERROR: {e}", file=sys.stderr)
        sys.exit(1)

    if DIST.exists():
        shutil.rmtree(DIST)
    BUNDLE.mkdir(parents=True)

    files = collect_files()
    for p in files:
        dest = BUNDLE / p.relative_to(SRC)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, dest)

    version = manifest["version"]
    zip_path = RELEASES / f"ai-cite-bridge-v{version}.zip"
    write_zip(files, zip_path)
    digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    (RELEASES / f"ai-cite-bridge-v{version}.zip.sha256").write_text(f"{digest}  {zip_path.name}\n", encoding="utf-8")

    total_raw = sum(p.stat().st_size for p in files)
    print(f"[package] built {BUNDLE}")
    print(f"[package] {len(files)} files, {total_raw / 1024:.1f} KB raw")
    for p in files:
        print(f"  {p.relative_to(SRC).as_posix():40s} {p.stat().st_size:>8d} B")
    print(f"[package] zip: {zip_path} ({zip_path.stat().st_size} B)")
    print(f"[package] sha256: {digest}")


if __name__ == "__main__":
    main()
