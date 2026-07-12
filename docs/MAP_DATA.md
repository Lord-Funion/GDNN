# Rated Geometry Dash Pattern Data

GDNN's endless generator uses a compact gameplay grammar derived from the public [Geometry Dash Level Dataset](https://huggingface.co/datasets/yusp48/geometry-dash-levels). The dataset is a February 2026 scrape of rated and featured levels from the Geometry Dash servers.

## Import a level by ID

Choose **Level ID** in the trainer and enter the numeric ID of a public level. The local Python server and hosted PHP API first query the public rated-level dataset, then try Geometry Dash's public level download endpoint. Successful responses are cached so the same level does not need to be downloaded for every run.

The browser decodes the level string and builds collision geometry from the authored object positions. Imported layouts retain:

- True solid blocks, outlines, invisible blocks, and slopes.
- Spikes, pits, saws, monsters, and rectangular damage blocks.
- Yellow, blue, pink, red, and spider pads.
- Yellow, blue, pink, green, black, red, dash, gravity-dash, spider, and teleport orbs.
- Cube, ship, ball, UFO, wave, robot, spider, and swing portals.
- Gravity, size, dual, mirror, speed, and paired teleport portals.
- D, J, S, H, and F modifier blocks plus directional and radial force zones.
- The authored start mode, start size, start speed, scale, rotation, and flips.

Collision uses a strict gameplay-object catalog instead of treating every block-looking texture as solid. Fake spikes, 3D lines, block design pieces, particles, and other decoration are ignored. The importer also honors the level-string **No Touch** property, so an authored object whose hitbox was disabled cannot become an invisible wall in GDNN.

Decoration, color and pulse triggers, music, lighting, text, camera effects, and backgrounds are ignored. Trigger-controlled movement, rotation, scaling, collision toggles, and platformer mode are not simulated. Dual mode is a simplified mirrored second body, and some unusual hazard shapes use conservative triangle, rectangle, or circle hitboxes. This mode reproduces the static gameplay layout and core autoscroller behavior; it is not a byte-for-byte Geometry Dash simulator.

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

The collision-safe gameplay catalog is generated separately:

```powershell
python tools/build_gameplay_objects.py
```

`public/data/gameplay-objects.js` combines the object ID/name table from [EditorAI](https://github.com/entity12208/EditorAI) with current solid and hazard classifications from [Tinker](https://github.com/Alphalaneous/Tinker). Only IDs classified as real solids or hazards enter collision physics; names are used only to choose slope, spike, circular, and rectangular hitbox shapes. Both upstream URLs are pinned to commits in the builder.

The runtime physics and level-string properties follow the public [Boomlings player-physics reference](https://boomlings.dev/reference/player_physics/gamemodes), [orb and pad reference](https://boomlings.dev/reference/player_physics/orbs_and_pads), and [level-string reference](https://boomlings.dev/resources/client/level-components/level-string).
