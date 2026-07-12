# Rated Geometry Dash Pattern Data

GDNN's endless generator uses a compact gameplay grammar derived from the public [Geometry Dash Level Dataset](https://huggingface.co/datasets/yusp48/geometry-dash-levels). The dataset is a February 2026 scrape of rated and featured levels from the Geometry Dash servers.

## Import a level by ID

Choose **Level ID** in the trainer and enter the numeric ID of a public level. The local Python server and hosted PHP API first query the public rated-level dataset, then try Geometry Dash's public level download endpoint. Successful responses are cached so the same level does not need to be downloaded for every run.

The browser decodes the level string and builds simplified collision geometry from the authored object positions. Imported layouts retain:

- Ground and elevated solid blocks.
- Upright, inverted, and rotated spikes.
- Jump pads and jump orbs.
- Speed portals and the level's starting speed.

Decoration, color and pulse triggers, music, lighting, text, and background objects are ignored. Portals for ship, ball, UFO, wave, robot, spider, swing, gravity, size, dual, and teleport modes are recognized but omitted because the trainer currently models one cube. Slopes and moving, rotating, or trigger-controlled structures are approximated as static geometry. This mode trains on the recognizable gameplay layout; it is not a byte-for-byte Geometry Dash simulator.

Only public levels available from one of the configured data sources can be imported. A server may temporarily reject a request because of upstream rate limits or availability. Cached levels continue to work during an outage.

## Current sources

The builder selects the two most-liked complete rated records returned by the dataset preview:

- ReTraY, level `6508283`, 2 stars.
- Sonar, level `4454123`, 2 stars.

Both records have a positive feature score and star rating. The generated file records the source IDs, names, likes, stars, and extraction counts.

## What is extracted

`tools/build_rated_patterns.py` decodes each level string, finds ground-level spike objects, collapses overlapping decoration, groups nearby spikes into motifs, and records authored pacing gaps between motifs. It does not bundle full Geometry Dash levels, songs, or artwork.

At runtime, GDNN recombines the extracted motifs indefinitely. Difficulty controls which motif sizes can appear, compresses authored pacing, introduces blocks and gaps, and adds late-game timing sequences. This keeps the course endless while grounding its early rhythm in real rated-level data.

## Rebuild

Run from the repository root:

```powershell
python tools/build_rated_patterns.py
```

This updates `public/data/rated-patterns.js`. Review and commit that generated file alongside any builder changes so training remains reproducible and does not depend on a third-party API at runtime.
