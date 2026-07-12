from __future__ import annotations

import base64
import gzip
import json
import urllib.request
from pathlib import Path


DATASET_URL = (
    "https://datasets-server.huggingface.co/first-rows"
    "?dataset=yusp48%2Fgeometry-dash-levels&config=default&split=train"
)
DATASET_PAGE = "https://huggingface.co/datasets/yusp48/geometry-dash-levels"
OUTPUT = Path(__file__).resolve().parents[1] / "public" / "data" / "rated-patterns.js"
SPIKE_IDS = {8, 39, 103, 144, 145, 177, 178, 179, 205, 216, 217, 218, 392, 458, 459}


def decode_level(value: str) -> str:
    padded = value + "=" * ((4 - len(value) % 4) % 4)
    return gzip.decompress(base64.urlsafe_b64decode(padded)).decode("utf-8")


def ground_spike_positions(raw_level: str) -> list[float]:
    positions = []
    for encoded_object in raw_level.split(";")[1:]:
        values = encoded_object.split(",")
        properties = dict(zip(values[::2], values[1::2]))
        if int(properties.get("1", "0")) not in SPIKE_IDS:
            continue
        if float(properties.get("3", "999")) > 35:
            continue
        positions.append(round(float(properties.get("2", "0")), 1))

    collapsed = []
    for position in sorted(set(positions)):
        if not collapsed or position - collapsed[-1] >= 18:
            collapsed.append(position)
    return collapsed


def split_motifs(positions: list[float]) -> list[list[float]]:
    groups: list[list[float]] = []
    for position in positions:
        if not groups or position - groups[-1][-1] > 64:
            groups.append([position])
        else:
            groups[-1].append(position)
    return groups


def build_payload(rows: list[dict]) -> dict:
    sources = []
    motifs = []
    pacing = []
    seen_motifs = set()

    complete_rows = [
        item for item in rows
        if "level_string" not in item.get("truncated_cells", [])
        and item["row"].get("stars", 0) > 0
    ][:2]

    for item in complete_rows:
        row = item["row"]
        positions = ground_spike_positions(decode_level(row["level_string"]))
        groups = split_motifs(positions)
        sources.append(
            {
                "id": row["level_id"],
                "name": row["level_name"],
                "likes": row["likes"],
                "stars": row["stars"],
                "featureScore": row["feature_score"],
                "sampledGroundSpikes": len(positions),
            }
        )

        for group in groups:
            offsets = tuple(round(value - group[0], 1) for value in group[:4])
            if offsets in seen_motifs:
                continue
            seen_motifs.add(offsets)
            motifs.append(
                {
                    "sourceId": row["level_id"],
                    "offsets": list(offsets),
                    "weight": 4 if len(offsets) == 1 else 3,
                }
            )

        for left, right in zip(groups, groups[1:]):
            gap = round(right[0] - left[-1], 1)
            if 120 <= gap <= 540:
                pacing.append(gap)

    if not sources or not motifs or not pacing:
        raise ValueError("Dataset preview did not contain enough complete rated level data")

    return {
        "version": 1,
        "method": "Ground spike motifs and pacing gaps from the two most-liked complete rated records.",
        "dataset": {"name": "Geometry Dash Level Dataset", "url": DATASET_PAGE},
        "sources": sources,
        "motifs": motifs,
        "pacing": sorted(set(pacing)),
    }


def main() -> None:
    request = urllib.request.Request(DATASET_URL, headers={"User-Agent": "GDNN pattern builder/1.0"})
    with urllib.request.urlopen(request, timeout=60) as response:
        rows = json.load(response)["rows"]
    payload = build_payload(rows)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    body = "window.GDNN_RATED_PATTERNS = " + json.dumps(payload, indent=2) + ";\n"
    OUTPUT.write_text(body, encoding="utf-8")
    print(f"Wrote {OUTPUT} with {len(payload['motifs'])} motifs from {len(payload['sources'])} levels.")


if __name__ == "__main__":
    main()
