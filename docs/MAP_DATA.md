# Rated Geometry Dash Pattern Data

GDNN's endless generator uses a compact gameplay grammar derived from the public [Geometry Dash Level Dataset](https://huggingface.co/datasets/yusp48/geometry-dash-levels). The dataset is a February 2026 scrape of rated and featured levels from the Geometry Dash servers.

## Import and coverage

**Level ID** checks a local cache, then tries the public download endpoint, the filtered level dataset and its preview. Both servers check identity and decompress compressed records before caching them. Downloads can still fail or be rate limited. **Local file** works without a download. XML exports must contain one unencrypted k4 field. The browser limits input to 32 MiB, decoded data to 64 MiB and the inventory to 400,000 records.

The inspector retains each nonempty object section, including repeated properties, duplicate placements, unknown IDs and malformed rows. The header uses the last value for repeated keys. A separate simulation index uses only active objects. Positions outside ±100 million or missing ID/X/Y fields stay in the inventory without geometry. Rendering caps scale magnitude at 256.

| Feature | Trainer behavior |
| --- | --- |
| Blocks, slopes, spikes, saws, damage blocks | Geometric approximations with individual placements, flips, rotation and scale |
| Pads, orbs, portals, modifiers | Mode-specific movement, contact-based speed, one-way teleport links and approximate interaction areas |
| Move, Rotate, Alpha, direct RGB color channels | Linear interpolation at 60 simulation steps per second, one pivot per group |
| Toggle, Spawn, Count, Instant Count, Pickup, End | One-shot events, basic group membership, delays and counters isolated per agent |
| Text, particles, decorations and unknown IDs | Schematic drawing. No Touch stays visible and inactive. Replays use a T marker for text and omit its contents |
| Other triggers | Positions and properties retained. No execution of shader, audio, camera, advanced control or other unimplemented triggers |
| Platformer, reverse or rotated starts, no active objects | Inspection and export only |

The player uses a fixed vertical play area. Dual mode has one controller and a mirrored second body. Reverse actions, exact hitboxes, complex easing, repeat triggers, target following, dynamic camera height, some pickup options and advanced nested interactions are incomplete. The preview shows initial placements. Training uses the focused agent's world. The best-run logger reconstructs trigger effects from that agent's events. Large scenes with many moving groups or dense overlapping geometry may reduce simulation speed or produce very large logs.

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
