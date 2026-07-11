# GDNN

GDNN is a dependency-free Geometry Dash inspired AI trainer. It runs as a local Python web app, renders an endless side-scrolling obstacle course, trains randomly initialized neural-network agents with neuroevolution, logs training to JSONL, and includes a browser video converter for those logs.

## Run

Double-click `run.bat`, or run:

```powershell
python server.py
```

The app opens at `http://127.0.0.1:8765/` or the next available port. Enter a training duration in `0h 0m` format, start training, and logs will be written to `logs/`.

## Video Converter

Open the converter from the app toolbar, or go to `/converter`. Pick one of the JSONL logs from `logs/` or upload a log file. The converter finds the highest-fitness run in that training session, shows only its winning agent, and records that run into a `.webm` video using your browser. New logs contain dedicated 20 FPS champion trajectories even when training runs at high speed. Older GDNN logs are supported using their available snapshots.

## GoDaddy Web Hosting Deluxe

The local launcher uses Python, but GoDaddy shared cPanel hosting runs this project through the included PHP API. No Python process needs to stay running.

1. In GoDaddy, open Web Hosting, select **Manage**, and enable SSH under **Settings**. Use PHP 8.2 or newer.
2. Upload everything inside `public/` to the domain's document root (normally `public_html/`). Include the hidden `.htaccess` file.
3. Create `logs/` beside the uploaded files and make it writable by PHP (`chmod 755 logs`; use `775` only if the server requires group write access).
4. Open the HTTPS site. Start a short run, then confirm a `.jsonl` file appears in `logs/` and that `/converter` lists it.

For this repository, a typical SSH deployment from the project directory is:

```powershell
scp -r public/* r5xegw92uu6o@lordfunion.dev:~/public_html/
scp public/.htaccess r5xegw92uu6o@lordfunion.dev:~/public_html/.htaccess
ssh r5xegw92uu6o@lordfunion.dev "mkdir -p ~/public_html/logs && chmod 755 ~/public_html/logs"
```

Check the document root in the GoDaddy File Manager before running those commands. Add-on domains can use a directory other than `~/public_html`. Existing files should be backed up before replacing the root site.

## Files

- `server.py`: local server and disk logger.
- `public/index.html`: trainer UI.
- `public/app.js`: game, neural network, AI training, and logger client.
- `public/converter.html`: log-to-video page.
- `public/converter.js`: replay parser and WebM recorder.
- `public/api.php`: PHP logger used by GoDaddy/cPanel hosting.
- `public/.htaccess`: Apache routes for the hosted PHP API.
- `logs/`: generated training logs.
