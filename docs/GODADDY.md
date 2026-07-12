# Deploying GDNN to GoDaddy Web Hosting Deluxe

GDNN supports GoDaddy's shared Linux/cPanel hosting through `public/api.php`. The browser runs the game and neural network; PHP manages JSONL training logs and retrieves public level data for Level ID mode. `server.py` remains the local development launcher and is not uploaded.

## Hosting setup

1. Open the GoDaddy product dashboard, manage the Web Hosting account, and enable SSH in **Settings**.
2. Set the account to PHP 8.2 or newer.
3. In File Manager, identify the document root for `lordfunion.dev`. The primary domain normally uses `public_html`.
4. Back up existing site files before replacing a document root.

## Upload over SSH

From the repository root, replace `~/public_html` below if File Manager shows a different document root:

```powershell
ssh r5xegw92uu6o@lordfunion.dev "mkdir -p ~/public_html/GDNN/logs ~/public_html/GDNN/level-cache"
git archive --format=tar.gz --output gdnn-public.tar.gz HEAD:public
scp gdnn-public.tar.gz r5xegw92uu6o@lordfunion.dev:~/public_html/GDNN/
ssh r5xegw92uu6o@lordfunion.dev "cd ~/public_html/GDNN && tar -xzf gdnn-public.tar.gz && rm gdnn-public.tar.gz && chmod 755 logs level-cache"
Remove-Item -LiteralPath gdnn-public.tar.gz
```

The Git archive includes tracked hidden files such as `.htaccess` but excludes ignored files. Do not upload `server.py`, `run.bat`, `.git`, local test logs, or `public/local-assets/`. Geometry Dash texture files copied from Steam are for local use and are not part of the public deployment.

## Optional hosted GD assets

GDNN also supports a deliberately hosted `local-assets/gd/` folder. The loader checks that path automatically on both the trainer and converter. If you have permission to publish the texture files, prepare and package them with:

```powershell
python tools/install_gd_textures.py
python tools/package_public_site.py --include-gd-assets
ssh r5xegw92uu6o@lordfunion.dev "mkdir -p ~/public_html/GDNN"
scp dist/gdnn-public-with-gd-assets.tar.gz r5xegw92uu6o@lordfunion.dev:~/public_html/GDNN/
ssh r5xegw92uu6o@lordfunion.dev "cd ~/public_html/GDNN && tar -xzf gdnn-public-with-gd-assets.tar.gz && rm gdnn-public-with-gd-assets.tar.gz"
```

To upload only the already prepared folder without repackaging the rest of the site:

```powershell
ssh r5xegw92uu6o@lordfunion.dev "mkdir -p ~/public_html/GDNN/local-assets"
scp -r public/local-assets/gd r5xegw92uu6o@lordfunion.dev:~/public_html/GDNN/local-assets/
ssh r5xegw92uu6o@lordfunion.dev "chmod -R a+rX ~/public_html/GDNN/local-assets/gd"
```

Confirm `https://lordfunion.dev/GDNN/local-assets/gd/manifest.json` returns JSON, then reload the trainer. The atlas PNGs will be reachable by anyone who knows or discovers their URLs because this is a public website.

## Verify

1. Open `https://lordfunion.dev/GDNN/` and start a short training run.
2. Stop it and confirm the status changes to **Saved**.
3. Open `https://lordfunion.dev/GDNN/converter` and confirm the new log appears.
4. Load it and check that the message identifies one best generation and agent.
5. Record a short WebM and confirm the download is non-empty.
6. Select **Level ID**, enter `6508283`, and confirm the imported ReTraY course has elevated platforms and spikes.
7. When hosted textures are enabled, confirm the game uses textured blocks and the default cube instead of the canvas fallback.

## Troubleshooting

- **API requests return 404:** confirm `.htaccess` was uploaded and Apache rewrite rules are allowed.
- **API requests return 500:** set PHP to 8.2 or newer and inspect cPanel's PHP error log.
- **Training falls back to a browser download:** PHP cannot write `logs/`. Try `chmod 775 logs`; do not use `777` unless GoDaddy support specifically requires it.
- **No saved logs appear:** confirm the files are in the same document root as `api.php` and that `logs/` is readable by PHP.
- **Level import fails:** confirm outbound HTTPS is enabled for PHP and `level-cache/` is writable. Upstream Geometry Dash or dataset services can also be temporarily unavailable.
- **The old site disappeared:** restore the backup and deploy GDNN to a subdirectory or subdomain instead of the existing document root.

## SSH key safety

Keep private keys outside the repository and load them through `ssh-agent`. The provided key is encrypted, so unattended commands require its passphrase to be entered when adding it to the agent:

```powershell
ssh-add C:\path\to\godaddy_key
ssh -o BatchMode=yes r5xegw92uu6o@lordfunion.dev "pwd"
```

Once the test prints the remote home directory, the deployment commands can run without embedding key material in scripts or documentation.
