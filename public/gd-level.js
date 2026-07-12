(() => {
  "use strict";

  const FLOOR_Y = 590;
  const GRID = 30;
  const SPEEDS = {
    200: 4.68,
    201: 5.8,
    202: 7.21,
    203: 8.71,
    1334: 10.72,
  };
  const START_SPEEDS = [5.8, 4.68, 7.21, 8.71, 10.72];
  const SPEED_IDS = new Set(Object.keys(SPEEDS).map(Number));
  const PORTAL_IDS = new Set([
    10, 11, 12, 13, 45, 46, 47, 99, 101, 111, 286, 287, 660, 745, 1163, 1164,
    1231, 1331, 1705,
  ]);
  const TRIGGER_IDS = new Set([
    29, 30, 32, 33, 105, 142, 228, 229, 338, 899, 901, 915, 1006, 1007, 1049,
    1268, 1346, 1347, 1520, 1585, 1616, 2067, 2901, 3016, 3017, 3018, 3019, 3020,
    3021, 3022, 3023, 3024, 3025, 3029, 3030, 3031, 3032, 3033, 3034, 3607, 3608,
    3609, 3612, 3613, 3614, 3615, 3617, 3618, 3619, 3620, 3641, 3642,
  ]);
  const PAD_IDS = new Set([35, 67, 140, 1332]);
  const ORB_IDS = new Set([36, 84, 141, 143, 1022, 1330, 1704, 1751]);
  const SPIKE_IDS = new Set([
    8, 9, 39, 40, 61, 88, 89, 98, 103, 144, 145, 177, 178, 179, 191, 195, 196,
    198, 199, 205, 216, 217, 218, 243, 244, 363, 364, 365, 366, 367, 368, 369,
    370, 392, 393, 397, 398, 399, 421, 422, 446, 447, 458, 459, 667, 675, 676,
    677, 720, 768, 989, 991, 1705, 1706, 1707, 1708, 1709, 1710, 1715, 1716,
    1717, 1718, 1719, 1720, 1721, 1722, 1723, 1724, 1725, 1726, 1727, 1728,
    1729, 1730, 1731, 1732, 1733, 1734, 1735, 1736,
  ]);
  const STRUCTURE_IDS = new Set([
    ...range(1, 7),
    ...range(39, 55),
    ...range(57, 83),
    ...range(85, 99),
    ...range(103, 114),
    130, 131, 132, 133, 134, 211, 216, 293, 305,
  ]);

  function range(start, end) {
    return Array.from({ length: end - start + 1 }, (_, index) => start + index);
  }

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

    for (const section of sections.slice(1)) {
      if (!section.startsWith("1,")) continue;
      const object = properties(section);
      const objectId = Math.floor(number(object[1]));
      const gdX = number(object[2]);
      const gdY = number(object[3]);
      if (!objectId || !Number.isFinite(gdX) || !Number.isFinite(gdY)) continue;
      parsedObjects += 1;
      rawMaxX = Math.max(rawMaxX, gdX);

      const scale = clamp(Math.abs(number(object[32], 1)), 0.45, 3);
      const rotation = normalizeRotation(number(object[6]) + (object[5] === "1" ? 180 : 0));

      if (SPEED_IDS.has(objectId)) {
        const item = makeItem("speed", gdX, gdY, 24, 80, rotation, objectId);
        item.speed = SPEEDS[objectId];
        others.push(item);
        continue;
      }
      if (TRIGGER_IDS.has(objectId) || PORTAL_IDS.has(objectId)) continue;
      if (PAD_IDS.has(objectId)) {
        const item = makeItem("pad", gdX, gdY, GRID * scale, 10 * scale, rotation, objectId);
        item.power = padPower(objectId);
        others.push(item);
        continue;
      }
      if (ORB_IDS.has(objectId)) {
        const item = makeItem("orb", gdX, gdY, 24 * scale, 24 * scale, rotation, objectId);
        item.power = orbPower(objectId);
        others.push(item);
        continue;
      }
      if (SPIKE_IDS.has(objectId)) {
        others.push(makeItem("spike", gdX, gdY, GRID * scale, GRID * scale, rotation, objectId));
        continue;
      }
      if (!STRUCTURE_IDS.has(objectId)) continue;

      const item = makeItem("block", gdX, gdY, GRID * scale, GRID * scale, rotation, objectId);
      if (item.y < -100 || item.y > FLOOR_Y + 30) continue;
      const key = `${Math.round(item.x / 5)}:${Math.round(item.y / 5)}:${Math.round(item.w / 5)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      blocks.push(item);
    }

    const items = [...mergeBlocks(blocks), ...others]
      .filter((item) => item.x > -120 && item.x < rawMaxX + 240)
      .sort((left, right) => left.x - right.x || left.y - right.y)
      .map((item, index) => ({ ...item, id: index + 1, challenge: item.kind === "block" ? 1 : 2 }));
    const gameplayMaxX = items.reduce((best, item) => Math.max(best, item.x + item.w), 0);
    if (items.length < 3 || gameplayMaxX < 300) {
      throw new Error("That level did not contain enough supported cube-layout objects.");
    }

    return {
      id: Number(record.id) || 0,
      name: String(record.name || `Level ${record.id}`),
      stars: Number(record.stars) || 0,
      likes: Number(record.likes) || 0,
      source: String(record.source || "Public Geometry Dash data"),
      sourceUrl: String(record.sourceUrl || ""),
      startSpeed: START_SPEEDS[clamp(Math.floor(number(header.kA4)), 0, 4)],
      items,
      length: Math.max(gameplayMaxX + 180, rawMaxX + 60),
      objectCount: parsedObjects,
      gameplayObjectCount: items.length,
    };
  }

  function makeItem(kind, gdX, gdY, width, height, rotation, sourceId) {
    return {
      kind,
      x: gdX - width / 2,
      y: FLOOR_Y - gdY - height / 2,
      w: width,
      h: height,
      rotation,
      sourceId,
    };
  }

  function normalizeRotation(value) {
    return ((value % 360) + 360) % 360;
  }

  function mergeBlocks(blocks) {
    const rows = new Map();
    for (const block of blocks) {
      const key = `${Math.round(block.y * 2) / 2}:${Math.round(block.h * 2) / 2}`;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push(block);
    }
    const merged = [];
    for (const row of rows.values()) {
      row.sort((left, right) => left.x - right.x);
      for (const block of row) {
        const previous = merged[merged.length - 1];
        if (previous && Math.abs(previous.y - block.y) < 0.6
          && Math.abs(previous.h - block.h) < 0.6 && block.x <= previous.x + previous.w + 2) {
          previous.w = Math.max(previous.x + previous.w, block.x + block.w) - previous.x;
        } else {
          merged.push({ ...block });
        }
      }
    }
    return merged;
  }

  function padPower(objectId) {
    if (objectId === 140) return -12.5;
    if (objectId === 67) return -17.2;
    if (objectId === 1332) return -16.2;
    return -15.2;
  }

  function orbPower(objectId) {
    if (objectId === 141) return -12.5;
    if (objectId === 1022) return 10.5;
    if (objectId === 1330) return -16.5;
    return -15.0;
  }

  window.GDNN_GD_IMPORT = { buildLevel };
})();
