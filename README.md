# GDNN

GDNN is a dependency-free Geometry Dash inspired AI trainer. It can generate an endless course or import the gameplay layout of a public Geometry Dash level by ID, train deterministic neural-network agents with neuroevolution, log their movement to JSONL, and turn the best run into a browser-recorded video.

## Run

Double-click `run.bat`, or run:

```powershell
python server.py
```

The app opens at `http://127.0.0.1:8765/` or the next available port. Enter a duration such as `30s`, `2m 30s`, or `0h 2m 30s`. Simulation speed is adjustable from 1 to 60 steps per display frame, and movement logging is adjustable from 5 to 60 FPS. Logs are written to `logs/`.

On Windows, the local server automatically looks for Steam app `322170` and prepares the installed Geometry Dash atlases the first time it starts. The trainer and converter then use the local background, ground, object, portal, pad, orb, hazard, and player-mode textures. Run `python tools/install_gd_textures.py` to refresh them after a game update or pass `--resources "C:\path\to\Geometry Dash\Resources"` for a custom Steam library. See [`docs/LOCAL_TEXTURES.md`](docs/LOCAL_TEXTURES.md) for details.

The copied RobTop files live in ignored `public/local-assets/` and are never part of Git. When that directory is unavailable, including on the public website, GDNN automatically uses its original canvas artwork.

Choose **Level ID** under **Course** and enter a public Geometry Dash level ID to train on its layout. For example, `6508283` imports ReTraY. The first request is fetched from public level data and cached in `level-cache/`; later local runs can use the cached copy.

Imported courses preserve true solids, slopes, spikes, saws, damage blocks, pads, orbs, speed changes, gravity, size, dual, teleport, all eight mode portals, D/J/S/H/F letter blocks, and force zones. Cube, ship, ball, UFO, wave, robot, spider, and swing each use separate controls and physics. Objects marked **No Touch**, fake hazards, decorative block pieces, music, color effects, and visual triggers are omitted from collision. See [`docs/MAP_DATA.md`](docs/MAP_DATA.md) for the exact supported subset and limitations.

## Neural-network training

Every agent uses a `32 -> 24 -> 2` feed-forward neural network. Its actions are deterministic: randomness creates the first population and mutates children between generations, but it is never injected into a live agent's movement. Fitness rewards progress, survival, and passed gameplay objects. The best agents survive, breed through crossover, and receive adaptive mutations; a small number of fresh networks maintain diversity.

The best network is stored in browser local storage separately for endless mode and each imported level. Future sessions seed most of their population from that champion, so training continues to build on earlier runs instead of starting from zero. The complete design is in [`docs/TRAINING.md`](docs/TRAINING.md).

## Video Converter

Open the converter from the app toolbar, or go to `/converter`. Pick one of the JSONL logs from `logs/` or upload a log file. The converter finds the highest-fitness run in that training session, shows only its winning agent, and records that run into a `.webm` video using your browser. Playback stays at GD real-time (1x), while video frame rate is adjustable from 12 to 60 FPS. Positions are interpolated from dedicated champion trajectory samples. Mode, gravity, size, dual state, rotation, portals, slopes, and hazards are replayed. Older GDNN logs are supported using their available snapshots.

## Rated-level generator

The endless generator recombines spike motifs and pacing extracted from ReTraY and Sonar, the two most-liked complete rated records in the public dataset preview. Source metadata and the reproducible builder are documented in [`docs/MAP_DATA.md`](docs/MAP_DATA.md).

Level ID mode is separate from the endless generator. It downloads and decodes the selected level's actual object layout instead of recombining motifs. See [`docs/MAP_DATA.md`](docs/MAP_DATA.md) for data sources and supported objects.

## GoDaddy Web Hosting Deluxe

The local launcher uses Python, but GoDaddy shared cPanel hosting runs this project through the included PHP API. No Python process needs to stay running.

1. In GoDaddy, open Web Hosting, select **Manage**, and enable SSH under **Settings**. Use PHP 8.2 or newer.
2. Upload everything inside `public/` to the `GDNN/` directory under the domain's document root. Include the hidden `.htaccess` file.
3. Create `GDNN/logs/` and make it writable by PHP (`chmod 755 logs`; use `775` only if the server requires group write access).
4. Open `https://lordfunion.dev/GDNN/`. Start a short run, then confirm a `.jsonl` file appears in `GDNN/logs/` and that `/GDNN/converter` lists it.

If cPanel checks out the entire repository directly into `GDNN/`, the root `.htaccess` safely publishes `public/` at `/GDNN/` and blocks repository internals. Uploading only the contents of `public/` remains supported.

For this repository, a typical SSH deployment from the project directory is:

```powershell
git archive --format=tar.gz --output gdnn-public.tar.gz HEAD:public
ssh user@host "mkdir -p ~/public_html/GDNN/logs ~/public_html/GDNN/level-cache"
scp gdnn-public.tar.gz user@host:~/public_html/GDNN/
ssh user@host "cd ~/public_html/GDNN && tar -xzf gdnn-public.tar.gz && rm gdnn-public.tar.gz && chmod 755 logs level-cache"
Remove-Item -LiteralPath gdnn-public.tar.gz
```

Check the document root in the GoDaddy File Manager before running those commands. Add-on domains can use a directory other than `~/public_html`. Existing files should be backed up before replacing the root site. `git archive` intentionally excludes ignored local Geometry Dash textures.

To deliberately package the prepared local texture folder with the website, use the opt-in packager instead:

```powershell
python tools/package_public_site.py --include-gd-assets
scp dist/gdnn-public-with-gd-assets.tar.gz user@host:~/public_html/GDNN/
ssh user@host "cd ~/public_html/GDNN && tar -xzf gdnn-public-with-gd-assets.tar.gz && rm gdnn-public-with-gd-assets.tar.gz"
```

The resulting site serves the manifest at `/GDNN/local-assets/gd/manifest.json`, and the existing texture loader uses it automatically. Hosted asset files are publicly downloadable, so only use this option when you have permission to publish them. Direct folder-upload instructions are in [`docs/GODADDY.md`](docs/GODADDY.md).

## Files

- `server.py`: local server, level importer endpoint, and disk logger.
- `level_import.py`: remote level lookup and local cache.
- `public/index.html`: trainer UI.
- `public/app.js`: game, neural network, AI training, and logger client.
- `public/gd-level.js`: Geometry Dash level decoder and layout converter.
- `public/data/gameplay-objects.js`: generated collision-safe object catalog.
- `public/converter.html`: log-to-video page.
- `public/converter.js`: replay parser and WebM recorder.
- `public/gd-textures.js`: optional local Geometry Dash atlas renderer with canvas fallback.
- `public/api.php`: PHP logger used by GoDaddy/cPanel hosting.
- `public/.htaccess`: Apache routes for the hosted PHP API.
- `tools/build_gameplay_objects.py`: reproducible gameplay-object catalog builder.
- `tools/install_gd_textures.py`: Steam discovery and local-only texture manifest installer.
- `tools/package_public_site.py`: tracked-site packager with opt-in local texture inclusion.
- `logs/`: generated training logs.
