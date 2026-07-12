# Local Geometry Dash textures

GDNN can render with the texture files from a Geometry Dash copy installed through Steam. This is optional: physics, training, level import, logs, and replay conversion continue to work with the built-in canvas art when no local textures are present.

## Automatic setup

On the first `python server.py` launch without a texture manifest, GDNN:

1. Finds Steam through `STEAM_PATH`, the Windows Steam registry entry, or the standard Program Files directories.
2. Reads `steamapps/libraryfolders.vdf` and the app `322170` manifest.
3. Copies the standard-resolution game, portal, icon, background, and ground PNGs into `public/local-assets/gd/`.
4. Parses the matching TexturePacker plists into a compact browser manifest.
5. Maps supported level object IDs to their installed sprite frames.

The object-to-frame names come from the pinned [GD 2.2 object-ID map](https://gist.github.com/frqubit/39bf5e3c6a072096424d93055991d7f8). The installer validates each name against the plists from the locally installed game before adding it to the manifest.

## Manual setup

Refresh the local copy after Geometry Dash updates:

```powershell
python tools/install_gd_textures.py
```

For a nonstandard or manually selected installation:

```powershell
python tools/install_gd_textures.py --resources "D:\SteamLibrary\steamapps\common\Geometry Dash\Resources"
```

Successful setup reports the discovered resources path, atlas frame count, object mapping count, and generated manifest path. Reload the trainer and converter after refreshing.

## Rendering behavior

- Imported gameplay objects use their original Geometry Dash object ID when a matching atlas frame exists.
- Endless objects use default block, spike, slope, and hazard frames from the installed game.
- Cube, ship, ball, UFO, wave, robot, spider, and swing use the corresponding icon-sheet textures. Robot and spider are assembled from their installed idle animation parts.
- The trainer and video converter share the same renderer. New logs include the object ID needed to reproduce imported textures; older logs use functional fallback sprites.
- Missing or unsupported frames fall through to GDNN's canvas renderer instead of disappearing.

## Repository and hosting boundary

`public/local-assets/` is excluded by `.gitignore`. Do not force-add it or attach it to a release. The normal GoDaddy instructions use `git archive` so ignored Steam assets cannot be included accidentally.

When you intentionally want to host a prepared texture folder and have permission to publish it, `python tools/package_public_site.py --include-gd-assets` creates a deployment archive containing the tracked site and only the PNGs referenced by the validated manifest. You can also upload `public/local-assets/gd/` directly to the website's `local-assets/` directory. See [`GODADDY.md`](GODADDY.md) for both workflows.

Without that explicit option, the public site keeps using the clean-room canvas art while an owned local installation gets the Geometry Dash textures automatically.
