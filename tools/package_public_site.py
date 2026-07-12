from __future__ import annotations

import argparse
import json
import subprocess
import tarfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
LOCAL_GD_ASSETS = PUBLIC / "local-assets" / "gd"
DIST = ROOT / "dist"


def tracked_public_files() -> list[Path]:
    result = subprocess.run(
        ["git", "ls-files", "-z", "--", "public"],
        cwd=ROOT,
        check=True,
        capture_output=True,
    )
    files = []
    for value in result.stdout.decode("utf-8").split("\0"):
        if not value:
            continue
        path = (ROOT / value).resolve()
        if PUBLIC.resolve() not in path.parents or not path.is_file():
            raise RuntimeError(f"Tracked public file is missing or unsafe: {value}")
        files.append(path)
    if not files or PUBLIC / "index.html" not in files or PUBLIC / ".htaccess" not in files:
        raise RuntimeError("The tracked public site is incomplete.")
    return files


def local_gd_asset_files() -> list[Path]:
    manifest_path = LOCAL_GD_ASSETS / "manifest.json"
    if not manifest_path.is_file():
        raise RuntimeError(
            "Local Geometry Dash assets are not prepared. Run tools/install_gd_textures.py first."
        )
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("version") != 1:
        raise RuntimeError("The local Geometry Dash texture manifest version is unsupported.")

    names = {
        str(sheet.get("image") or "")
        for sheet in manifest.get("sheets", [])
        if isinstance(sheet, dict)
    }
    standalone = manifest.get("standalone", {})
    if isinstance(standalone, dict):
        names.update(str(value or "") for value in standalone.values())
    names.discard("")
    if not names:
        raise RuntimeError("The local Geometry Dash texture manifest does not reference any images.")

    files = [manifest_path]
    for name in sorted(names):
        relative = Path(name)
        if relative.name != name or relative.suffix.lower() != ".png":
            raise RuntimeError(f"Unsafe Geometry Dash asset path in manifest: {name}")
        path = (LOCAL_GD_ASSETS / relative).resolve()
        if LOCAL_GD_ASSETS.resolve() not in path.parents or not path.is_file():
            raise RuntimeError(f"Geometry Dash asset is missing: {name}")
        if path.stat().st_size <= 0:
            raise RuntimeError(f"Geometry Dash asset is empty: {name}")
        files.append(path)
    return files


def normalized_tar_info(info: tarfile.TarInfo) -> tarfile.TarInfo:
    info.uid = 0
    info.gid = 0
    info.uname = ""
    info.gname = ""
    info.mtime = 0
    info.mode = 0o644
    return info


def build_archive(output: Path, include_gd_assets: bool) -> dict[str, object]:
    output = output.expanduser().resolve()
    if output == PUBLIC.resolve() or PUBLIC.resolve() in output.parents:
        raise RuntimeError("The deployment archive cannot be written inside public/.")
    output.parent.mkdir(parents=True, exist_ok=True)

    tracked = tracked_public_files()
    local_assets = local_gd_asset_files() if include_gd_assets else []
    files = tracked + local_assets
    seen = set()
    with tarfile.open(output, "w:gz", compresslevel=9) as archive:
        for path in files:
            arcname = path.relative_to(PUBLIC).as_posix()
            if arcname in seen:
                continue
            seen.add(arcname)
            archive.add(path, arcname=arcname, recursive=False, filter=normalized_tar_info)

    return {
        "output": output,
        "files": len(seen),
        "bytes": output.stat().st_size,
        "gdAssetFiles": len(local_assets),
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Package tracked GDNN public files, optionally including prepared local GD assets."
    )
    parser.add_argument(
        "--include-gd-assets",
        action="store_true",
        help="Include public/local-assets/gd in the deployment archive.",
    )
    parser.add_argument("--output", type=Path, help="Archive path. Defaults to dist/.")
    args = parser.parse_args()

    if args.output:
        output = args.output
    elif args.include_gd_assets:
        output = DIST / "gdnn-public-with-gd-assets.tar.gz"
    else:
        output = DIST / "gdnn-public.tar.gz"

    try:
        summary = build_archive(output, args.include_gd_assets)
    except (OSError, RuntimeError, subprocess.CalledProcessError, json.JSONDecodeError) as exc:
        raise SystemExit(f"Could not package GDNN: {exc}") from exc

    size_mb = summary["bytes"] / (1024 * 1024)
    print(f"Created {summary['output']}")
    print(f"Packaged {summary['files']} files ({size_mb:.2f} MB).")
    if summary["gdAssetFiles"]:
        print(f"Included {summary['gdAssetFiles']} locally prepared Geometry Dash asset files.")
        print("Anything uploaded from this archive will be publicly downloadable from the website.")
    else:
        print("Local Geometry Dash assets were not included.")


if __name__ == "__main__":
    main()
