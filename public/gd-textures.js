(() => {
  "use strict";

  const scriptUrl = new URL(document.currentScript.src, window.location.href);
  const assetBase = new URL("local-assets/gd/", scriptUrl);
  const spriteCache = new Map();
  const tintedCache = new Map();
  const compositeBounds = new Map();
  let manifest = null;
  let sheets = [];
  let standalone = {};

  const api = {
    state: "loading",
    source: "Canvas fallback",
    ready: null,
    drawBackground,
    drawGround,
    drawObject,
    drawPlayer,
    hasFrame,
  };
  window.GDNN_TEXTURES = api;
  api.ready = load();

  async function load() {
    try {
      const response = await fetch(new URL("manifest.json", assetBase), { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`texture manifest returned HTTP ${response.status}`);
      }
      const nextManifest = await response.json();
      if (!nextManifest || nextManifest.version !== 1 || !nextManifest.frames) {
        throw new Error("unsupported local texture manifest");
      }

      const loadedSheets = await Promise.all(
        nextManifest.sheets.map((sheet) => loadImage(new URL(sheet.image, assetBase))),
      );
      const entries = Object.entries(nextManifest.standalone || {});
      const loadedStandalone = await Promise.all(
        entries.map(async ([key, file]) => [key, await loadImage(new URL(file, assetBase))]),
      );

      manifest = nextManifest;
      sheets = loadedSheets;
      standalone = Object.fromEntries(loadedStandalone);
      api.state = "ready";
      api.source = nextManifest.source || "Local Geometry Dash resources";
      window.dispatchEvent(new CustomEvent("gdnn-textures-ready"));
      console.info(
        `GDNN loaded ${Object.keys(nextManifest.frames).length} local Geometry Dash texture frames.`,
      );
      return true;
    } catch (error) {
      api.state = "fallback";
      console.info("GDNN is using its canvas texture fallback.", error.message);
      return false;
    }
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = "async";
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`could not load ${url.pathname}`));
      image.src = url.href;
    });
  }

  function hasFrame(name) {
    return Boolean(manifest?.frames?.[normalizeFrameName(name)]);
  }

  function normalizeFrameName(name) {
    if (!name) return "";
    return name.endsWith(".png") ? name : `${name}.png`;
  }

  function sprite(name) {
    const normalized = normalizeFrameName(name);
    if (!manifest?.frames?.[normalized]) return null;
    if (spriteCache.has(normalized)) return spriteCache.get(normalized);

    const value = manifest.frames[normalized];
    const [sheetIndex, sx, sy, width, height, sourceWidth, sourceHeight, offsetX, offsetY, rotated] = value;
    const image = sheets[sheetIndex];
    if (!image || width <= 0 || height <= 0 || sourceWidth <= 0 || sourceHeight <= 0) return null;

    const canvas = document.createElement("canvas");
    canvas.width = sourceWidth;
    canvas.height = sourceHeight;
    const context = canvas.getContext("2d");
    const dx = (sourceWidth - width) / 2 + offsetX;
    const dy = (sourceHeight - height) / 2 - offsetY;
    context.imageSmoothingEnabled = true;

    if (rotated) {
      context.save();
      context.translate(dx, dy + height);
      context.rotate(-Math.PI / 2);
      context.drawImage(image, sx, sy, height, width, 0, 0, height, width);
      context.restore();
    } else {
      context.drawImage(image, sx, sy, width, height, dx, dy, width, height);
    }
    spriteCache.set(normalized, canvas);
    return canvas;
  }

  function tintedSprite(name, color) {
    const key = `${normalizeFrameName(name)}|${color}`;
    if (tintedCache.has(key)) return tintedCache.get(key);
    const original = sprite(name);
    if (!original) return null;
    const canvas = document.createElement("canvas");
    canvas.width = original.width;
    canvas.height = original.height;
    const context = canvas.getContext("2d");
    context.drawImage(original, 0, 0);
    context.globalCompositeOperation = "source-in";
    context.fillStyle = color;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = "source-over";
    tintedCache.set(key, canvas);
    return canvas;
  }

  function drawBackground(context, cameraX, width, height) {
    const image = standalone.background;
    if (!image) return false;
    const scale = height / image.naturalHeight;
    const tileWidth = image.naturalWidth * scale;
    const offset = -positiveModulo(cameraX * 0.08, tileWidth);
    for (let x = offset - tileWidth; x < width + tileWidth; x += tileWidth) {
      context.drawImage(image, x, 0, tileWidth, height);
    }
    context.fillStyle = "rgba(4, 8, 14, 0.20)";
    context.fillRect(0, 0, width, height);
    return true;
  }

  function drawGround(context, startX, endX, cameraX, floorY, viewHeight) {
    const image = standalone.ground;
    if (!image || endX <= startX) return false;
    const tileSize = 128;
    const left = startX - cameraX;
    const width = endX - startX;
    context.save();
    context.beginPath();
    context.rect(left, floorY, width, viewHeight - floorY);
    context.clip();
    context.fillStyle = "#13263a";
    context.fillRect(left, floorY, width, viewHeight - floorY);
    const firstTile = Math.floor(startX / tileSize) * tileSize;
    for (let worldX = firstTile; worldX < endX + tileSize; worldX += tileSize) {
      context.drawImage(image, worldX - cameraX, floorY, tileSize, tileSize);
    }
    context.restore();
    return true;
  }

  function drawObject(context, item, cameraX, now = performance.now()) {
    if (!manifest || !item || item.kind === "gap") return false;
    const frameName = frameForObject(item);
    const image = sprite(frameName);
    if (!image) return false;

    const centerX = item.x - cameraX + item.w / 2;
    const centerY = (item.y ?? 590 - item.h) + item.h / 2;
    let boxWidth = item.w;
    let boxHeight = item.h;
    if (item.kind === "portal" || item.kind === "speed") {
      boxWidth = Math.max(boxWidth, boxHeight * 0.56);
    }

    context.save();
    context.translate(centerX, centerY);
    const spin = item.kind === "saw" ? now * 0.16 : 0;
    context.rotate(((item.rotation || 0) + spin) * Math.PI / 180);
    context.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1);

    const tiled = item.kind === "block"
      && Math.abs(item.rotation || 0) < 0.01
      && item.w > item.h * 1.35;
    if (tiled) {
      const count = Math.max(1, Math.round(item.w / Math.max(1, item.h)));
      const tileWidth = item.w / count;
      for (let index = 0; index < count; index += 1) {
        drawContained(
          context,
          image,
          -item.w / 2 + tileWidth * index,
          -item.h / 2,
          tileWidth,
          item.h,
        );
      }
    } else {
      drawContained(context, image, -boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight);
    }
    context.restore();
    return true;
  }

  function frameForObject(item) {
    const exact = manifest.objectFrames?.[String(item.sourceId ?? "")];
    if (exact) return exact;
    if (item.kind === "speed") return manifest.defaults?.speed;
    if (item.kind === "portal") return manifest.defaults?.portal;
    return manifest.defaults?.[item.kind] || "";
  }

  function drawContained(context, image, x, y, width, height) {
    const scale = Math.min(width / image.width, height / image.height);
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    context.drawImage(
      image,
      x + (width - drawWidth) / 2,
      y + (height - drawHeight) / 2,
      drawWidth,
      drawHeight,
    );
  }

  function drawPlayer(context, mode, size, primary = "#37e6a0", secondary = "#f3f7fb") {
    if (!manifest) return false;
    const parts = manifest.composites?.[mode];
    if (parts?.length) {
      return drawCompositePlayer(context, mode, parts, size, primary, secondary);
    }

    const layers = manifest.players?.[mode];
    if (!layers?.length) return false;
    const base = sprite(layers[0]);
    if (!base) return false;
    const scale = size / Math.max(base.width, base.height);
    layers.forEach((name, index) => {
      const color = index === 0 ? primary : secondary;
      const image = tintedSprite(name, color);
      if (!image) return;
      const width = image.width * scale;
      const height = image.height * scale;
      context.drawImage(image, -width / 2, -height / 2, width, height);
    });
    return true;
  }

  function drawCompositePlayer(context, mode, parts, size, primary, secondary) {
    const bounds = boundsForComposite(mode, parts);
    if (!bounds) return false;
    const scale = size / Math.max(bounds.width, bounds.height);
    for (const part of parts) {
      const image = tintedSprite(part.frame, primary);
      if (!image) continue;
      context.save();
      context.translate(
        (part.x - bounds.centerX) * scale,
        (-part.y - bounds.centerY) * scale,
      );
      context.rotate((part.rotation || 0) * Math.PI / 180);
      context.scale(part.flipX ? -1 : 1, part.flipY ? -1 : 1);
      const width = image.width * part.scaleX * scale;
      const height = image.height * part.scaleY * scale;
      context.drawImage(image, -width / 2, -height / 2, width, height);

      const detailName = part.frame.replace(/_001\.png$/, "_2_001.png");
      const detail = tintedSprite(detailName, secondary);
      if (detail) {
        const detailWidth = detail.width * part.scaleX * scale;
        const detailHeight = detail.height * part.scaleY * scale;
        context.drawImage(
          detail,
          -detailWidth / 2,
          -detailHeight / 2,
          detailWidth,
          detailHeight,
        );
      }
      context.restore();
    }
    return true;
  }

  function boundsForComposite(mode, parts) {
    if (compositeBounds.has(mode)) return compositeBounds.get(mode);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const part of parts) {
      const image = sprite(part.frame);
      if (!image) continue;
      const halfWidth = image.width * Math.abs(part.scaleX) / 2;
      const halfHeight = image.height * Math.abs(part.scaleY) / 2;
      const x = Number(part.x) || 0;
      const y = -(Number(part.y) || 0);
      minX = Math.min(minX, x - halfWidth);
      maxX = Math.max(maxX, x + halfWidth);
      minY = Math.min(minY, y - halfHeight);
      maxY = Math.max(maxY, y + halfHeight);
    }
    if (!Number.isFinite(minX)) return null;
    const bounds = {
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      width: maxX - minX,
      height: maxY - minY,
    };
    compositeBounds.set(mode, bounds);
    return bounds;
  }

  function positiveModulo(value, divisor) {
    return ((value % divisor) + divisor) % divisor;
  }
})();
