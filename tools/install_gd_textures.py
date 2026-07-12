from __future__ import annotations

import argparse
import json
import os
import plistlib
import re
import shutil
import sys
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / "public" / "local-assets" / "gd"
APP_ID = "322170"
MANIFEST_VERSION = 1
OBJECT_MAP_URL = (
    "https://gist.githubusercontent.com/frqubit/"
    "39bf5e3c6a072096424d93055991d7f8/raw/"
    "128deaf5241ed7d3944b0b35e3b00d35cd106957/objectids.yml"
)
SHEETS = (
    ("GJ_GameSheet.plist", "GJ_GameSheet.png"),
    ("GJ_GameSheet02.plist", "GJ_GameSheet02.png"),
    ("GJ_GameSheetIcons.plist", "GJ_GameSheetIcons.png"),
)
STANDALONE = ("game_bg_01_001.png", "groundSquare_01_001.png")

# These keep the basic game textured even if the community object map is offline.
CORE_OBJECT_FRAMES = {
    1: "square_01_001.png",
    8: "spike_01_001.png",
    10: "portal_01_front_001.png",
    11: "portal_02_front_001.png",
    12: "portal_03_front_001.png",
    13: "portal_04_front_001.png",
    35: "bump_01_001.png",
    36: "ring_01_001.png",
    39: "spike_02_001.png",
    45: "portal_05_front_001.png",
    46: "portal_06_front_001.png",
    47: "portal_07_front_001.png",
    83: "square_08_001.png",
    88: "sawblade_01_001.png",
    89: "sawblade_02_001.png",
    98: "sawblade_03_001.png",
    99: "portal_08_front_001.png",
    101: "portal_09_front_001.png",
    103: "spike_03_001.png",
    111: "portal_10_front_001.png",
    140: "bump_03_001.png",
    141: "ring_03_001.png",
    183: "blade_b_01_001.png",
    184: "blade_b_02_001.png",
    185: "blade_b_03_001.png",
    186: "blade_01_001.png",
    187: "blade_02_001.png",
    188: "blade_03_001.png",
    200: "boost_01_001.png",
    201: "boost_02_001.png",
    202: "boost_03_001.png",
    203: "boost_04_001.png",
    286: "portal_11_front_001.png",
    287: "portal_12_front_001.png",
    392: "spike_04_001.png",
    660: "portal_13_front_001.png",
    1332: "bump_02_001.png",
    1333: "ring_02_001.png",
    1334: "boost_05_001.png",
    1705: "sawblade_01_001.png",
    1706: "sawblade_02_001.png",
    1707: "sawblade_03_001.png",
    2926: "portal_19_front_001.png",
    3004: "spiderRing_001.png",
    3005: "spiderBump_001.png",
}

DEFAULT_FRAMES = {
    "block": "square_01_001.png",
    "spike": "spike_01_001.png",
    "slope": "block001_slope_01_001.png",
    "saw": "blade_01_001.png",
    "hazard": "gdh_spike_01_001.png",
    "pad": "bump_01_001.png",
    "orb": "ring_01_001.png",
    "speed": "boost_02_001.png",
    "portal": "portal_03_front_001.png",
}

PLAYER_LAYERS = {
    "cube": ("player_01_001.png", "player_01_2_001.png"),
    "ship": ("ship_01_001.png", "ship_01_2_001.png"),
    "ball": ("player_ball_01_001.png", "player_ball_01_2_001.png"),
    "ufo": ("bird_01_001.png", "bird_01_2_001.png", "bird_01_3_001.png"),
    "wave": ("dart_01_001.png", "dart_01_2_001.png"),
    "swing": ("swing_01_001.png", "swing_01_2_001.png", "swing_01_extra_001.png"),
}


def parse_numbers(value: object) -> list[float]:
    return [float(item) for item in re.findall(r"-?\d+(?:\.\d+)?", str(value))]


def plist(path: Path) -> dict:
    # A few GD animation plists begin with a blank line before the XML declaration.
    return plistlib.loads(path.read_bytes().lstrip())


def registry_steam_path() -> Path | None:
    if sys.platform != "win32":
        return None
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as key:
            value, _ = winreg.QueryValueEx(key, "SteamPath")
        return Path(value)
    except (ImportError, FileNotFoundError, OSError):
        return None


def steam_roots() -> list[Path]:
    candidates: list[Path | None] = [
        Path(os.environ["STEAM_PATH"]) if os.environ.get("STEAM_PATH") else None,
        registry_steam_path(),
        Path(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")) / "Steam",
        Path(os.environ.get("PROGRAMFILES", r"C:\Program Files")) / "Steam",
    ]
    roots: list[Path] = []
    for candidate in candidates:
        if candidate and candidate.exists() and candidate not in roots:
            roots.append(candidate)
    return roots


def steam_libraries(root: Path) -> list[Path]:
    libraries = [root]
    config = root / "steamapps" / "libraryfolders.vdf"
    if not config.exists():
        return libraries
    text = config.read_text(encoding="utf-8", errors="ignore")
    for raw in re.findall(r'"path"\s+"([^"]+)"', text):
        candidate = Path(raw.replace(r"\\", "\\"))
        if candidate.exists() and candidate not in libraries:
            libraries.append(candidate)
    return libraries


def discover_resources(explicit: Path | None = None) -> Path:
    if explicit:
        path = explicit.expanduser().resolve()
        if path.name.lower() != "resources":
            path = path / "Resources"
        if (path / "GJ_GameSheet.plist").exists():
            return path
        raise FileNotFoundError(f"Geometry Dash resources were not found at {path}")

    for root in steam_roots():
        for library in steam_libraries(root):
            steamapps = library / "steamapps"
            manifest = steamapps / f"appmanifest_{APP_ID}.acf"
            if not manifest.exists():
                continue
            text = manifest.read_text(encoding="utf-8", errors="ignore")
            match = re.search(r'"installdir"\s+"([^"]+)"', text)
            install_name = match.group(1) if match else "Geometry Dash"
            resources = steamapps / "common" / install_name / "Resources"
            if (resources / "GJ_GameSheet.plist").exists():
                return resources.resolve()

    raise FileNotFoundError(
        "A Steam Geometry Dash install was not found. Pass --resources with its Resources folder."
    )


def atlas_manifest(resources: Path) -> tuple[list[dict[str, str]], dict[str, list[float | int]]]:
    sheets: list[dict[str, str]] = []
    frames: dict[str, list[float | int]] = {}
    for sheet_index, (plist_name, image_name) in enumerate(SHEETS):
        data = plist(resources / plist_name)
        sheets.append({"image": image_name})
        for name, value in data.get("frames", {}).items():
            rect = parse_numbers(value.get("textureRect"))
            size = parse_numbers(value.get("spriteSize"))
            source = parse_numbers(value.get("spriteSourceSize"))
            offset = parse_numbers(value.get("spriteOffset"))
            if min(len(rect), len(size), len(source), len(offset)) < 2 or len(rect) < 4:
                continue
            if min(size[0], size[1], source[0], source[1]) <= 0:
                continue
            frames[name] = [
                sheet_index,
                int(rect[0]),
                int(rect[1]),
                int(size[0]),
                int(size[1]),
                int(source[0]),
                int(source[1]),
                offset[0],
                offset[1],
                1 if value.get("textureRotated") else 0,
            ]
    return sheets, frames


def load_object_map(frames: dict[str, list[float | int]]) -> tuple[dict[str, str], str]:
    candidates: dict[int, list[str]] = {}
    source = "built-in core map"
    try:
        request = urllib.request.Request(
            OBJECT_MAP_URL,
            headers={"User-Agent": "GDNN local texture installer/1.0"},
        )
        with urllib.request.urlopen(request, timeout=20) as response:
            mapping_text = response.read().decode("utf-8", errors="ignore")
        source = OBJECT_MAP_URL
        for line in mapping_text.splitlines():
            match = re.fullmatch(r"\s*([^:#]+\.png)\s*:\s*(\d+)\s*", line)
            if not match:
                continue
            frame_name, object_id = match.group(1).strip(), int(match.group(2))
            if frame_name in frames:
                candidates.setdefault(object_id, []).append(frame_name)
    except (OSError, UnicodeError):
        pass

    for object_id, frame_name in CORE_OBJECT_FRAMES.items():
        if frame_name in frames:
            candidates.setdefault(object_id, []).append(frame_name)

    def score(name: str) -> tuple[int, int, str]:
        lowered = name.lower()
        penalties = sum(
            token in lowered
            for token in ("_color", "_glow", "_extra", "_2_001", "edit_")
        )
        return penalties, len(name), name

    return {
        str(object_id): min(names, key=score)
        for object_id, names in candidates.items()
        if names
    }, source


def animation_parts(resources: Path, file_name: str, animation_name: str) -> list[dict[str, object]]:
    data = plist(resources / file_name)
    animation = data.get("animationContainer", {}).get(animation_name, {})
    result = []
    for value in animation.values():
        position = parse_numbers(value.get("position"))
        scale = parse_numbers(value.get("scale"))
        flipped = parse_numbers(value.get("flipped"))
        if len(position) < 2 or len(scale) < 2 or len(flipped) < 2:
            continue
        result.append({
            "frame": value.get("texture", ""),
            "x": position[0],
            "y": position[1],
            "scaleX": scale[0],
            "scaleY": scale[1],
            "rotation": float(value.get("rotation", 0)),
            "flipX": bool(flipped[0]),
            "flipY": bool(flipped[1]),
            "z": int(float(value.get("zValue", 0))),
        })
    return sorted(result, key=lambda part: int(part["z"]))


def install(resources: Path | None = None, output: Path = DEFAULT_OUTPUT, quiet: bool = False) -> dict:
    resources = discover_resources(resources)
    output = output.resolve()
    output.mkdir(parents=True, exist_ok=True)

    sheets, frames = atlas_manifest(resources)
    object_frames, object_map_source = load_object_map(frames)
    defaults = {kind: frame for kind, frame in DEFAULT_FRAMES.items() if frame in frames}
    players = {
        mode: [frame for frame in layers if frame in frames]
        for mode, layers in PLAYER_LAYERS.items()
    }
    players = {mode: layers for mode, layers in players.items() if layers}
    composites = {
        "robot": animation_parts(resources, "Robot_AnimDesc.plist", "Robot_idle_001.png"),
        "spider": animation_parts(resources, "Spider_AnimDesc.plist", "Spider_idle_001.png"),
    }

    for _, image_name in SHEETS:
        shutil.copy2(resources / image_name, output / image_name)
    for image_name in STANDALONE:
        shutil.copy2(resources / image_name, output / image_name)

    manifest = {
        "version": MANIFEST_VERSION,
        "source": "Local Steam Geometry Dash Resources",
        "objectMapSource": object_map_source,
        "sheets": sheets,
        "standalone": {
            "background": STANDALONE[0],
            "ground": STANDALONE[1],
        },
        "frames": frames,
        "objectFrames": object_frames,
        "defaults": defaults,
        "players": players,
        "composites": composites,
    }
    temporary = output / "manifest.json.tmp"
    temporary.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    temporary.replace(output / "manifest.json")

    summary = {
        "resources": str(resources),
        "output": str(output),
        "frames": len(frames),
        "objects": len(object_frames),
    }
    if not quiet:
        print(f"Geometry Dash resources: {resources}")
        print(f"Installed {len(sheets)} atlases with {len(frames)} frames.")
        print(f"Mapped {len(object_frames)} Geometry Dash object IDs.")
        print(f"Local texture manifest: {output / 'manifest.json'}")
        print("The copied RobTop assets are local-only and are excluded from Git.")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Prepare a local GDNN texture manifest from an owned Steam Geometry Dash install."
    )
    parser.add_argument(
        "--resources",
        type=Path,
        help="Geometry Dash Resources directory, or the game directory that contains it.",
    )
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    try:
        install(args.resources, args.output, args.quiet)
    except (FileNotFoundError, OSError, plistlib.InvalidFileException) as exc:
        raise SystemExit(f"Could not install local Geometry Dash textures: {exc}") from exc


if __name__ == "__main__":
    main()
