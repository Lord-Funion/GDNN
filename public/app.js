(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const gdTextures = window.GDNN_TEXTURES;
  const launchOverlay = document.getElementById("launchOverlay");
  const launchForm = document.getElementById("launchForm");
  const durationInput = document.getElementById("durationInput");
  const populationInput = document.getElementById("populationInput");
  const speedInput = document.getElementById("speedInput");
  const speedValue = document.getElementById("speedValue");
  const logFpsInput = document.getElementById("logFpsInput");
  const levelModeInput = document.getElementById("levelModeInput");
  const levelIdField = document.getElementById("levelIdField");
  const levelIdInput = document.getElementById("levelIdInput");
  const formError = document.getElementById("formError");
  const stopButton = document.getElementById("stopButton");
  const restartButton = document.getElementById("restartButton");
  const finishPanel = document.getElementById("finishPanel");
  const finishSummary = document.getElementById("finishSummary");
  const openLogLink = document.getElementById("openLogLink");
  const runState = document.getElementById("runState");
  const timerText = document.getElementById("timerText");
  const logState = document.getElementById("logState");
  const generationText = document.getElementById("generationText");
  const aliveText = document.getElementById("aliveText");
  const bestText = document.getElementById("bestText");
  const difficultyText = document.getElementById("difficultyText");

  const VIEW_W = 1280;
  const VIEW_H = 720;
  const FLOOR_Y = 590;
  const CEILING_Y = 48;
  const PLAYER = 34;
  const MINI_PLAYER = 24;
  const GRAVITY = 0.82;
  const MAX_FALL_Y = VIEW_H + 140;
  const NETWORK = { version: 2, inputs: 32, hidden: 24, outputs: 2 };
  const MODES = ["cube", "ship", "ball", "ufo", "wave", "robot", "spider", "swing"];
  const MODE_CODE = Object.fromEntries(MODES.map((mode, index) => [mode, index]));
  const KIND_CODE = { spike: 1, block: 2, gap: 3, pad: 4, orb: 5, speed: 6, portal: 7, slope: 8, saw: 9, hazard: 10, modifier: 11 };
  const CODE_KIND = { 1: "spike", 2: "block", 3: "gap", 4: "pad", 5: "orb", 6: "speed", 7: "portal", 8: "slope", 9: "saw", 10: "hazard", 11: "modifier" };
  const SENSE_KINDS = new Set(["spike", "saw", "hazard", "portal", "pad", "orb", "modifier"]);
  const RATED_PATTERNS = window.GDNN_RATED_PATTERNS || {
    motifs: [{ sourceId: 0, offsets: [0], weight: 1 }],
    pacing: [280, 320, 430],
    sources: [],
  };

  let trainer = null;
  let demoLevel = null;
  let lastHudUpdate = 0;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function sigmoid(value) {
    return 1 / (1 + Math.exp(-value));
  }

  function round(value, places = 2) {
    const scale = 10 ** places;
    return Math.round(value * scale) / scale;
  }

  function difficultyAt(x) {
    const raw = (x - 1000) / 14500;
    return clamp(raw, 0, 1);
  }

  function speedFor(x) {
    const d = difficultyAt(x);
    return lerp(5.8, 11.35, d);
  }

  function parseDuration(text) {
    const match = String(text).trim().toLowerCase()
      .match(/^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?$/);
    if (!match || match.slice(1).every((value) => value === undefined)) {
      throw new Error("Use 30s or the format 0h 2m 30s.");
    }
    const totalSeconds = Number(match[1] || 0) * 3600
      + Number(match[2] || 0) * 60
      + Number(match[3] || 0);
    const durationMs = totalSeconds * 1000;
    if (durationMs <= 0) {
      throw new Error("Use at least 1s.");
    }
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return { hours, minutes, seconds, durationMs, label: `${hours}h ${minutes}m ${seconds}s` };
  }

  function formatRemaining(ms) {
    const safe = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    return `${h}h ${m}m ${String(s).padStart(2, "0")}s`;
  }

  function formatInt(value) {
    return Math.max(0, Math.floor(value)).toLocaleString();
  }

  class Rng {
    constructor(seed) {
      this.state = seed >>> 0;
      if (this.state === 0) {
        this.state = 0x6d2b79f5;
      }
    }

    next() {
      let t = (this.state += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    range(min, max) {
      return min + (max - min) * this.next();
    }

    int(min, maxInclusive) {
      return Math.floor(this.range(min, maxInclusive + 1));
    }
  }

  class Brain {
    constructor(w1, w2) {
      this.w1 = w1;
      this.w2 = w2;
    }

    static random(rng) {
      const w1 = makeMatrix(NETWORK.hidden, NETWORK.inputs + 1, () => rng.range(-1.3, 1.3));
      const w2 = makeMatrix(NETWORK.outputs, NETWORK.hidden + 1, () => rng.range(-1.2, 1.2));
      return new Brain(w1, w2);
    }

    static fromCompact(value) {
      if (!value || !Array.isArray(value.w1) || !Array.isArray(value.w2)) return null;
      if (value.w1.length !== NETWORK.hidden || value.w2.length !== NETWORK.outputs) return null;
      if (value.w1.some((row) => !Array.isArray(row) || row.length !== NETWORK.inputs + 1)) return null;
      if (value.w2.some((row) => !Array.isArray(row) || row.length !== NETWORK.hidden + 1)) return null;
      return new Brain(value.w1.map((row) => row.slice()), value.w2.map((row) => row.slice()));
    }

    static crossover(a, b, rng) {
      const w1 = a.w1.map((row, r) => row.map((value, c) => (rng.next() < 0.5 ? value : b.w1[r][c])));
      const w2 = a.w2.map((row, r) => row.map((value, c) => (rng.next() < 0.5 ? value : b.w2[r][c])));
      return new Brain(w1, w2);
    }

    clone() {
      return new Brain(this.w1.map((row) => row.slice()), this.w2.map((row) => row.slice()));
    }

    mutate(rng, rate, strength) {
      mutateMatrix(this.w1, rng, rate, strength);
      mutateMatrix(this.w2, rng, rate, strength);
      return this;
    }

    forward(inputs) {
      const hidden = new Array(NETWORK.hidden);
      for (let r = 0; r < NETWORK.hidden; r += 1) {
        let sum = this.w1[r][NETWORK.inputs];
        for (let c = 0; c < NETWORK.inputs; c += 1) {
          sum += inputs[c] * this.w1[r][c];
        }
        hidden[r] = Math.tanh(sum);
      }

      const outputs = new Array(NETWORK.outputs);
      for (let r = 0; r < NETWORK.outputs; r += 1) {
        let sum = this.w2[r][NETWORK.hidden];
        for (let c = 0; c < NETWORK.hidden; c += 1) {
          sum += hidden[c] * this.w2[r][c];
        }
        outputs[r] = sigmoid(sum);
      }
      return outputs;
    }

    compact() {
      return {
        w1: this.w1.map((row) => row.map((value) => round(value, 4))),
        w2: this.w2.map((row) => row.map((value) => round(value, 4))),
      };
    }
  }

  function makeMatrix(rows, cols, factory) {
    return Array.from({ length: rows }, () => Array.from({ length: cols }, factory));
  }

  function mutateMatrix(matrix, rng, rate, strength) {
    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix[r].length; c += 1) {
        if (rng.next() < rate) {
          matrix[r][c] = clamp(matrix[r][c] + rng.range(-strength, strength), -4, 4);
        }
      }
    }
  }

  class Level {
    constructor(seed) {
      this.seed = seed >>> 0;
      this.rng = new Rng((this.seed ^ 0x9e3779b9) >>> 0);
      this.items = [];
      this.nextX = 430;
      this.nextId = 1;
      this.mode = "endless";
      this.name = "Endless rated patterns";
      this.startMode = "cube";
      this.startMini = false;
      this.startSpeed = 5.8;
    }

    ensureUntil(maxX) {
      while (this.nextX < maxX) {
        this.generateGroup();
      }
    }

    generateGroup() {
      const d = difficultyAt(this.nextX);
      const authoredPacing = RATED_PATTERNS.pacing[this.rng.int(0, RATED_PATTERNS.pacing.length - 1)];
      const spacing = clamp(lerp(authoredPacing * 0.88, authoredPacing * 0.46, d)
        + this.rng.range(-28, 34) * (1 - d * 0.25), 88, 390);
      const x = this.nextX + spacing;
      const roll = this.rng.next();
      const maxSpikes = d < 0.16 ? 1 : d < 0.48 ? 2 : 4;
      const candidates = RATED_PATTERNS.motifs.filter((motif) => motif.offsets.length <= maxSpikes);
      const motif = this.pickWeighted(candidates.length ? candidates : RATED_PATTERNS.motifs);
      const motifScale = lerp(1.55, 1.02, d);
      const offsets = motif.offsets.map((offset) => offset * motifScale);
      const challenge = d >= 0.92 ? 3 : d >= 0.72 ? 2 : d >= 0.42 ? 1 : 0;
      const spikeW = lerp(36, 24, d);
      const spikeH = lerp(45, 66, d);
      let baseX = x;
      let groupWidth = 0;

      if (d >= 0.38 && roll < lerp(0.08, 0.24, d)) {
        const gapW = lerp(86, 188, d);
        this.add("gap", x, gapW, 0, challenge);
        baseX = x + gapW + lerp(76, 42, d);
        groupWidth = baseX - x;
      } else if (d >= 0.52 && roll < lerp(0.18, 0.42, d)) {
        const blockW = lerp(40, 27, d);
        this.add("block", x, blockW, lerp(50, 72, d), challenge);
        baseX = x + lerp(94, 62, d);
        groupWidth = baseX - x;
      } else if (d < 0.18 && roll > 0.82) {
        this.add("block", x, 38, 38, 0);
        this.nextX = x + 38;
        return;
      }

      for (const offset of offsets) {
        this.add("spike", baseX + offset, spikeW, spikeH, challenge);
      }
      groupWidth = Math.max(groupWidth, baseX - x + offsets[offsets.length - 1] + spikeW);

      if (d >= 0.78 && roll > 0.72) {
        const timingWindow = lerp(126, 70, d);
        this.add("spike", x + groupWidth + timingWindow, spikeW, spikeH, challenge);
        groupWidth += timingWindow + spikeW;
        if (d >= 0.94) {
          this.add("block", x + groupWidth + lerp(72, 48, d), 25, 66, 3);
          groupWidth += lerp(97, 73, d);
        }
      }

      this.nextX = x + groupWidth;
    }

    pickWeighted(motifs) {
      const total = motifs.reduce((sum, motif) => sum + motif.weight, 0);
      let roll = this.rng.range(0, total);
      for (const motif of motifs) {
        roll -= motif.weight;
        if (roll <= 0) {
          return motif;
        }
      }
      return motifs[motifs.length - 1];
    }

    add(kind, x, w, h, challenge) {
      this.items.push({
        id: this.nextId,
        kind,
        x,
        w,
        h,
        y: kind === "gap" ? FLOOR_Y : FLOOR_Y - h,
        rotation: 0,
        challenge,
      });
      this.nextId += 1;
    }

    isGapAt(worldX) {
      this.ensureUntil(worldX + 400);
      for (const item of this.items) {
        if (item.kind === "gap" && worldX > item.x + 3 && worldX < item.x + item.w - 3) {
          return true;
        }
      }
      return false;
    }

    itemsNear(startX, endX) {
      this.ensureUntil(endX + 600);
      return this.items.filter((item) => item.x + item.w >= startX && item.x <= endX);
    }

    modifiersNear() {
      return [];
    }

    nextHazards(x, count) {
      this.ensureUntil(x + 1600);
      const hazards = [];
      for (const item of this.items) {
        if (item.x + item.w >= x - 8) {
          hazards.push(item);
          if (hazards.length >= count) {
            break;
          }
        }
      }
      while (hazards.length < count) {
        hazards.push({ kind: "spike", x: x + 900, w: 30, h: 40, challenge: 0 });
      }
      return hazards;
    }

    snapshot(startX, endX) {
      return this.itemsNear(startX, endX).map(encodeItem);
    }

    speedAt(x) {
      return speedFor(x);
    }

    progressAt(x) {
      return difficultyAt(x);
    }

    isComplete() {
      return false;
    }
  }

  class ImportedLevel {
    constructor(data) {
      this.mode = "imported";
      this.id = data.id;
      this.name = data.name;
      this.stars = data.stars;
      this.likes = data.likes;
      this.source = data.source;
      this.sourceUrl = data.sourceUrl;
      this.objectCount = data.objectCount;
      this.gameplayObjectCount = data.gameplayObjectCount;
      this.length = data.length;
      this.startSpeed = data.startSpeed;
      this.startMode = MODES.includes(data.startMode) ? data.startMode : "cube";
      this.startMini = Boolean(data.startMini);
      this.items = data.items;
      for (const item of this.items) {
        if (item.kind === "spike") itemPolygon(item, "triangle");
        if (item.kind === "slope") itemPolygon(item, "slope");
        if ((item.kind === "block" || item.kind === "hazard") && item.rotation) itemPolygon(item, "rectangle");
      }
      this.speedChanges = this.items.filter((item) => item.kind === "speed"
        || (item.kind === "portal" && item.subtype === "speed"));
      this.bucketSize = 300;
      this.buckets = buildSpatialBuckets(this.items, this.bucketSize);
      this.modifierItems = this.items.filter((item) => item.kind === "modifier");
      this.modifierBuckets = buildSpatialBuckets(this.modifierItems, this.bucketSize);
      this.visualItems = simplifyImportedItems(this.items);
      this.visualBuckets = buildSpatialBuckets(this.visualItems, this.bucketSize);
      this.senseItems = this.visualItems
        .filter((item) => item.kind !== "speed")
        .sort((left, right) => left.x - right.x);
    }

    ensureUntil() {}

    isGapAt() {
      return false;
    }

    itemsNear(startX, endX) {
      return querySpatialBuckets(this.buckets, this.bucketSize, startX, endX);
    }

    modifiersNear(startX, endX) {
      if (this.modifierItems.length === 0) return this.modifierItems;
      return querySpatialBuckets(this.modifierBuckets, this.bucketSize, startX, endX);
    }

    visualItemsNear(startX, endX) {
      return querySpatialBuckets(this.visualBuckets, this.bucketSize, startX, endX);
    }

    nextHazards(x, count, agentY = FLOOR_Y - PLAYER) {
      const hazards = [];
      const start = lowerBoundByX(this.senseItems, x - 8);
      for (let index = start; index < this.senseItems.length; index += 1) {
        const item = this.senseItems[index];
        if (item.x > x + 1600) break;
        if (!SENSE_KINDS.has(item.kind)
          && (Math.max(item.w, item.h) < 18 || item.y + item.h < agentY - 100 || item.y > agentY + 180)) continue;
        if (hazards.some((previous) => previous.kind === item.kind && Math.abs(previous.x - item.x) < 7)) continue;
        hazards.push(item);
        if (hazards.length >= count) break;
      }
      while (hazards.length < count) {
        hazards.push({ kind: "spike", x: x + 900, y: FLOOR_Y - 40, w: 30, h: 40, challenge: 0 });
      }
      return hazards;
    }

    snapshot(startX, endX) {
      const items = this.visualItemsNear(startX, endX);
      if (items.length <= 180) return items.map(encodeItem);
      const important = items.filter((item) => !["block", "slope"].includes(item.kind));
      const structure = items.filter((item) => item.kind === "block" || item.kind === "slope")
        .sort((left, right) => right.w * right.h - left.w * left.h)
        .slice(0, Math.max(0, 180 - important.length));
      return [...important, ...structure].sort((left, right) => left.x - right.x).map(encodeItem);
    }

    speedAt(x) {
      let speed = this.startSpeed;
      for (const change of this.speedChanges) {
        if (change.x > x) break;
        speed = change.speed || change.value || speed;
      }
      return speed;
    }

    progressAt(x) {
      return clamp(x / Math.max(1, this.length), 0, 1);
    }

    isComplete(x) {
      return x >= this.length;
    }
  }

  function buildSpatialBuckets(items, bucketSize) {
    const buckets = new Map();
    for (const item of items) {
      const first = Math.floor(item.x / bucketSize);
      const last = Math.floor((item.x + item.w) / bucketSize);
      for (let bucket = first; bucket <= last; bucket += 1) {
        if (!buckets.has(bucket)) buckets.set(bucket, []);
        buckets.get(bucket).push(item);
      }
    }
    return buckets;
  }

  function querySpatialBuckets(buckets, bucketSize, startX, endX) {
      const found = new Map();
      const first = Math.floor(startX / bucketSize);
      const last = Math.floor(endX / bucketSize);
      for (let bucket = first; bucket <= last; bucket += 1) {
        for (const item of buckets.get(bucket) || []) {
          if (item.x + item.w >= startX && item.x <= endX) found.set(item.id, item);
        }
      }
      return [...found.values()].sort((left, right) => left.x - right.x);
  }

  function lowerBoundByX(items, x) {
    let low = 0;
    let high = items.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (items[middle].x < x) low = middle + 1; else high = middle;
    }
    return low;
  }

  function simplifyImportedItems(items) {
    const result = [];
    const seen = new Set();
    for (const item of items) {
      const grid = item.kind === "slope" ? 8 : 3;
      const key = [
        item.kind,
        item.sourceId || 0,
        item.subtype || "",
        Math.round(item.x / grid),
        Math.round(item.y / grid),
        Math.round(item.w / grid),
        Math.round(item.h / grid),
        Math.round((item.rotation || 0) / 3),
        item.flipX ? 1 : 0,
        item.flipY ? 1 : 0,
      ].join(":");
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(item);
    }
    return result;
  }

  function encodeItem(item) {
    const value = typeof item.value === "number" ? round(item.value, 3) : (item.value || "");
    return [
      KIND_CODE[item.kind] || 0,
      round(item.x, 1),
      round(item.w, 1),
      round(item.h, 1),
      item.challenge || 0,
      round(item.y ?? FLOOR_Y - item.h, 1),
      round(item.rotation || 0, 1),
      item.subtype || "",
      value,
      Number.isFinite(item.targetY) ? round(item.targetY, 1) : "",
      (item.flipX ? 1 : 0) | (item.flipY ? 2 : 0),
      Number(item.sourceId) || 0,
    ];
  }

  class Agent {
    constructor(id, brain, level) {
      this.id = id;
      this.brain = brain;
      this.reset(level);
    }

    reset(level) {
      this.mode = MODES.includes(level.startMode) ? level.startMode : "cube";
      this.mini = Boolean(level.startMini);
      this.size = this.mini ? MINI_PLAYER : PLAYER;
      this.x = 0;
      this.y = FLOOR_Y - this.size;
      this.vy = 0;
      this.gravity = 1;
      this.alive = true;
      this.grounded = true;
      this.action = 0;
      this.previousAction = 0;
      this.hold = 0;
      this.jumps = 0;
      this.fitness = 0;
      this.maxX = 0;
      this.ticksAlive = 0;
      this.controlChanges = 0;
      this.passedObjects = new Set();
      this.deathReason = "";
      this.trajectory = [];
      this.usedBoosts = new Set();
      this.usedPortals = new Set();
      this.completed = false;
      this.rotation = 0;
      this.mirror = false;
      this.dual = false;
      this.dualBody = null;
      this.dashAngle = null;
    }

    step(level) {
      if (!this.alive) return null;

      const outputs = this.brain.forward(makeInputs(this, level));
      this.previousAction = this.action;
      this.action = outputs[0] >= 0.5 ? 1 : 0;
      this.hold = outputs[1] >= 0.5 ? 1 : 0;
      const pressed = this.action === 1 && this.previousAction === 0;
      const held = this.action === 1 || this.hold === 1;
      if (this.action !== this.previousAction) this.controlChanges += 1;

      const speed = level.speedAt(this.x);
      const previousY = this.y;
      const previousDualY = this.dualBody?.y;
      const modifiers = level.modifiersNear(this.x - 90, this.x + this.size + 100);
      const primaryModifiers = modifierEffects(this, this, modifiers);
      const dualModifiers = this.dualBody ? modifierEffects(this, this.dualBody, modifiers) : null;
      if (primaryModifiers.dashStop) this.dashAngle = null;
      applyModePhysics(this, this, speed, pressed, held, primaryModifiers);
      if (this.dualBody) applyModePhysics(this, this.dualBody, speed, pressed, held, dualModifiers);

      let horizontalSpeed = clamp(speed + primaryModifiers.forceX, speed * 0.35, speed + 8);
      if (this.dashAngle !== null && held) {
        const radians = this.dashAngle * Math.PI / 180;
        horizontalSpeed = Math.max(speed, 10.5) * Math.max(0.35, Math.cos(radians));
        this.vy = Math.sin(radians) * Math.max(speed, 10.5);
        if (this.dualBody) this.dualBody.vy = this.vy * this.dualBody.gravity * this.gravity;
      } else if (this.dashAngle !== null) {
        this.dashAngle = null;
      }

      this.x += horizontalSpeed;
      this.y += this.vy;
      if (this.dualBody) this.dualBody.y += this.dualBody.vy;
      const items = level.itemsNear(this.x - 90, this.x + this.size + 100);

      const primaryDeath = resolveBody(this, this, previousY, level, items, pressed, primaryModifiers);
      const dualDeath = this.dualBody
        ? resolveBody(this, this.dualBody, previousDualY, level, items, pressed, dualModifiers)
        : null;
      if (primaryDeath || dualDeath) return this.kill(primaryDeath || dualDeath);

      for (const item of items) {
        if (item.kind !== "portal" || this.usedPortals.has(item.id)) continue;
        if (rectsOverlap(this.x, this.y, this.size, this.size, item.x, item.y, item.w, item.h)) {
          this.usedPortals.add(item.id);
          activatePortal(this, item);
        }
      }

      updateRotation(this, horizontalSpeed);

      if (level.isComplete(this.x)) return this.complete(level);

      this.ticksAlive += 1;
      this.maxX = Math.max(this.maxX, this.x);
      for (const item of items) {
        if (this.x > item.x + item.w && !this.passedObjects.has(item.id)) this.passedObjects.add(item.id);
      }
      this.updateFitness();
      return null;
    }

    updateFitness() {
      this.fitness = this.maxX
        + this.passedObjects.size * 3
        + this.ticksAlive * 0.002
        - this.controlChanges * 0.012;
    }

    kill(reason) {
      this.alive = false;
      this.deathReason = reason;
      this.updateFitness();
      const penalty = { spike: 18, saw: 18, hazard: 18, block: 12, slope: 12, pit: 16, ceiling: 10, floor: 10 }[reason] || 8;
      this.fitness = Math.max(0, this.fitness - penalty);
      return reason;
    }

    complete(level) {
      this.alive = false;
      this.completed = true;
      this.deathReason = "complete";
      this.maxX = Math.max(this.maxX, level.length);
      this.updateFitness();
      this.fitness += 1500;
      return "complete";
    }
  }

  function applyModePhysics(agent, body, speed, pressed, held, modifiers) {
    const miniScale = agent.mini ? 0.84 : 1;
    const jump = jumpPower(speed) * miniScale;
    if (agent.dashAngle !== null && held) return;

    if (agent.mode === "ship") {
      let alongGravity = body.vy * body.gravity;
      alongGravity += held ? -0.62 : 0.48;
      body.vy = clamp(alongGravity, -6.4, 8) * body.gravity + modifiers.forceY;
      body.grounded = false;
      return;
    }
    if (agent.mode === "wave") {
      body.vy = (held ? -1 : 1) * body.gravity * waveVelocity(speed) + modifiers.forceY;
      body.grounded = false;
      return;
    }
    if (agent.mode === "ball" && pressed && body.grounded) {
      body.gravity *= -1;
      body.vy = body.gravity * jump * 0.3;
      body.grounded = false;
      agent.jumps += 1;
    } else if (agent.mode === "ufo" && pressed) {
      body.vy = -body.gravity * 7 * miniScale;
      body.grounded = false;
      agent.jumps += 1;
    } else if (agent.mode === "swing" && pressed) {
      body.gravity *= -1;
      body.vy *= 0.8;
      body.grounded = false;
      agent.jumps += 1;
    } else if ((agent.mode === "cube" || agent.mode === "robot") && held && body.grounded && !modifiers.jumpLock) {
      body.vy = -body.gravity * (agent.mode === "robot" ? jump * 0.58 : jump);
      body.grounded = false;
      agent.jumps += 1;
    }

    let acceleration = GRAVITY * body.gravity;
    if (agent.mode === "robot" && held && body.vy * body.gravity < -2) acceleration *= 0.2;
    if (agent.mode === "ball" || agent.mode === "spider") acceleration *= 0.78;
    if (agent.mode === "swing") acceleration *= 0.72;
    body.vy = clamp(body.vy + acceleration + modifiers.forceY, -18, 18);
  }

  function jumpPower(speed) {
    if (speed < 5.2) return 13.7;
    if (speed < 6.6) return 14.25;
    if (speed < 8) return 14.55;
    return 14.35;
  }

  function waveVelocity(speed) {
    return clamp(speed * 0.9, 4.2, 9.6);
  }

  function updateRotation(agent, horizontalSpeed) {
    if (agent.mode === "ship" || agent.mode === "wave") {
      agent.rotation = Math.atan2(agent.vy, Math.max(1, horizontalSpeed)) * 180 / Math.PI;
    } else if (agent.mode === "ufo" || agent.mode === "spider") {
      agent.rotation = 0;
    } else if (agent.grounded && (agent.mode === "cube" || agent.mode === "robot")) {
      agent.rotation = Math.round(agent.rotation / 90) * 90;
    } else {
      agent.rotation = normalizeAngle(agent.rotation + horizontalSpeed * 5.2 * agent.gravity);
    }
  }

  function resolveBody(agent, body, previousY, level, items, pressed, modifiers) {
    const groundMode = ["cube", "ball", "robot", "spider"].includes(agent.mode)
      || (agent.mode === "wave" && modifiers.waveSafe);
    const previousTop = previousY;
    const previousBottom = previousY + body.size;
    const currentTop = body.y;
    const currentBottom = body.y + body.size;
    const footX = agent.x + body.size * 0.5;
    let landing = null;

    if (groundMode && body.gravity === 1 && body.vy >= 0
      && !level.isGapAt(footX) && previousBottom <= FLOOR_Y + 5 && currentBottom >= FLOOR_Y) {
      landing = { y: FLOOR_Y, item: null };
    } else if (groundMode && body.gravity === -1 && body.vy <= 0
      && previousTop >= CEILING_Y - 5 && currentTop <= CEILING_Y) {
      landing = { y: CEILING_Y, item: null };
    }

    for (const item of items) {
      if (item.kind !== "block" && item.kind !== "slope") continue;
      const surface = solidSurfaceAt(item, footX, body.gravity);
      if (surface === null) continue;
      if (groundMode && body.gravity === 1 && body.vy >= 0
        && previousBottom <= surface + 5 && currentBottom >= surface) {
        if (!landing || surface < landing.y) landing = { y: surface, item };
      }
      if (groundMode && body.gravity === -1 && body.vy <= 0
        && previousTop >= surface - 5 && currentTop <= surface) {
        if (!landing || surface > landing.y) landing = { y: surface, item };
      }
    }

    if (landing) {
      body.y = body.gravity === 1 ? landing.y - body.size : landing.y;
      body.vy = 0;
      body.grounded = true;
    } else {
      body.grounded = false;
    }

    if (body.y > MAX_FALL_Y || body.y + body.size < -140) return "pit";
    if (!groundMode && body.y + body.size >= FLOOR_Y) return "floor";
    if (!groundMode && body.y <= CEILING_Y) return "ceiling";

    for (const item of items) {
      if (item.kind === "spike" && polygonRectHit(itemPolygon(item, "triangle"), agent.x, body.y, body.size, body.size)) return "spike";
      if (item.kind === "saw" && circleRectHit(item, agent.x, body.y, body.size, body.size)) return "saw";
      if (item.kind === "hazard" && polygonRectHit(itemPolygon(item, "rectangle"), agent.x, body.y, body.size, body.size)) return "hazard";
      if ((item.kind === "block" || item.kind === "slope") && item !== landing?.item
        && solidRectHit(item, agent.x, body.y, body.size, body.size)) {
        if (agent.mode === "wave" && modifiers.waveSafe) continue;
        if ((modifiers.headSafe || modifiers.flipGravity) && isHeadCollision(item, body, previousY)) {
          settleHeadContact(body, item);
          if (modifiers.flipGravity) body.gravity *= -1;
          continue;
        }
        return item.kind;
      }
      if (item.kind === "pad" && !agent.usedBoosts.has(item.id)
        && rectsOverlap(agent.x, body.y, body.size, body.size, item.x, item.y - 8, item.w, item.h + 16)) {
        agent.usedBoosts.add(item.id);
        activatePad(agent, body, item, level, items);
      }
      if (item.kind === "orb" && pressed && !agent.usedBoosts.has(item.id)) {
        const dx = agent.x + body.size / 2 - (item.x + item.w / 2);
        const dy = body.y + body.size / 2 - (item.y + item.h / 2);
        if (Math.hypot(dx, dy) <= 52) {
          agent.usedBoosts.add(item.id);
          activateOrb(agent, body, item, level, items);
        }
      }
    }

    if (agent.mode === "spider" && pressed && body.grounded && !modifiers.jumpLock) spiderTeleport(agent, body, level, items);
    return null;
  }

  function modifierEffects(agent, body, items) {
    const effects = {
      waveSafe: false,
      jumpLock: false,
      dashStop: false,
      headSafe: false,
      flipGravity: false,
      forceX: 0,
      forceY: 0,
    };
    for (const item of items) {
      if (item.kind !== "modifier"
        || !rectsOverlap(agent.x, body.y, body.size, body.size, item.x, item.y, item.w, item.h)) continue;
      if (item.subtype === "wave-safe") effects.waveSafe = true;
      else if (item.subtype === "jump-lock") effects.jumpLock = true;
      else if (item.subtype === "dash-stop") effects.dashStop = true;
      else if (item.subtype === "head-safe") effects.headSafe = true;
      else if (item.subtype === "gravity-flip") effects.flipGravity = true;
      else if (item.subtype === "force") {
        const radians = ((item.rotation || 0) - 90) * Math.PI / 180;
        const force = clamp(Number(item.value) || 1, 0.1, 10) * 0.75;
        effects.forceX += Math.cos(radians) * force;
        effects.forceY += Math.sin(radians) * force;
      } else if (item.subtype === "force-circle") {
        const dx = agent.x + body.size / 2 - (item.x + item.w / 2);
        const dy = body.y + body.size / 2 - (item.y + item.h / 2);
        const distance = Math.max(1, Math.hypot(dx, dy));
        const force = clamp(Number(item.value) || 1, 0.1, 10) * 0.75;
        effects.forceX += dx / distance * force;
        effects.forceY += dy / distance * force;
      }
    }
    return effects;
  }

  function isHeadCollision(item, body, previousY) {
    if (body.gravity === 1) {
      const underside = item.y + item.h;
      return previousY >= underside - 6 && body.y <= underside;
    }
    const previousBottom = previousY + body.size;
    const currentBottom = body.y + body.size;
    return previousBottom <= item.y + 6 && currentBottom >= item.y;
  }

  function settleHeadContact(body, item) {
    body.y = body.gravity === 1 ? item.y + item.h : item.y - body.size;
    body.vy = 0;
    body.grounded = true;
  }

  function activatePad(agent, body, item, level, items) {
    if (item.subtype === "spider") {
      spiderTeleport(agent, body, level, items);
      return;
    }
    if (item.subtype === "blue") {
      body.vy = -body.gravity * padPower(agent.mode, "blue");
      body.gravity *= -1;
    } else if (agent.mode !== "wave") {
      body.vy = -body.gravity * padPower(agent.mode, item.subtype);
    }
    body.grounded = false;
  }

  function padPower(mode, subtype) {
    const base = { yellow: 16, pink: 10.4, red: 20, blue: 6.4 }[subtype] || 14;
    const multiplier = {
      ship: subtype === "yellow" ? 0.5 : 0.54,
      ball: 0.6,
      ufo: subtype === "yellow" ? 0.5 : 0.62,
      spider: 0.6,
    }[mode] || 1;
    return base * multiplier;
  }

  function activateOrb(agent, body, item, level, items) {
    const base = jumpPower(level.speedAt(agent.x)) * orbModeMultiplier(agent.mode);
    if (item.subtype === "blue") {
      body.vy = -body.gravity * base * 0.4;
      body.gravity *= -1;
    } else if (item.subtype === "green") {
      body.vy = body.gravity * base;
      body.gravity *= -1;
    } else if (item.subtype === "black") {
      body.vy = body.gravity * 15;
    } else if (item.subtype === "pink") {
      body.vy = -body.gravity * base * 0.72;
    } else if (item.subtype === "red") {
      body.vy = -body.gravity * base * 1.38;
    } else if (item.subtype === "spider" || item.subtype === "teleport") {
      spiderTeleport(agent, body, level, items, item.rotation);
    } else if (item.subtype === "dash" || item.subtype === "gravity-dash") {
      if (item.subtype === "gravity-dash") body.gravity *= -1;
      agent.dashAngle = normalizeAngle(item.rotation || 0);
      body.vy = 0;
    } else {
      body.vy = -body.gravity * base;
    }
    body.grounded = false;
  }

  function orbModeMultiplier(mode) {
    return { ship: 0.72, ball: 0.7, ufo: 0.72, robot: 0.9, spider: 0.7, swing: 0.6 }[mode] || 1;
  }

  function activatePortal(agent, item) {
    if (item.subtype === "mode" && MODES.includes(item.value)) {
      agent.mode = item.value;
      agent.grounded = false;
      if (agent.dualBody) agent.dualBody.grounded = false;
    } else if (item.subtype === "gravity") {
      const gravity = item.value === "normal" ? 1 : item.value === "inverted" ? -1 : -agent.gravity;
      agent.gravity = gravity;
      if (agent.dualBody) agent.dualBody.gravity = -gravity;
    } else if (item.subtype === "size") {
      setMini(agent, item.value === "mini");
    } else if (item.subtype === "dual") {
      setDual(agent, item.value === "on");
    } else if (item.subtype === "mirror") {
      agent.mirror = item.value === "on";
    } else if (item.subtype === "teleport-blue" || item.subtype === "teleport-orange") {
      if (Number.isFinite(item.targetY)) agent.y = item.targetY - agent.size / 2;
    }
  }

  function setMini(agent, mini) {
    if (agent.mini === mini) return;
    const oldSize = agent.size;
    agent.mini = mini;
    agent.size = mini ? MINI_PLAYER : PLAYER;
    agent.y += (oldSize - agent.size) / 2;
    if (agent.dualBody) {
      agent.dualBody.y += (agent.dualBody.size - agent.size) / 2;
      agent.dualBody.size = agent.size;
    }
  }

  function setDual(agent, enabled) {
    if (enabled && !agent.dualBody) {
      agent.dual = true;
      agent.dualBody = {
        y: CEILING_Y + FLOOR_Y - agent.y - agent.size,
        vy: -agent.vy,
        gravity: -agent.gravity,
        grounded: false,
        size: agent.size,
      };
    } else if (!enabled) {
      agent.dual = false;
      agent.dualBody = null;
    }
  }

  function spiderTeleport(agent, body, level, nearbyItems, rotation = null) {
    let searchGravity = -body.gravity;
    if (rotation !== null) searchGravity = normalizeAngle(rotation) >= 90 && normalizeAngle(rotation) < 270 ? 1 : -1;
    const centerX = agent.x + body.size / 2;
    const candidates = level.itemsNear(agent.x - 30, agent.x + body.size + 30)
      .filter((item) => item.kind === "block" || item.kind === "slope")
      .map((item) => ({ item, surface: solidSurfaceAt(item, centerX, searchGravity) }))
      .filter(({ surface }) => surface !== null && (searchGravity === -1 ? surface < body.y : surface > body.y + body.size))
      .sort((left, right) => Math.abs(left.surface - body.y) - Math.abs(right.surface - body.y));
    const target = candidates[0]?.surface ?? (searchGravity === -1 ? CEILING_Y : FLOOR_Y);
    body.gravity = searchGravity === -1 ? -1 : 1;
    body.y = body.gravity === -1 ? target : target - body.size;
    body.vy = 0;
    body.grounded = true;
  }

  function makeInputs(agent, level) {
    const objects = level.nextHazards(agent.x, 3, agent.y);
    const clearance = agent.gravity === 1
      ? FLOOR_Y - (agent.y + agent.size)
      : agent.y - CEILING_Y;
    const inputs = [
      clamp((FLOOR_Y - agent.size - agent.y) / 280, -1, 1),
      clamp(agent.vy / 20, -1, 1),
      agent.grounded ? 1 : -1,
      agent.gravity,
      clamp(level.speedAt(agent.x) / 12, 0, 1),
      level.progressAt(agent.x),
      agent.mini ? 1 : -1,
      agent.dual ? 1 : -1,
      agent.action ? 1 : -1,
      clamp(clearance / 280, -1, 1),
    ];
    for (const mode of MODES) inputs.push(agent.mode === mode ? 1 : 0);
    for (const item of objects) {
      inputs.push(clamp((item.x - agent.x) / 700, -1, 1));
      inputs.push(clamp(((item.y ?? FLOOR_Y - item.h) - agent.y) / 320, -1, 1));
      inputs.push(clamp(Math.max(item.w, item.h) / 220, 0, 1));
      inputs.push((KIND_CODE[item.kind] || 0) / 11);
    }
    inputs.push(level.isGapAt(agent.x + agent.size * 0.5) ? 1 : -1);
    inputs.push(agent.dualBody ? clamp((agent.dualBody.y - agent.y) / 420, -1, 1) : 0);
    return inputs;
  }

  function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function normalizeAngle(value) {
    return ((value % 360) + 360) % 360;
  }

  function itemPolygon(item, shape = "triangle") {
    const cacheKey = `_polygon_${shape}`;
    if (item[cacheKey]) return item[cacheKey];
    const cx = item.x + item.w / 2;
    const cy = item.y + item.h / 2;
    const points = shape === "triangle"
      ? [[-item.w / 2, item.h / 2], [item.w / 2, item.h / 2], [0, -item.h / 2]]
      : shape === "slope"
        ? [[-item.w / 2, item.h / 2], [item.w / 2, item.h / 2], [item.w / 2, -item.h / 2]]
        : [[-item.w / 2, -item.h / 2], [item.w / 2, -item.h / 2], [item.w / 2, item.h / 2], [-item.w / 2, item.h / 2]];
    const radians = (item.rotation || 0) * Math.PI / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    const polygon = points.map(([rawX, rawY]) => {
      const x = rawX * (item.flipX ? -1 : 1);
      const y = rawY * (item.flipY ? -1 : 1);
      return [cx + x * cosine - y * sine, cy + x * sine + y * cosine];
    });
    Object.defineProperty(item, cacheKey, { value: polygon, enumerable: false });
    return polygon;
  }

  function solidSurfaceAt(item, x, gravity) {
    if (x < item.x - 2 || x > item.x + item.w + 2) return null;
    if (item.kind === "block" && !item.rotation) return gravity === 1 ? item.y : item.y + item.h;
    const points = itemPolygon(item, item.kind === "slope" ? "slope" : "rectangle");
    const intersections = [];
    for (let index = 0; index < points.length; index += 1) {
      const [x1, y1] = points[index];
      const [x2, y2] = points[(index + 1) % points.length];
      if ((x >= Math.min(x1, x2) && x <= Math.max(x1, x2)) && Math.abs(x2 - x1) > 0.001) {
        intersections.push(y1 + (x - x1) * (y2 - y1) / (x2 - x1));
      }
    }
    if (!intersections.length) return null;
    return gravity === 1 ? Math.min(...intersections) : Math.max(...intersections);
  }

  function solidRectHit(item, x, y, w, h) {
    if (item.kind === "block" && !item.rotation) return rectsOverlap(x, y, w, h, item.x, item.y, item.w, item.h);
    return polygonRectHit(itemPolygon(item, item.kind === "slope" ? "slope" : "rectangle"), x, y, w, h);
  }

  function circleRectHit(item, x, y, w, h) {
    const cx = item.x + item.w / 2;
    const cy = item.y + item.h / 2;
    const radius = Math.min(item.w, item.h) * 0.43;
    const nearestX = clamp(cx, x, x + w);
    const nearestY = clamp(cy, y, y + h);
    return (nearestX - cx) ** 2 + (nearestY - cy) ** 2 < radius ** 2;
  }

  function polygonRectHit(points, x, y, w, h) {
    const corners = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    if (corners.some((point) => pointInPolygon(point, points))) return true;
    if (points.some(([px, py]) => px > x && px < x + w && py > y && py < y + h)) return true;
    for (let a = 0; a < points.length; a += 1) {
      for (let b = 0; b < corners.length; b += 1) {
        if (segmentsIntersect(points[a], points[(a + 1) % points.length], corners[b], corners[(b + 1) % corners.length])) return true;
      }
    }
    return false;
  }

  function pointInPolygon([x, y], points) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi || 1e-9) + xi) inside = !inside;
    }
    return inside;
  }

  function segmentsIntersect([ax, ay], [bx, by], [cx, cy], [dx, dy]) {
    const cross = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
    const d1 = cross(ax, ay, bx, by, cx, cy);
    const d2 = cross(ax, ay, bx, by, dx, dy);
    const d3 = cross(cx, cy, dx, dy, ax, ay);
    const d4 = cross(cx, cy, dx, dy, bx, by);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }

  class TrainingLogger {
    constructor() {
      this.sessionId = "";
      this.logUrl = "";
      this.logFile = "";
      this.queue = [];
      this.inFlight = false;
      this.failed = false;
      this.fallback = [];
    }

    async start(meta) {
      try {
        const response = await fetch("api/session/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(meta),
        });
        if (!response.ok) {
          throw new Error("logger start failed");
        }
        const data = await response.json();
        this.sessionId = data.sessionId;
        this.logUrl = data.url;
        this.logFile = data.logFile;
        return data;
      } catch (error) {
        this.failed = true;
        this.fallback.push({
          type: "session_start",
          clientTime: Date.now() / 1000,
          logVersion: 2,
          ...meta,
        });
        return { ok: false, error };
      }
    }

    emit(event) {
      const item = {
        clientTime: Date.now() / 1000,
        ...event,
      };

      if (this.failed || !this.sessionId) {
        this.fallback.push(item);
        return;
      }

      this.queue.push(item);
      if (this.queue.length >= 120) {
        this.flush();
      }
    }

    async flush() {
      if (this.failed || this.inFlight || !this.sessionId || this.queue.length === 0) {
        return;
      }
      const batch = this.queue.splice(0, 200);
      this.inFlight = true;
      try {
        const response = await fetch("api/session/log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: this.sessionId, events: batch }),
        });
        if (!response.ok) {
          throw new Error("logger write failed");
        }
      } catch (error) {
        this.failed = true;
        this.fallback.push(...batch, ...this.queue);
        this.queue = [];
        console.warn(error);
      } finally {
        this.inFlight = false;
      }
    }

    async flushAll() {
      while (!this.failed && this.queue.length > 0) {
        await this.flush();
        if (this.inFlight) {
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
      }
    }

    async finish(reason, summary) {
      this.emit({ type: "session_end", reason, summary });
      await this.flushAll();

      if (this.sessionId && !this.failed) {
        try {
          await fetch("api/session/finish", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId: this.sessionId, reason, summary }),
          });
        } catch (error) {
          this.failed = true;
          console.warn(error);
        }
      }

      if (this.failed || !this.sessionId) {
        this.downloadFallback();
      }
    }

    downloadFallback() {
      if (this.fallback.length === 0) {
        return;
      }
      const body = this.fallback.map((event) => JSON.stringify(event)).join("\n") + "\n";
      const blob = new Blob([body], { type: "application/x-ndjson" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `training_${Date.now()}_fallback.jsonl`;
      a.click();
      URL.revokeObjectURL(a.href);
    }
  }

  class Trainer {
    constructor(settings) {
      this.settings = settings;
      this.seed = settings.seed;
      this.rng = new Rng(settings.seed ^ 0xa5a5a5a5);
      this.level = settings.levelData ? new ImportedLevel(settings.levelData) : new Level(settings.seed);
      this.population = settings.population;
      this.generation = 0;
      this.generationTick = 0;
      this.simTick = 0;
      this.agents = [];
      this.active = false;
      this.stopping = false;
      this.startWall = 0;
      this.endWall = 0;
      this.lastFrameLog = 0;
      this.logIntervalMs = 1000 / settings.logFps;
      this.bestEverFitness = 0;
      this.bestEverBrain = null;
      this.bestEverGeneration = 0;
      this.stagnantGenerations = 0;
      this.courseKey = this.level.mode === "imported" ? `level-${this.level.id}` : "endless";
      this.storedChampion = loadChampion(this.courseKey);
      this.logger = new TrainingLogger();
    }

    async start() {
      const meta = {
        durationLabel: this.settings.duration.label,
        durationMs: this.settings.duration.durationMs,
        seed: this.seed,
        population: this.population,
        settings: {
          simSpeed: this.settings.simSpeed,
          logFps: this.settings.logFps,
          floorY: FLOOR_Y,
          player: PLAYER,
          gravity: GRAVITY,
          modes: MODES,
          mapData: this.level.mode === "imported" ? {
            mode: "level-id",
            id: this.level.id,
            name: this.level.name,
            source: this.level.source,
            objects: this.level.gameplayObjectCount,
            length: round(this.level.length, 1),
          } : {
            mode: "endless",
            version: RATED_PATTERNS.version,
            sources: RATED_PATTERNS.sources.map((source) => ({ id: source.id, name: source.name })),
          },
        },
        network: NETWORK,
      };
      const logInfo = await this.logger.start(meta);
      this.logInfo = logInfo;

      const brains = this.initialBrains();
      this.beginGeneration(brains);
      this.active = true;
      this.startWall = performance.now();
      this.endWall = this.startWall + this.settings.duration.durationMs;
      this.lastFrameLog = this.startWall;
    }

    initialBrains() {
      const brains = [];
      if (this.storedChampion?.brain) {
        this.bestEverBrain = this.storedChampion.brain.clone();
        brains.push(this.storedChampion.brain.clone());
        const seededCount = Math.max(2, Math.floor(this.population * 0.7));
        while (brains.length < seededCount) {
          brains.push(this.storedChampion.brain.clone().mutate(this.rng, 0.09, 0.28));
        }
      }
      while (brains.length < this.population) brains.push(Brain.random(this.rng));
      return brains;
    }

    beginGeneration(brains) {
      this.generation += 1;
      this.generationTick = 0;
      this.agents = brains.map((brain, index) => new Agent(index + 1, brain, this.level));
      this.logger.emit({
        type: "generation_start",
        generation: this.generation,
        tick: this.simTick,
        population: this.population,
      });
    }

    step() {
      if (!this.active) {
        return;
      }
      this.simTick += 1;
      this.generationTick += 1;
      const maxX = this.agents.reduce((best, agent) => Math.max(best, agent.x), 0);
      this.level.ensureUntil(maxX + 1700);

      for (const agent of this.agents) {
        if (!agent.alive) {
          continue;
        }
        const reason = agent.step(this.level);
        const trajectoryFrame = Math.floor(this.generationTick * this.settings.logFps / 60);
        const previousTrajectoryFrame = Math.floor((this.generationTick - 1) * this.settings.logFps / 60);
        if (this.generationTick === 1 || trajectoryFrame > previousTrajectoryFrame || reason) {
          agent.trajectory.push([this.generationTick, ...encodeAgent(agent)]);
        }
        if (reason) {
          this.logger.emit({
            type: "death",
            tick: this.simTick,
            generation: this.generation,
            agent: agent.id,
            x: round(agent.x, 2),
            fitness: round(agent.fitness, 2),
            reason,
          });
        }
      }

      const alive = this.aliveCount();
      if (alive === 0) {
        this.evolve("all_dead");
      }
    }

    evolve(reason) {
      const ranked = [...this.agents].sort((a, b) => b.fitness - a.fitness);
      const best = ranked[0];
      const average = ranked.reduce((sum, agent) => sum + agent.fitness, 0) / ranked.length;

      if (best.fitness > this.bestEverFitness) {
        this.bestEverFitness = best.fitness;
        this.bestEverBrain = best.brain.clone();
        this.bestEverGeneration = this.generation;
        this.stagnantGenerations = 0;
        saveChampion(this.courseKey, best.fitness, best.brain);
        this.emitBestRun(best);
      } else {
        this.stagnantGenerations += 1;
      }

      this.logger.emit({
        type: "generation_end",
        generation: this.generation,
        tick: this.simTick,
        reason,
        bestFitness: round(best.fitness, 2),
        averageFitness: round(average, 2),
        bestAgent: best.id,
        bestBrain: best.brain.compact(),
      });

      const next = [];
      const preserved = Math.max(2, Math.floor(this.population * 0.06));
      for (const elite of ranked.slice(0, preserved)) next.push(elite.brain.clone());
      if (this.bestEverBrain && next.length < this.population) next.push(this.bestEverBrain.clone());

      const parentPool = ranked.slice(0, Math.max(6, Math.floor(this.population * 0.25)));
      const progress = this.level.progressAt(best.maxX);
      const stagnation = clamp(this.stagnantGenerations / 12, 0, 1);
      const mutationRate = lerp(0.075, 0.2, stagnation) * lerp(1, 0.78, progress);
      const mutationStrength = lerp(0.22, 0.58, stagnation) * lerp(1, 0.72, progress);
      const immigrantStart = this.population - Math.max(1, Math.floor(this.population * 0.05));

      while (next.length < immigrantStart) {
        const parentA = tournamentParent(parentPool, this.rng).brain;
        const parentB = tournamentParent(parentPool, this.rng).brain;
        const child = Brain.crossover(parentA, parentB, this.rng)
          .mutate(this.rng, mutationRate, mutationStrength);
        next.push(child);
      }
      while (next.length < this.population) next.push(Brain.random(this.rng));

      this.beginGeneration(next);
    }

    emitBestRun(agent) {
      for (const state of agent.trajectory) {
        const [tick, ...snapshot] = state;
        const x = snapshot[1];
        const y = snapshot[2];
        const cameraX = Math.max(0, x - 260);
        this.logger.emit({
          type: "best_run_frame",
          t: round(tick / 60, 3),
          tick,
          generation: this.generation,
          alive: y <= MAX_FALL_Y ? 1 : 0,
          bestFitness: round(agent.fitness, 2),
          generationBest: round(agent.fitness, 2),
          runFitness: round(agent.fitness, 2),
          speed: round(this.level.speedAt(x), 3),
          difficulty: round(this.level.progressAt(x), 4),
          cameraX: round(cameraX, 1),
          focus: snapshot,
          agents: [snapshot],
          obstacles: this.level.snapshot(cameraX - 120, cameraX + VIEW_W + 160),
        });
      }
    }

    focusAgent() {
      const alive = this.agents.filter((agent) => agent.alive);
      const pool = alive.length > 0 ? alive : this.agents;
      return pool.reduce((best, agent) => (agent.x > best.x ? agent : best), pool[0]);
    }

    aliveCount() {
      return this.agents.reduce((count, agent) => count + (agent.alive ? 1 : 0), 0);
    }

    emitFrame(now) {
      if (!this.active || now - this.lastFrameLog < this.logIntervalMs) {
        return;
      }
      this.lastFrameLog = now;
      const focus = this.focusAgent();
      if (!focus) {
        return;
      }
      const cameraX = Math.max(0, focus.x - 260);
      const agents = [...this.agents]
        .filter((agent) => agent.alive)
        .sort((a, b) => b.x - a.x)
        .slice(0, 16)
        .map(encodeAgent);

      this.logger.emit({
        type: "frame",
        t: round((now - this.startWall) / 1000, 3),
        tick: this.simTick,
        generation: this.generation,
        alive: this.aliveCount(),
        bestFitness: round(this.bestEverFitness, 2),
        generationBest: round(focus.fitness, 2),
        speed: round(this.level.speedAt(focus.x), 3),
        difficulty: round(this.level.progressAt(focus.x), 4),
        cameraX: round(cameraX, 1),
        focus: encodeAgent(focus),
        agents,
        obstacles: this.level.snapshot(cameraX - 120, cameraX + VIEW_W + 160),
      });
    }

    async stop(reason) {
      if (this.stopping) {
        return;
      }
      this.stopping = true;
      this.active = false;
      const currentBest = [...this.agents].sort((a, b) => b.fitness - a.fitness)[0];
      if (currentBest && currentBest.fitness > this.bestEverFitness) {
        this.bestEverFitness = currentBest.fitness;
        this.bestEverBrain = currentBest.brain.clone();
        this.bestEverGeneration = this.generation;
        saveChampion(this.courseKey, currentBest.fitness, currentBest.brain);
        this.emitBestRun(currentBest);
      }
      const summary = {
        generations: this.generation,
        bestFitness: round(this.bestEverFitness, 2),
        bestGeneration: this.bestEverGeneration,
        simTicks: this.simTick,
        level: this.level.mode === "imported" ? { id: this.level.id, name: this.level.name } : null,
      };
      await this.logger.finish(reason, summary);
      this.stopping = false;
    }
  }

  function encodeAgent(agent) {
    return [
      agent.id,
      round(agent.x, 1),
      round(agent.y, 1),
      round(agent.vy, 2),
      agent.action,
      agent.grounded ? 1 : 0,
      agent.mode,
      agent.gravity,
      agent.mini ? 1 : 0,
      round(agent.rotation || 0, 1),
      agent.dualBody ? round(agent.dualBody.y, 1) : "",
      agent.dualBody ? round(agent.dualBody.vy, 2) : "",
      agent.dualBody?.gravity || 0,
      agent.size,
    ];
  }

  function tournamentParent(pool, rng) {
    let best = pool[rng.int(0, pool.length - 1)];
    for (let index = 1; index < 4; index += 1) {
      const candidate = pool[rng.int(0, pool.length - 1)];
      if (candidate.fitness > best.fitness) best = candidate;
    }
    return best;
  }

  function loadChampion(courseKey) {
    try {
      const stored = JSON.parse(localStorage.getItem(`gdnn-champion-v${NETWORK.version}-${courseKey}`) || "null");
      const brain = Brain.fromCompact(stored?.brain);
      if (!brain) return null;
      return { brain, fitness: Number(stored.fitness) || 0 };
    } catch (error) {
      return null;
    }
  }

  function saveChampion(courseKey, fitness, brain) {
    try {
      const key = `gdnn-champion-v${NETWORK.version}-${courseKey}`;
      const current = JSON.parse(localStorage.getItem(key) || "null");
      if (Number(current?.fitness) >= fitness) return;
      localStorage.setItem(key, JSON.stringify({ version: NETWORK.version, fitness, brain: brain.compact() }));
    } catch (error) {
      // Training continues when persistent browser storage is unavailable.
    }
  }

  function startSettingsFromForm() {
    const duration = parseDuration(durationInput.value);
    const population = clamp(Number(populationInput.value), 8, 300);
    const simSpeed = clamp(Number(speedInput.value), 1, 60);
    const logFps = clamp(Number(logFpsInput.value), 5, 60);
    if (!Number.isFinite(population) || !Number.isFinite(simSpeed) || !Number.isFinite(logFps)) {
      throw new Error("Check the numeric settings.");
    }
    return {
      duration,
      population: Math.floor(population),
      simSpeed: Math.floor(simSpeed),
      logFps: Math.floor(logFps),
      courseMode: levelModeInput.checked ? "level" : "endless",
      seed: (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0,
    };
  }

  async function importLevelFromForm() {
    const levelId = Math.floor(Number(levelIdInput.value));
    if (!Number.isFinite(levelId) || levelId <= 0) {
      throw new Error("Enter a valid Geometry Dash level ID.");
    }
    const response = await fetch(`api/level?id=${encodeURIComponent(levelId)}`);
    let data;
    try {
      data = await response.json();
    } catch (error) {
      throw new Error("The level importer returned an invalid response.");
    }
    if (!response.ok || !data.ok || !data.level) {
      throw new Error(data.error || `Could not import level ${levelId}.`);
    }
    return window.GDNN_GD_IMPORT.buildLevel(data.level);
  }

  async function startTraining(event) {
    event.preventDefault();
    formError.textContent = "";
    finishPanel.hidden = true;

    let settings;
    try {
      settings = startSettingsFromForm();
    } catch (error) {
      formError.textContent = error.message;
      return;
    }

    const submitButton = launchForm.querySelector("button[type='submit']");
    submitButton.disabled = true;
    runState.textContent = settings.courseMode === "level" ? "Loading level" : "Starting";

    if (settings.courseMode === "level") {
      try {
        settings.levelData = await importLevelFromForm();
      } catch (error) {
        formError.textContent = error.message;
        submitButton.disabled = false;
        runState.textContent = "Idle";
        return;
      }
    }

    trainer = new Trainer(settings);
    try {
      await trainer.start();
    } catch (error) {
      formError.textContent = "Could not start training.";
      console.error(error);
      submitButton.disabled = false;
      runState.textContent = "Idle";
      return;
    }

    launchOverlay.style.display = "none";
    submitButton.disabled = false;
    stopButton.disabled = false;
    runState.textContent = "Training";
    logState.textContent = trainer.logger.logFile ? "Logging" : "Browser log";
    if (trainer.logger.logUrl) {
      openLogLink.href = trainer.logger.logUrl;
    }
  }

  async function stopTraining(reason = "stopped") {
    if (!trainer || trainer.stopping) {
      return;
    }
    stopButton.disabled = true;
    runState.textContent = reason === "duration" ? "Complete" : "Stopped";
    if (reason === "duration") {
      timerText.textContent = "0h 0m 00s";
    }
    await trainer.stop(reason);

    const best = trainer.level.mode === "imported"
      ? Math.min(trainer.bestEverFitness, trainer.level.length)
      : trainer.bestEverFitness;
    const levelLabel = trainer.level.mode === "imported" ? `${trainer.level.name}, ` : "";
    finishSummary.textContent = `${levelLabel}${formatInt(best)} px, ${trainer.generation} generations, ${formatInt(trainer.simTick)} sim ticks`;
    finishPanel.hidden = false;
    if (trainer.logger.logUrl) {
      openLogLink.href = trainer.logger.logUrl;
      logState.textContent = "Saved";
    } else {
      logState.textContent = "Downloaded";
    }
  }

  function resetUi() {
    finishPanel.hidden = true;
    launchOverlay.style.display = "grid";
    stopButton.disabled = true;
    runState.textContent = "Idle";
    logState.textContent = "No log";
    timerText.textContent = "0h 0m 00s";
    trainer = null;
  }

  function tick(now) {
    if (trainer && trainer.active) {
      const steps = trainer.settings.simSpeed;
      for (let i = 0; i < steps; i += 1) {
        trainer.step();
      }
      trainer.emitFrame(now);
      trainer.logger.flush();
      if (now >= trainer.endWall) {
        stopTraining("duration");
      }
    }

    draw(now);
    if (now - lastHudUpdate > 120) {
      updateHud(now);
      lastHudUpdate = now;
    }
    requestAnimationFrame(tick);
  }

  function updateHud(now) {
    if (!trainer) {
      generationText.textContent = "0";
      aliveText.textContent = "0";
      bestText.textContent = "0";
      difficultyText.textContent = "0%";
      return;
    }
    const focus = trainer.focusAgent();
    generationText.textContent = String(trainer.generation);
    aliveText.textContent = String(trainer.aliveCount());
    const best = Math.max(trainer.bestEverFitness, focus ? focus.fitness : 0);
    bestText.textContent = formatInt(trainer.level.mode === "imported" ? Math.min(best, trainer.level.length) : best);
    difficultyText.textContent = `${Math.round(trainer.level.progressAt(focus ? focus.x : trainer.bestEverFitness) * 100)}%`;
    if (trainer.active) {
      timerText.textContent = formatRemaining(trainer.endWall - now);
    }
  }

  function draw(now) {
    const focus = trainer && trainer.focusAgent();
    const demoX = ((now || 0) * 0.18) % 5200;
    const cameraX = focus ? Math.max(0, focus.x - 260) : Math.max(0, demoX - 260);
    const level = trainer ? trainer.level : demoLevel;
    level.ensureUntil(cameraX + VIEW_W + 700);

    drawBackground(cameraX);
    drawFloor(level, cameraX);
    drawObstacles(level, cameraX, now);

    if (trainer) {
      drawAgents(trainer.agents, cameraX, focus);
    } else {
      drawDemoPlayer(demoX, cameraX, now);
    }
  }

  function drawBackground(cameraX) {
    if (gdTextures?.drawBackground(ctx, cameraX, VIEW_W, VIEW_H)) {
      return;
    }
    const gradient = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    gradient.addColorStop(0, "#07101a");
    gradient.addColorStop(0.55, "#111721");
    gradient.addColorStop(1, "#080a0e");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    ctx.save();
    ctx.globalAlpha = 0.36;
    ctx.strokeStyle = "#233449";
    ctx.lineWidth = 1;
    const offset = -((cameraX * 0.22) % 80);
    for (let x = offset; x < VIEW_W + 90; x += 80) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x - 140, FLOOR_Y);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.26;
    ctx.strokeStyle = "#34505e";
    for (let y = 90; y < FLOOR_Y; y += 74) {
      ctx.beginPath();
      ctx.moveTo(0, y + Math.sin((cameraX + y) * 0.004) * 9);
      ctx.lineTo(VIEW_W, y + Math.sin((cameraX + y + VIEW_W) * 0.004) * 9);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.fillStyle = "rgba(95, 201, 243, 0.10)";
    for (let i = 0; i < 7; i += 1) {
      const w = 190 + i * 34;
      const x = ((i * 293 - cameraX * (0.08 + i * 0.012)) % (VIEW_W + w)) - w;
      const y = 88 + i * 47;
      ctx.fillRect(x, y, w, 3);
    }
    ctx.restore();
  }

  function drawFloor(level, cameraX) {
    const start = cameraX - 100;
    const end = cameraX + VIEW_W + 100;
    const visibleItems = level.visualItemsNear ? level.visualItemsNear(start, end) : level.itemsNear(start, end);
    const gaps = visibleItems.filter((item) => item.kind === "gap").sort((a, b) => a.x - b.x);
    let cursor = start;

    ctx.fillStyle = "#17212c";
    ctx.fillRect(0, FLOOR_Y, VIEW_W, VIEW_H - FLOOR_Y);

    for (const gap of gaps) {
      drawFloorSegment(cursor, gap.x, cameraX);
      drawGap(gap, cameraX);
      cursor = Math.max(cursor, gap.x + gap.w);
    }
    drawFloorSegment(cursor, end, cameraX);
  }

  function drawFloorSegment(startX, endX, cameraX) {
    if (endX <= startX) {
      return;
    }
    if (gdTextures?.drawGround(ctx, startX, endX, cameraX, FLOOR_Y, VIEW_H)) {
      return;
    }
    const x = startX - cameraX;
    const w = endX - startX;
    ctx.fillStyle = "#202b36";
    ctx.fillRect(x, FLOOR_Y, w, VIEW_H - FLOOR_Y);
    ctx.fillStyle = "#35e39b";
    ctx.fillRect(x, FLOOR_Y, w, 4);
    ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
    for (let gx = Math.floor(startX / 42) * 42; gx < endX; gx += 42) {
      ctx.fillRect(gx - cameraX, FLOOR_Y + 18, 2, VIEW_H - FLOOR_Y - 18);
    }
  }

  function drawGap(gap, cameraX) {
    const x = gap.x - cameraX;
    ctx.fillStyle = "#080a0e";
    ctx.fillRect(x, FLOOR_Y - 4, gap.w, VIEW_H - FLOOR_Y + 8);
    ctx.fillStyle = gap.challenge > 1 ? "#ff5c7a" : "#f6c85f";
    ctx.fillRect(x, FLOOR_Y - 4, gap.w, 4);
  }

  function drawObstacles(level, cameraX, now) {
    const items = level.visualItemsNear
      ? level.visualItemsNear(cameraX - 80, cameraX + VIEW_W + 160)
      : level.itemsNear(cameraX - 80, cameraX + VIEW_W + 160);
    for (const item of items) {
      if (item.kind === "gap") {
        continue;
      }
      if (gdTextures?.drawObject(ctx, item, cameraX, now)) {
        continue;
      }
      if (item.kind === "spike") {
        drawSpike(item, cameraX);
      } else if (item.kind === "block") {
        drawBlock(item, cameraX);
      } else if (item.kind === "slope") {
        drawSlope(item, cameraX);
      } else if (item.kind === "saw") {
        drawSaw(item, cameraX);
      } else if (item.kind === "hazard") {
        drawDamageBlock(item, cameraX);
      } else if (item.kind === "modifier") {
        drawModifier(item, cameraX);
      } else if (item.kind === "pad") {
        drawPad(item, cameraX);
      } else if (item.kind === "orb") {
        drawOrb(item, cameraX);
      } else if (item.kind === "speed" || item.kind === "portal") {
        drawPortal(item, cameraX);
      }
    }
  }

  function challengeColor(item) {
    if (item.challenge >= 3) {
      return "#ff5c7a";
    }
    if (item.challenge === 2) {
      return "#f6c85f";
    }
    if (item.challenge === 1) {
      return "#5fc9f3";
    }
    return "#e9eef4";
  }

  function drawSpike(item, cameraX) {
    const x = item.x - cameraX;
    const y = item.y ?? FLOOR_Y - item.h;
    ctx.save();
    ctx.translate(x + item.w / 2, y + item.h / 2);
    ctx.rotate((item.rotation || 0) * Math.PI / 180);
    ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1);
    ctx.fillStyle = challengeColor(item);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.34)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-item.w / 2, item.h / 2);
    ctx.lineTo(0, -item.h / 2);
    ctx.lineTo(item.w / 2, item.h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawBlock(item, cameraX) {
    const x = item.x - cameraX;
    const y = item.y ?? FLOOR_Y - item.h;
    ctx.save();
    ctx.translate(x + item.w / 2, y + item.h / 2);
    ctx.rotate((item.rotation || 0) * Math.PI / 180);
    ctx.fillStyle = challengeColor(item);
    ctx.fillRect(-item.w / 2, -item.h / 2, item.w, item.h);
    ctx.fillStyle = "rgba(5, 8, 12, 0.42)";
    ctx.fillRect(-item.w / 2 + 4, -item.h / 2 + 4, Math.max(0, item.w - 8), Math.max(0, item.h - 8));
    ctx.strokeStyle = "rgba(255,255,255,0.24)";
    ctx.lineWidth = 1.5;
    for (let stripe = -item.w / 2 + 10; stripe < item.w / 2; stripe += 16) {
      ctx.beginPath();
      ctx.moveTo(stripe, -item.h / 2 + 5);
      ctx.lineTo(stripe - 8, item.h / 2 - 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawDamageBlock(item, cameraX) {
    const x = item.x - cameraX;
    const y = item.y ?? FLOOR_Y - item.h;
    ctx.save();
    ctx.translate(x + item.w / 2, y + item.h / 2);
    ctx.rotate((item.rotation || 0) * Math.PI / 180);
    ctx.fillStyle = "#ff5c7a";
    ctx.fillRect(-item.w / 2, -item.h / 2, item.w, item.h);
    ctx.strokeStyle = "#fff1f4";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-item.w * 0.28, -item.h * 0.28);
    ctx.lineTo(item.w * 0.28, item.h * 0.28);
    ctx.moveTo(item.w * 0.28, -item.h * 0.28);
    ctx.lineTo(-item.w * 0.28, item.h * 0.28);
    ctx.stroke();
    ctx.restore();
  }

  function drawModifier(item, cameraX) {
    const x = item.x - cameraX;
    const y = item.y ?? FLOOR_Y - item.h;
    const letter = {
      "wave-safe": "D",
      "jump-lock": "J",
      "dash-stop": "S",
      "head-safe": "H",
      "gravity-flip": "F",
      force: "^",
      "force-circle": "O",
    }[item.subtype] || "?";
    ctx.save();
    ctx.translate(x + item.w / 2, y + item.h / 2);
    ctx.rotate((item.rotation || 0) * Math.PI / 180);
    ctx.fillStyle = "rgba(95, 201, 243, 0.14)";
    ctx.strokeStyle = "rgba(223, 247, 255, 0.78)";
    ctx.lineWidth = 1.5;
    ctx.fillRect(-item.w / 2, -item.h / 2, item.w, item.h);
    ctx.strokeRect(-item.w / 2, -item.h / 2, item.w, item.h);
    ctx.fillStyle = "#dff7ff";
    ctx.font = `700 ${Math.max(12, Math.min(item.w, item.h) * 0.55)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letter, 0, 1);
    ctx.restore();
  }

  function drawSlope(item, cameraX) {
    const x = item.x - cameraX;
    ctx.save();
    ctx.translate(x + item.w / 2, item.y + item.h / 2);
    ctx.rotate((item.rotation || 0) * Math.PI / 180);
    ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1);
    ctx.fillStyle = "#5fc9f3";
    ctx.strokeStyle = "#dff7ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-item.w / 2, item.h / 2);
    ctx.lineTo(item.w / 2, item.h / 2);
    ctx.lineTo(item.w / 2, -item.h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(5,8,12,0.48)";
    ctx.beginPath();
    ctx.moveTo(-item.w * 0.32, item.h * 0.34);
    ctx.lineTo(item.w * 0.32, item.h * 0.34);
    ctx.lineTo(item.w * 0.32, -item.h * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawSaw(item, cameraX) {
    const cx = item.x - cameraX + item.w / 2;
    const cy = item.y + item.h / 2;
    const outer = Math.min(item.w, item.h) / 2;
    const inner = outer * 0.72;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(((performance.now() * 0.16) + item.x) * Math.PI / 180);
    ctx.fillStyle = "#ff5c7a";
    ctx.strokeStyle = "#ffd9e0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let tooth = 0; tooth < 24; tooth += 1) {
      const angle = tooth * Math.PI / 12;
      const radius = tooth % 2 === 0 ? outer : inner;
      const px = Math.cos(angle) * radius;
      const py = Math.sin(angle) * radius;
      if (tooth === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#111923";
    ctx.beginPath();
    ctx.arc(0, 0, outer * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawPad(item, cameraX) {
    const x = item.x - cameraX;
    const color = gameplayColor(item.subtype);
    ctx.save();
    ctx.translate(x + item.w / 2, item.y + item.h / 2);
    ctx.rotate((item.rotation || 0) * Math.PI / 180);
    ctx.fillStyle = color;
    ctx.strokeStyle = "rgba(255,255,255,0.78)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-item.w / 2, item.h / 2);
    ctx.lineTo(-item.w / 2 + 5, -item.h / 2);
    ctx.lineTo(item.w / 2 - 5, -item.h / 2);
    ctx.lineTo(item.w / 2, item.h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(8,12,18,0.5)";
    ctx.fillRect(-item.w * 0.22, -2, item.w * 0.44, 4);
    ctx.restore();
  }

  function drawOrb(item, cameraX) {
    const x = item.x - cameraX + item.w / 2;
    const y = item.y + item.h / 2;
    const color = gameplayColor(item.subtype);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 9;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, item.w * 0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, item.w * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawPortal(item, cameraX) {
    const cx = item.x - cameraX + item.w / 2;
    const cy = item.y + item.h / 2;
    const color = portalColor(item);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((item.rotation || 0) * Math.PI / 180);
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(10, item.w * 0.46), item.h * 0.46, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(5, item.w * 0.25), item.h * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (const direction of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(direction * item.w * 0.34, -item.h * 0.28);
      ctx.lineTo(direction * item.w * 0.62, -item.h * 0.13);
      ctx.lineTo(direction * item.w * 0.4, 0);
      ctx.stroke();
    }
    drawPortalGlyph(item, color);
    ctx.restore();
  }

  function gameplayColor(subtype) {
    return {
      yellow: "#f6c85f",
      pink: "#ff6fcf",
      red: "#ff5c7a",
      blue: "#5fc9f3",
      green: "#35e39b",
      black: "#8793a1",
      dash: "#35e39b",
      "gravity-dash": "#ff6fcf",
      spider: "#b68cff",
      teleport: "#76e6ff",
    }[subtype] || "#f6c85f";
  }

  function portalColor(item) {
    if (item.subtype === "mode") {
      return { cube: "#7bed9f", ship: "#ff8f5f", ball: "#ff6fcf", ufo: "#f6c85f", wave: "#5fc9f3", robot: "#ff647d", spider: "#b68cff", swing: "#76e6ff" }[item.value] || "#e9eef4";
    }
    if (item.subtype === "speed") return item.value > 9 ? "#ff5c7a" : item.value < 5 ? "#f6c85f" : "#5fc9f3";
    if (item.subtype === "gravity") return item.value === "normal" ? "#5fc9f3" : "#f6c85f";
    if (item.subtype === "size") return item.value === "mini" ? "#ff6fcf" : "#35e39b";
    if (item.subtype === "dual") return item.value === "on" ? "#f6c85f" : "#5fc9f3";
    if (item.subtype?.startsWith("teleport")) return item.subtype.endsWith("blue") ? "#5fc9f3" : "#ff9e52";
    return "#b68cff";
  }

  function drawPortalGlyph(item, color) {
    ctx.fillStyle = color;
    if (item.subtype === "mode") {
      drawModeShape(item.value, 0, 0, 16, false);
    } else if (item.subtype === "gravity") {
      ctx.beginPath();
      ctx.moveTo(0, item.value === "normal" ? 9 : -9);
      ctx.lineTo(-6, item.value === "normal" ? 1 : -1);
      ctx.lineTo(6, item.value === "normal" ? 1 : -1);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillRect(-5, -5, 10, 10);
    }
  }

  function drawAgents(agents, cameraX, focus) {
    const alive = agents.filter((agent) => agent.alive);
    const sorted = alive.sort((a, b) => a.x - b.x);
    for (const agent of sorted) {
      const isFocus = focus && agent.id === focus.id;
      drawAgent(agent.x - cameraX, agent.y, agent, isFocus);
      if (agent.dualBody) {
        drawAgent(agent.x - cameraX, agent.dualBody.y, {
          ...agent,
          y: agent.dualBody.y,
          vy: agent.dualBody.vy,
          gravity: agent.dualBody.gravity,
          grounded: agent.dualBody.grounded,
        }, isFocus, true);
      }
    }
  }

  function drawAgent(screenX, screenY, agent, isFocus, secondary = false) {
    if (screenX < -60 || screenX > VIEW_W + 60) {
      return;
    }
    const size = agent.size || PLAYER;
    ctx.save();
    ctx.translate(screenX + size / 2, screenY + size / 2);
    ctx.rotate((agent.rotation || 0) * Math.PI / 180);
    ctx.globalAlpha = isFocus ? (secondary ? 0.78 : 1) : 0.35;
    ctx.fillStyle = isFocus ? "#37e6a0" : "#5fc9f3";
    ctx.strokeStyle = isFocus ? "#f3f7fb" : "rgba(255,255,255,0.45)";
    ctx.lineWidth = isFocus ? 2.5 : 1.5;
    const primary = isFocus ? "#37e6a0" : "#5fc9f3";
    if (!gdTextures?.drawPlayer(ctx, agent.mode || "cube", size, primary, "#f3f7fb")) {
      drawModeShape(agent.mode || "cube", 0, 0, size, Boolean(agent.action || agent.hold));
    }
    ctx.restore();
  }

  function drawModeShape(mode, x, y, size, active) {
    const half = size / 2;
    if (mode === "ship") {
      ctx.beginPath();
      ctx.moveTo(x + half, y);
      ctx.lineTo(x - half, y + half * 0.68);
      ctx.lineTo(x - half * 0.7, y - half * 0.68);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#101923";
      ctx.beginPath();
      ctx.arc(x, y - 1, half * 0.28, 0, Math.PI * 2);
      ctx.fill();
      if (active) {
        ctx.fillStyle = "#f6c85f";
        ctx.beginPath();
        ctx.moveTo(x - half * 0.72, y);
        ctx.lineTo(x - half * 1.25, y - half * 0.25);
        ctx.lineTo(x - half * 1.1, y + half * 0.25);
        ctx.closePath();
        ctx.fill();
      }
      return;
    }
    if (mode === "ball" || mode === "swing") {
      ctx.beginPath();
      ctx.arc(x, y, half * 0.88, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#101923";
      ctx.beginPath();
      ctx.arc(x, y, half * 0.38, 0, Math.PI * 2);
      ctx.fill();
      if (mode === "swing") {
        ctx.strokeStyle = "#f3f7fb";
        ctx.beginPath();
        ctx.moveTo(x - half, y - half);
        ctx.lineTo(x + half, y + half);
        ctx.moveTo(x + half, y - half);
        ctx.lineTo(x - half, y + half);
        ctx.stroke();
      }
      return;
    }
    if (mode === "ufo") {
      ctx.beginPath();
      ctx.ellipse(x, y + half * 0.18, half, half * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y - half * 0.16, half * 0.48, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      return;
    }
    if (mode === "wave") {
      ctx.beginPath();
      ctx.moveTo(x + half, y);
      ctx.lineTo(x - half, y - half * 0.58);
      ctx.lineTo(x - half * 0.42, y);
      ctx.lineTo(x - half, y + half * 0.58);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return;
    }
    if (mode === "robot") {
      ctx.fillRect(x - half * 0.75, y - half, half * 1.5, half * 1.45);
      ctx.strokeRect(x - half * 0.75, y - half, half * 1.5, half * 1.45);
      ctx.fillRect(x - half, y + half * 0.45, half * 0.7, half * 0.38);
      ctx.fillRect(x + half * 0.3, y + half * 0.45, half * 0.7, half * 0.38);
      return;
    }
    if (mode === "spider") {
      ctx.beginPath();
      ctx.moveTo(x, y - half);
      ctx.lineTo(x + half * 0.78, y - half * 0.3);
      ctx.lineTo(x + half * 0.64, y + half * 0.62);
      ctx.lineTo(x, y + half);
      ctx.lineTo(x - half * 0.64, y + half * 0.62);
      ctx.lineTo(x - half * 0.78, y - half * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return;
    }
    ctx.fillRect(x - half, y - half, size, size);
    ctx.strokeRect(x - half, y - half, size, size);
    ctx.fillStyle = "#101923";
    ctx.fillRect(x - half * 0.48, y - half * 0.38, half * 0.25, half * 0.25);
    ctx.fillRect(x + half * 0.23, y - half * 0.38, half * 0.25, half * 0.25);
    ctx.fillRect(x - half * 0.42, y + half * 0.25, half * 0.84, half * 0.18);
  }

  function drawDemoPlayer(worldX, cameraX, now) {
    const fake = {
      x: worldX,
      y: FLOOR_Y - PLAYER - Math.max(0, Math.sin((now || 0) * 0.006) * 76),
      grounded: Math.sin((now || 0) * 0.006) < 0.02,
      action: 1,
      mode: "cube",
      size: PLAYER,
      rotation: (worldX / 31) * 90,
    };
    drawAgent(fake.x - cameraX, fake.y, fake, true);
  }

  function syncCourseMode() {
    levelIdField.hidden = !levelModeInput.checked;
    levelIdInput.disabled = !levelModeInput.checked;
  }

  function syncSpeedValue() {
    speedValue.value = speedInput.value;
  }

  launchForm.addEventListener("submit", startTraining);
  stopButton.addEventListener("click", () => stopTraining("stopped"));
  restartButton.addEventListener("click", resetUi);
  for (const input of launchForm.querySelectorAll("input[name='courseMode']")) {
    input.addEventListener("change", syncCourseMode);
  }
  speedInput.addEventListener("input", syncSpeedValue);

  demoLevel = new Level(24681357);
  syncCourseMode();
  syncSpeedValue();
  requestAnimationFrame(tick);
})();
