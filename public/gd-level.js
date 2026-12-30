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
    [1594, "toggle"],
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
  const TELEPORT_IDS = new Set([747, 749, 2064, 2902]);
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

  const TRIGGERS = new Set(CATALOG.triggerIds);
  const PICKUPS = new Set(CATALOG.pickupIds);
  const INTERACTIVE = new Set([899, 901, 1007, 1049, 1268, 1346, 1611, 1811, 1817, 3600]);
  const KNOWN = new Set();
  for (const [a, b] of CATALOG.knownRanges) for (let i = a; i <= b; i++) KNOWN.add(i);

  function describe(id) {
    if (SPEEDS.has(id)) return ["portal", "speed", SPEEDS.get(id)];
    if (MODE_PORTALS.has(id)) return ["portal", "mode", MODE_PORTALS.get(id)];
    if (STATE_PORTALS.has(id)) return ["portal", ...STATE_PORTALS.get(id)];
    if (TELEPORT_IDS.has(id)) return ["portal", id === 747 || id === 2902 ? "teleport-blue" : "teleport-orange"];
    if (PAD_TYPES.has(id)) return ["pad", PAD_TYPES.get(id)];
    if (ORB_TYPES.has(id)) return ["orb", ORB_TYPES.get(id)];
    if (MODIFIER_TYPES.has(id)) return ["modifier", MODIFIER_TYPES.get(id)];
    if (SOLID_IDS.has(id)) return ["block"];
    if (SLOPE_IDS.has(id)) return ["slope"];
    if (SPIKE_IDS.has(id)) return ["spike"];
    if (SAW_IDS.has(id)) return ["saw"];
    if (RECT_HAZARD_IDS.has(id)) return ["hazard"];
    if (PICKUPS.has(id)) return ["pickup", [142, 1329].includes(id) ? "coin" : "item"];
    if (id === 3643) return ["pickup", "switch"];
    if (id === 914) return ["text"];
    if (id === 31) return ["start"];
    if (id === 34 || id === 1931) return ["finish"];
    if (TRIGGERS.has(id)) return ["trigger"];
    if (CATALOG.particleRanges.some(([a, b]) => id >= a && id <= b)) return ["particle"];
    return [KNOWN.has(id) ? "decoration" : "unknown"];
  }

  function dimensions(kind, id) {
    if (kind === "spike") return spikeSize(id);
    if (kind === "saw") return { w: sawSize(id), h: sawSize(id) };
    if (kind === "portal") return { w: 26, h: 82 };
    if (kind === "pad") return { w: GRID, h: 12 };
    if (kind === "orb") return { w: 28, h: 28 };
    return { w: WIDE_SLOPES.has(id) ? GRID * 2 : GRID, h: GRID };
  }

  function compile(record) {
    const { id, x, y, p } = record;
    const [kind, subtype, value] = describe(id);
    const uniform = number(p[32], 1) || 1;
    const sx = number(p[128], uniform) || uniform;
    const sy = number(p[129], uniform) || uniform;
    const size = dimensions(kind, id);
    const w = size.w * Math.min(256, Math.abs(sx));
    const h = size.h * Math.min(256, Math.abs(sy));
    const groups = [...new Set([p[33], ...(p[57] || "").split(".")].map(Number)
      .filter(n => Number.isSafeInteger(n) && n > 0))];
    const noTouch = p[121] === "1";
    const passive = ["decoration", "unknown", "text", "particle", "start", "finish"].includes(kind);
    const supportedTrigger = INTERACTIVE.has(id) && (id !== 899 || (+p[23] > 0 && !+p[50]));
    const active = !noTouch && !passive && (kind !== "trigger" || supportedTrigger);
    return {
      id: record.index + 1, sourceId: id, kind, subtype, active, noTouch, groups, p,
      x: x - w / 2, y: FLOOR_Y - y - h / 2, w, h,
      rotation: ((number(p[6]) % 360) + 360) % 360,
      flipX: (p[4] === "1") !== (sx < 0), flipY: (p[5] === "1") !== (sy < 0),
      reverse: p[117] === "1", z: number(p[24]), order: number(p[25]),
      value: kind === "modifier" ? clamp(Math.abs(number(p[10], 1)), 0.1, 10) : value,
      label: kind === "text" ? window.GDNN_CODEC.label(p[31]) : "",
      challenge: ["block", "slope"].includes(kind) ? 1 : ["spike", "saw", "hazard"].includes(kind) ? 2 : 0,
    };
  }

  function pairPortals(items) {
    const exits = new Map();
    const key = item => Number(item.p[108]) || item.groups[0] || 0;
    for (const item of items) {
      if (item.subtype !== "teleport-orange" || item.synthetic) continue;
      for (const group of new Set([key(item), ...item.groups])) {
        if (!exits.has(group)) exits.set(group, []);
        exits.get(group).push(item);
      }
    }
    for (const item of items) {
      if (item.sourceId !== 2902) continue;
      const list = exits.get(Number(item.p[51]) || key(item));
      if (!list?.length) continue;
      let lo = 0, hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].x < item.x) lo = mid + 1;
        else hi = mid;
      }
      const exit = !lo || (lo < list.length && list[lo].x - item.x < item.x - list[lo - 1].x)
        ? list[lo] : list[lo - 1];
      item.targetX = exit.x + exit.w / 2;
      item.targetY = exit.y + exit.h / 2;
    }
  }

  async function buildLevel(record) {
    const raw = await window.GDNN_CODEC.decode(record.encodedLevel);
    const { header, records } = window.GDNN_CODEC.parse(raw);
    const colors = new Map();
    for (const channel of (header.kS38 || "").split("|")) {
      const data = channel.split("_");
      const parts = Object.create(null);
      for (let i = 0; i + 1 < data.length; i += 2) parts[data[i]] = data[i + 1];
      if (parts[6]) colors.set(parts[6], "rgb(" + [1, 2, 3].map(i => clamp(number(parts[i]), 0, 255)).join(",") + ")");
    }
    const items = [];
    const counts = Object.create(null);
    let right = 0, end = Infinity, gameplay = 0, invalid = 0, disabled = 0, unsupported = 0;
    for (const r of records) {
      if (!r.valid) { invalid++; continue; }
      const item = compile(r);
      item.tint = colors.get(r.p[21]);
      r.item = item;
      items.push(item);
      counts[item.kind] = (counts[item.kind] || 0) + 1;
      if (item.active) gameplay++;
      if (item.noTouch) disabled++;
      if (item.kind === "trigger" && !item.active && !item.noTouch) unsupported++;
      if (item.kind === "finish" && !item.noTouch && r.x > 0) end = Math.min(end, r.x);
      right = Math.max(right, r.x);
      if (r.id === 747) {
        const offset = number(r.p[54], 90);
        item.targetY = FLOOR_Y - r.y - offset;
        items.push({ ...item, id: -item.id, y: item.y - offset, subtype: "teleport-orange",
          synthetic: true, active: false, targetY: undefined });
      }
    }
    items.sort((a, b) => a.x - b.x || a.id - b.id);
    pairPortals(items);
    const unresolved = { unknown: {}, triggers: {} };
    for (const item of items) {
      const group = item.kind === "unknown" ? unresolved.unknown :
        item.kind === "trigger" && !item.active && !item.noTouch ? unresolved.triggers : null;
      if (group) group[item.sourceId] = (group[item.sourceId] || 0) + 1;
    }
    const warnings = [];
    if (invalid) warnings.push(invalid + " malformed records retained without geometry");
    if (unsupported) warnings.push(unsupported + " triggers stored without execution");
    if (counts.unknown) warnings.push(counts.unknown + " unclassified objects shown as markers");
    if (items.some(i => i.sourceId === 2902 && i.targetY == null)) warnings.push("Unpaired teleport entrance");
    if (header.kA10 === "1") warnings.push("Two-player controls are shared");
    const inspectionOnly = header.kA22 === "1" || header.kA20 === "1" || header.kA29 === "1" || !gameplay;
    if (inspectionOnly) warnings.push("Inspection only. Training requires forward scrolling and active objects.");
    let fingerprint = 2166136261;
    for (let i = 0; i < raw.length; i++) fingerprint = Math.imul(fingerprint ^ raw.charCodeAt(i), 16777619);
    return {
      id: Number(record.id) || 0, name: String(record.name || "Imported level"),
      stars: number(record.stars), likes: number(record.likes),
      source: String(record.source || "Level data") + (record.stale ? " (offline cache)" : record.cached ? " (cached)" : ""),
      sourceUrl: String(record.sourceUrl || ""), fingerprint: (fingerprint >>> 0).toString(16),
      startSpeed: START_SPEEDS[Number(header.kA4)] || START_SPEEDS[0],
      startMode: MODE_NAMES[Number(header.kA2)] || "cube", startMini: header.kA3 === "1",
      startDual: header.kA8 === "1", startGravity: header.kA11 === "1" ? -1 : 1,
      startMirror: header.kA28 === "1", length: Number.isFinite(end) ? end : right + 180,
      objectCount: records.length, gameplayObjectCount: gameplay, catalogVersion: CATALOG.version,
      items, header, records, counts, invalid, disabled, unsupported, inspectionOnly, warnings, unresolved,
    };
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

  window.GDNN_GD_IMPORT = { buildLevel, describe };
})();
