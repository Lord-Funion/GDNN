(() => {
  "use strict";

  const FLOOR_Y = 590;
  const GRID = 30;
  const CATALOG = window.GDNN_GAMEPLAY_OBJECTS || {};
  const MODE_NAMES = ["cube", "ship", "ball", "ufo", "wave", "robot", "spider", "swing"];
  const SPEEDS = new Map([
    [200, 4.68],
    [201, 5.8],
    [202, 7.21],
    [203, 8.71],
    [1334, 10.72],
  ]);
  const START_SPEEDS = [5.8, 4.68, 7.21, 8.71, 10.72];
  const MODE_PORTALS = new Map([
    [12, "cube"],
    [13, "ship"],
    [47, "ball"],
    [111, "ufo"],
    [660, "wave"],
    [745, "robot"],
    [1331, "spider"],
    [1933, "swing"],
  ]);
  const STATE_PORTALS = new Map([
    [10, ["gravity", "normal"]],
    [11, ["gravity", "inverted"]],
    [2926, ["gravity", "toggle"]],
    [45, ["mirror", "on"]],
    [46, ["mirror", "off"]],
    [99, ["size", "normal"]],
    [101, ["size", "mini"]],
    [286, ["dual", "on"]],
    [287, ["dual", "off"]],
  ]);
  const PAD_TYPES = new Map([
    [35, "yellow"],
    [67, "blue"],
    [140, "pink"],
    [1332, "red"],
    [3005, "spider"],
  ]);
  const ORB_TYPES = new Map([
    [36, "yellow"],
    [84, "blue"],
    [141, "pink"],
    [1022, "green"],
    [1330, "black"],
    [1333, "red"],
    [1704, "dash"],
    [1751, "gravity-dash"],
    [3004, "spider"],
    [3027, "teleport"],
  ]);
  const MODIFIER_TYPES = new Map([
    [1755, "wave-safe"],
    [1813, "jump-lock"],
    [1829, "dash-stop"],
    [1859, "head-safe"],
    [2069, "force"],
    [2866, "gravity-flip"],
    [3645, "force-circle"],
  ]);
  const TELEPORT_IDS = new Set([747, 2064, 2902]);
  const SOLID_IDS = new Set(CATALOG.solids || []);
  const SLOPE_IDS = new Set(CATALOG.slopes || []);
  const SPIKE_IDS = new Set(CATALOG.spikes || []);
  const SAW_IDS = new Set(CATALOG.saws || []);
  const RECT_HAZARD_IDS = new Set(CATALOG.rectHazards || []);
  const WIDE_SLOPES = new Set(CATALOG.wideSlopes || []);
  const HALF_SPIKES = new Set(CATALOG.halfSpikes || []);
  const SMALL_SPIKES = new Set(CATALOG.smallSpikes || []);
  const LARGE_SAWS = new Set(CATALOG.largeSaws || []);
  const MEDIUM_SAWS = new Set(CATALOG.mediumSaws || []);
  const SMALL_SAWS = new Set(CATALOG.smallSaws || []);

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function number(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function properties(text) {
    const values = text.split(",");
    const result = {};
    for (let index = 0; index + 1 < values.length; index += 2) {
      result[values[index]] = values[index + 1];
    }
    return result;
  }

  async function decodeLevelString(encoded) {
    if (encoded.includes(";") && (encoded.startsWith("kA") || encoded.startsWith("kS"))) {
      return encoded;
    }
    if (typeof DecompressionStream === "undefined") {
      throw new Error("This browser cannot decompress Geometry Dash level data.");
    }
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    let binary;
    try {
      binary = atob(padded);
    } catch (error) {
      throw new Error("The imported level string is not valid base64.");
    }
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      return await new Response(stream).text();
    } catch (error) {
      throw new Error("The imported Geometry Dash level could not be decompressed.");
    }
  }

  async function buildLevel(record) {
    const raw = await decodeLevelString(String(record.encodedLevel || ""));
    const sections = raw.split(";").filter(Boolean);
    if (sections.length < 2) {
      throw new Error("That level does not contain a usable object layout.");
    }
    const header = properties(sections[0]);
    const blocks = [];
    const others = [];
    const seen = new Set();
    let rawMaxX = 0;
    let parsedObjects = 0;
    let finishX = 0;

    for (const section of sections.slice(1)) {
      if (!section.startsWith("1,")) continue;
      const object = properties(section);
      const objectId = Math.floor(number(object[1]));
      const gdX = number(object[2], NaN);
      const gdY = number(object[3], NaN);
      if (!objectId || !Number.isFinite(gdX) || !Number.isFinite(gdY)) continue;
      parsedObjects += 1;
      rawMaxX = Math.max(rawMaxX, gdX);

      if (objectId === 34) {
        finishX = Math.max(finishX, gdX);
        continue;
      }
      if (object[121] === "1") continue;

      const uniformScale = clamp(Math.abs(number(object[32], 1)), 0.2, 5);
      const scaleX = clamp(Math.abs(number(object[128], uniformScale)), 0.2, 8);
      const scaleY = clamp(Math.abs(number(object[129], uniformScale)), 0.2, 8);
      const rotation = normalizeRotation(number(object[6]));
      const transform = {
        rotation,
        flipX: object[4] === "1",
        flipY: object[5] === "1",
        scaleX,
        scaleY,
        reverse: object[117] === "1",
      };

      if (SPEEDS.has(objectId)) {
        const item = makeItem("portal", gdX, gdY, 26, 82, transform, objectId);
        item.subtype = "speed";
        item.value = SPEEDS.get(objectId);
        others.push(item);
        continue;
      }
      if (MODE_PORTALS.has(objectId)) {
        const item = makeItem("portal", gdX, gdY, 26, 82, transform, objectId);
        item.subtype = "mode";
        item.value = MODE_PORTALS.get(objectId);
        others.push(item);
        continue;
      }
      if (STATE_PORTALS.has(objectId)) {
        const [subtype, value] = STATE_PORTALS.get(objectId);
        const item = makeItem("portal", gdX, gdY, 26, 82, transform, objectId);
        item.subtype = subtype;
        item.value = value;
        others.push(item);
        continue;
      }
      if (TELEPORT_IDS.has(objectId)) {
        addTeleportItems(others, object, gdX, gdY, transform, objectId);
        continue;
      }
      if (PAD_TYPES.has(objectId)) {
        const item = makeItem("pad", gdX, gdY, GRID, 12, transform, objectId);
        item.subtype = PAD_TYPES.get(objectId);
        others.push(item);
        continue;
      }
      if (ORB_TYPES.has(objectId)) {
        const item = makeItem("orb", gdX, gdY, 28, 28, transform, objectId);
        item.subtype = ORB_TYPES.get(objectId);
        others.push(item);
        continue;
      }
      if (MODIFIER_TYPES.has(objectId)) {
        const item = makeItem("modifier", gdX, gdY, GRID, GRID, transform, objectId);
        item.subtype = MODIFIER_TYPES.get(objectId);
        item.value = clamp(Math.abs(number(object[10], 1)), 0.1, 10);
        others.push(item);
        continue;
      }
      if (SAW_IDS.has(objectId)) {
        const size = sawSize(objectId) * Math.max(scaleX, scaleY);
        others.push(makeItem("saw", gdX, gdY, size, size, { ...transform, scaleX: 1, scaleY: 1 }, objectId));
        continue;
      }
      if (RECT_HAZARD_IDS.has(objectId)) {
        others.push(makeItem("hazard", gdX, gdY, GRID, GRID, transform, objectId));
        continue;
      }
      if (SPIKE_IDS.has(objectId)) {
        const dimensions = spikeSize(objectId);
        others.push(makeItem("spike", gdX, gdY, dimensions.w, dimensions.h, transform, objectId));
        continue;
      }
      if (SLOPE_IDS.has(objectId)) {
        const width = WIDE_SLOPES.has(objectId) ? GRID * 2 : GRID;
        others.push(makeItem("slope", gdX, gdY, width, GRID, transform, objectId));
        continue;
      }
      if (!SOLID_IDS.has(objectId)) continue;

      const item = makeItem("block", gdX, gdY, GRID, GRID, transform, objectId);
      if (item.y < -500 || item.y > FLOOR_Y + 120) continue;
      const key = `${Math.round(item.x / 3)}:${Math.round(item.y / 3)}:${Math.round(item.w / 3)}:${Math.round(item.h / 3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      blocks.push(item);
    }

    const items = [...mergeBlocks(blocks), ...others]
      .filter((item) => item.x > -180 && item.x < rawMaxX + 300)
      .sort((left, right) => left.x - right.x || left.y - right.y)
      .map((item, index) => ({ ...item, id: index + 1, challenge: challengeFor(item) }));
    pairUnlinkedTeleports(items);
    const gameplayMaxX = items.reduce((best, item) => Math.max(best, item.x + item.w), 0);
    if (items.length < 3 || gameplayMaxX < 300) {
      throw new Error("That level did not contain enough supported gameplay objects.");
    }

    return {
      id: Number(record.id) || 0,
      name: String(record.name || `Level ${record.id}`),
      stars: Number(record.stars) || 0,
      likes: Number(record.likes) || 0,
      source: String(record.source || "Public Geometry Dash data"),
      sourceUrl: String(record.sourceUrl || ""),
      startSpeed: START_SPEEDS[clamp(Math.floor(number(header.kA4)), 0, 4)],
      startMode: MODE_NAMES[clamp(Math.floor(number(header.kA2)), 0, MODE_NAMES.length - 1)],
      startMini: header.kA3 === "1",
      items,
      length: Math.max(finishX || 0, gameplayMaxX + 180, rawMaxX + 60),
      objectCount: parsedObjects,
      gameplayObjectCount: items.length,
      catalogVersion: Number(CATALOG.version) || 0,
    };
  }

  function addTeleportItems(items, object, gdX, gdY, transform, objectId) {
    if (objectId === 747) {
      const offset = number(object[54], 90);
      const blue = makeItem("portal", gdX, gdY, 26, 82, transform, objectId);
      blue.subtype = "teleport-blue";
      blue.targetGdY = gdY + offset;
      const orange = makeItem("portal", gdX, gdY + offset, 26, 82, transform, objectId);
      orange.subtype = "teleport-orange";
      orange.targetGdY = gdY;
      items.push(blue, orange);
      return;
    }
    const item = makeItem("portal", gdX, gdY, 26, 82, transform, objectId);
    item.subtype = objectId === 2064 ? "teleport-orange" : "teleport-blue";
    item.linkGroup = String(object[108] || object[57] || "");
    items.push(item);
  }

  function pairUnlinkedTeleports(items) {
    const blue = items.filter((item) => item.subtype === "teleport-blue");
    const orange = items.filter((item) => item.subtype === "teleport-orange");
    for (const source of [...blue, ...orange]) {
      if (Number.isFinite(source.targetGdY)) {
        source.targetY = FLOOR_Y - source.targetGdY;
        continue;
      }
      const candidates = source.subtype === "teleport-blue" ? orange : blue;
      const linked = candidates
        .filter((candidate) => candidate !== source && (!source.linkGroup || candidate.linkGroup === source.linkGroup))
        .sort((left, right) => Math.abs(left.x - source.x) - Math.abs(right.x - source.x))[0];
      if (linked) source.targetY = linked.y + linked.h / 2;
    }
  }

  function makeItem(kind, gdX, gdY, baseWidth, baseHeight, transform, sourceId) {
    const width = baseWidth * transform.scaleX;
    const height = baseHeight * transform.scaleY;
    return {
      kind,
      x: gdX - width / 2,
      y: FLOOR_Y - gdY - height / 2,
      w: width,
      h: height,
      rotation: transform.rotation,
      flipX: transform.flipX,
      flipY: transform.flipY,
      reverse: transform.reverse,
      sourceId,
    };
  }

  function normalizeRotation(value) {
    return ((value % 360) + 360) % 360;
  }

  function mergeBlocks(blocks) {
    const mergeable = blocks.filter((block) => block.rotation === 0 && !block.flipX && !block.flipY);
    const mergeableSet = new Set(mergeable);
    const fixed = blocks.filter((block) => !mergeableSet.has(block));
    const rows = new Map();
    for (const block of mergeable) {
      const key = `${block.sourceId || 0}:${Math.round(block.y * 2) / 2}:${Math.round(block.h * 2) / 2}`;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push(block);
    }
    const merged = [...fixed];
    for (const row of rows.values()) {
      row.sort((left, right) => left.x - right.x);
      let previous = null;
      for (const block of row) {
        if (previous && block.x <= previous.x + previous.w + 2) {
          previous.w = Math.max(previous.x + previous.w, block.x + block.w) - previous.x;
        } else {
          previous = { ...block };
          merged.push(previous);
        }
      }
    }
    return merged;
  }

  function spikeSize(objectId) {
    if (HALF_SPIKES.has(objectId)) return { w: GRID, h: GRID / 2 };
    if (SMALL_SPIKES.has(objectId)) return { w: GRID / 2, h: GRID / 2 };
    if ([421, 422, 768, 1725, 1726, 1727, 2310].includes(objectId)) return { w: GRID * 2, h: GRID };
    return { w: GRID, h: GRID };
  }

  function sawSize(objectId) {
    if (LARGE_SAWS.has(objectId)) return 60;
    if (MEDIUM_SAWS.has(objectId)) return 45;
    if (SMALL_SAWS.has(objectId)) return 30;
    return 38;
  }

  function challengeFor(item) {
    if (item.kind === "block" || item.kind === "slope") return 1;
    if (item.kind === "portal") return 0;
    return 2;
  }

  window.GDNN_GD_IMPORT = { buildLevel };
})();
