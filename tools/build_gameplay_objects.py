from __future__ import annotations

import json
import re
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public" / "data" / "gameplay-objects.js"
SOURCE = (
    "https://raw.githubusercontent.com/entity12208/EditorAI/"
    "b3f4248c98fc219af74bf14c877d9762b0115db1/resources/object_ids.json"
)
COLLISION_SOURCE = (
    "https://raw.githubusercontent.com/Alphalaneous/Tinker/"
    "e5fb7fe66b66228b31530081ca2e8fc5c4c29192/"
    "src/modules/ObjectSummary/ObjectList.cpp"
)

# Legacy and unlisted slopes do not all have names in the texture-ID table.
SLOPE_IDS = {
    289, 291, 294, 295, 305, 307, 321, 323, 326, 327, 331, 333,
    337, 339, 343, 345, 349, 351, 353, 355, 371, 372, 483, 484,
    492, 493, 651, 652, 665, 666, 673, 674, 711, 712, 726, 727,
    728, 729, 886, 887, 1338, 1339, 1341, 1342, 1344, 1345,
    1743, 1744, 1745, 1746, 1747, 1748, 1749, 1750, 1906, 1907,
}

ROUND_HAZARD_TOKENS = (
    "sawblade", "blade", "gear", "round", "circle", "monster",
    "beast", "bat", "fireball", "scythe",
)


def load_url(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "GDNN object builder/2.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


def load_objects() -> dict[str, int]:
    data = json.loads(load_url(SOURCE))
    return {str(name): int(object_id) for name, object_id in data.items()}


def collision_ids(array_name: str) -> set[int]:
    source = load_url(COLLISION_SOURCE).decode("utf-8")
    match = re.search(rf"\b{re.escape(array_name)}\s*=\s*\{{([^}}]+)\}}", source, re.DOTALL)
    if not match:
        raise RuntimeError(f"Could not find {array_name} in collision source")
    values = {int(value) for value in re.findall(r"\d+", match.group(1))}
    if len(values) < 50:
        raise RuntimeError(f"Collision source returned too few IDs for {array_name}")
    return values


def ranges(ids: set[int]) -> list[list[int]]:
    runs = []
    for value in sorted(ids):
        if runs and runs[-1][1] + 1 == value:
            runs[-1][1] = value
        else:
            runs.append([value, value])
    return runs


def build_catalog(objects: dict[str, int]) -> dict[str, object]:
    exact_solids = collision_ids("solidObjects")
    exact_hazards = collision_ids("hazardObjects")
    names = {object_id: name for name, object_id in objects.items()}
    slopes = exact_solids & SLOPE_IDS
    solids = exact_solids - slopes
    spikes: set[int] = set(exact_hazards)
    saws: set[int] = set()
    rect_hazards: set[int] = set()
    wide_slopes: set[int] = set()
    half_spikes: set[int] = set()
    small_spikes: set[int] = set()
    large_saws: set[int] = set()
    medium_saws: set[int] = set()
    small_saws: set[int] = set()

    for object_id in slopes:
        if "wide_slope" in names.get(object_id, ""):
            wide_slopes.add(object_id)

    for object_id in exact_hazards:
        name = names.get(object_id, "")
        if any(token in name for token in ROUND_HAZARD_TOKENS):
            saws.add(object_id)
            if "large" in name:
                large_saws.add(object_id)
            elif "medium" in name:
                medium_saws.add(object_id)
            else:
                small_saws.add(object_id)
        elif "square" in name:
            rect_hazards.add(object_id)
        elif "half" in name or "four_ninths" in name:
            half_spikes.add(object_id)
        elif any(token in name for token in ("small", "tiny", "quarter", "one_ninth")):
            small_spikes.add(object_id)

    spikes.difference_update(saws | rect_hazards)
    return {
        "version": 3,
        "knownRanges": ranges(set(names)),
        "triggerIds": sorted(collision_ids("triggerObjects") | {
            i for i, name in names.items() if name.endswith("_trigger")
        }),
        "pickupIds": sorted({i for i, name in names.items() if name.endswith("_collectable")} | {142, 1329}),
        "particleRanges": ranges({i for i, name in names.items() if "particle" in name}),
        "source": SOURCE,
        "collisionSource": COLLISION_SOURCE,
        "solids": sorted(solids),
        "slopes": sorted(slopes),
        "spikes": sorted(spikes),
        "saws": sorted(saws),
        "rectHazards": sorted(rect_hazards),
        "wideSlopes": sorted(wide_slopes),
        "halfSpikes": sorted(half_spikes),
        "smallSpikes": sorted(small_spikes),
        "largeSaws": sorted(large_saws),
        "mediumSaws": sorted(medium_saws),
        "smallSaws": sorted(small_saws),
    }


def validate_catalog(catalog: dict[str, object]) -> None:
    groups = [set(catalog[key]) for key in ("solids", "slopes", "spikes", "saws", "rectHazards")]
    combined: set[int] = set()
    for group in groups:
        if combined & group:
            raise RuntimeError("An object ID was assigned more than one collision shape")
        combined.update(group)

    required = {1, 8, 88, 183, 673, 3610}
    missing = required - combined
    if missing:
        raise RuntimeError(f"Required collision IDs are missing: {sorted(missing)}")

    non_colliding = {5, 73, 80, 148, 151, 191, 198, 199, 393, 1889, 2708, 2838, 2943, 2973}
    mistakes = non_colliding & combined
    if mistakes:
        raise RuntimeError(f"Decorative IDs entered the collision catalog: {sorted(mistakes)}")


def main() -> None:
    catalog = build_catalog(load_objects())
    validate_catalog(catalog)
    body = json.dumps(catalog, separators=(",", ":"))
    OUTPUT.write_text(
        "// Generated by tools/build_gameplay_objects.py.\n"
        f"window.GDNN_GAMEPLAY_OBJECTS=Object.freeze({body});\n",
        encoding="utf-8",
    )
    print(
        "Wrote "
        f"{len(catalog['solids'])} solids, {len(catalog['slopes'])} slopes, "
        f"{len(catalog['spikes'])} spikes, {len(catalog['saws'])} circular hazards, "
        f"and {len(catalog['rectHazards'])} rectangular hazards."
    )


if __name__ == "__main__":
    main()
