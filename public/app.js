(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const launchOverlay = document.getElementById("launchOverlay");
  const launchForm = document.getElementById("launchForm");
  const durationInput = document.getElementById("durationInput");
  const populationInput = document.getElementById("populationInput");
  const speedInput = document.getElementById("speedInput");
  const logFpsInput = document.getElementById("logFpsInput");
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
  const PLAYER = 34;
  const GRAVITY = 0.82;
  const JUMP_VY = -14.25;
  const MAX_FALL_Y = VIEW_H + 140;
  const NETWORK = { inputs: 14, hidden: 12, outputs: 2 };
  const KIND_CODE = { spike: 1, block: 2, gap: 3 };
  const CODE_KIND = { 1: "spike", 2: "block", 3: "gap" };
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
      return this.itemsNear(startX, endX).map((item) => [
        KIND_CODE[item.kind],
        round(item.x, 1),
        round(item.w, 1),
        round(item.h, 1),
        item.challenge,
      ]);
    }
  }

  class Agent {
    constructor(id, brain) {
      this.id = id;
      this.brain = brain;
      this.reset();
    }

    reset() {
      this.x = 0;
      this.y = FLOOR_Y - PLAYER;
      this.vy = 0;
      this.alive = true;
      this.grounded = true;
      this.action = 0;
      this.hold = 0;
      this.jumps = 0;
      this.fitness = 0;
      this.deathReason = "";
      this.trajectory = [];
    }

    step(level) {
      if (!this.alive) {
        return null;
      }

      const outputs = this.brain.forward(makeInputs(this, level));
      this.action = outputs[0] > 0.55 ? 1 : 0;
      this.hold = outputs[1] > 0.52 ? 1 : 0;

      if (this.action && this.grounded) {
        this.vy = JUMP_VY;
        this.grounded = false;
        this.jumps += 1;
      }

      if (this.hold && this.vy < -2) {
        this.vy -= 0.05;
      }

      const speed = speedFor(this.x);
      this.x += speed;
      this.vy += GRAVITY;
      this.y += this.vy;

      const footX = this.x + PLAYER * 0.5;
      const onGap = level.isGapAt(footX);
      if (!onGap && this.y + PLAYER >= FLOOR_Y) {
        this.y = FLOOR_Y - PLAYER;
        this.vy = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }

      if (this.y > MAX_FALL_Y) {
        return this.kill("pit");
      }

      const items = level.itemsNear(this.x - 10, this.x + PLAYER + 18);
      for (const item of items) {
        if (item.kind === "spike" && spikeHit(this, item)) {
          return this.kill("spike");
        }
        if (item.kind === "block" && rectsOverlap(this.x, this.y, PLAYER, PLAYER, item.x, FLOOR_Y - item.h, item.w, item.h)) {
          return this.kill("block");
        }
      }

      this.fitness = this.x + this.jumps * 0.06;
      return null;
    }

    kill(reason) {
      this.alive = false;
      this.deathReason = reason;
      this.fitness = this.x + this.jumps * 0.06;
      return reason;
    }
  }

  function makeInputs(agent, level) {
    const hazards = level.nextHazards(agent.x, 2);
    const inputs = [
      clamp((FLOOR_Y - PLAYER - agent.y) / 220, -1, 1),
      clamp(agent.vy / 20, -1, 1),
      agent.grounded ? 1 : -1,
      clamp(speedFor(agent.x) / 12, 0, 1),
      difficultyAt(agent.x),
    ];

    for (const hazard of hazards) {
      inputs.push(clamp((hazard.x - agent.x) / 620, -1, 1));
      inputs.push(clamp(hazard.w / 220, 0, 1));
      inputs.push(clamp(hazard.h / 100, 0, 1));
      inputs.push((KIND_CODE[hazard.kind] || 1) / 3);
    }

    inputs.push(level.isGapAt(agent.x + PLAYER * 0.5) ? 1 : -1);
    return inputs;
  }

  function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function spikeHit(agent, spike) {
    if (!rectsOverlap(agent.x, agent.y, PLAYER, PLAYER, spike.x, FLOOR_Y - spike.h, spike.w, spike.h)) {
      return false;
    }
    const bottom = agent.y + PLAYER;
    const samples = [agent.x + 5, agent.x + PLAYER * 0.5, agent.x + PLAYER - 5];
    for (const sample of samples) {
      if (sample < spike.x || sample > spike.x + spike.w) {
        continue;
      }
      const rel = (sample - spike.x) / spike.w;
      const triangleTop = FLOOR_Y - spike.h * (1 - Math.abs(rel * 2 - 1));
      if (bottom > triangleTop + 2 && agent.y < FLOOR_Y - 2) {
        return true;
      }
    }
    return false;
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
          logVersion: 1,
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
      this.level = new Level(settings.seed);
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
          jumpVy: JUMP_VY,
          mapData: {
            version: RATED_PATTERNS.version,
            sources: RATED_PATTERNS.sources.map((source) => ({ id: source.id, name: source.name })),
          },
        },
        network: NETWORK,
      };
      const logInfo = await this.logger.start(meta);
      this.logInfo = logInfo;

      const brains = Array.from({ length: this.population }, () => Brain.random(this.rng));
      this.beginGeneration(brains);
      this.active = true;
      this.startWall = performance.now();
      this.endWall = this.startWall + this.settings.duration.durationMs;
      this.lastFrameLog = this.startWall;
    }

    beginGeneration(brains) {
      this.generation += 1;
      this.generationTick = 0;
      this.agents = brains.map((brain, index) => new Agent(index + 1, brain));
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
          agent.trajectory.push([
            this.generationTick,
            round(agent.x, 1),
            round(agent.y, 1),
            round(agent.vy, 2),
            agent.action,
            agent.grounded ? 1 : 0,
          ]);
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
        this.emitBestRun(best);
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
      next.push(best.brain.clone());
      if (this.bestEverBrain) {
        next.push(this.bestEverBrain.clone());
      }

      const eliteCount = Math.max(4, Math.floor(this.population * 0.16));
      const elites = ranked.slice(0, eliteCount);
      const progress = difficultyAt(this.bestEverFitness);
      const mutationRate = lerp(0.14, 0.23, progress);
      const mutationStrength = lerp(0.42, 0.24, progress);

      while (next.length < this.population) {
        const parentA = selectParent(elites, this.rng).brain;
        const parentB = selectParent(elites, this.rng).brain;
        const child = Brain.crossover(parentA, parentB, this.rng).mutate(this.rng, mutationRate, mutationStrength);
        next.push(child);
      }

      this.beginGeneration(next);
    }

    emitBestRun(agent) {
      for (const state of agent.trajectory) {
        const [tick, x, y, vy, action, grounded] = state;
        const cameraX = Math.max(0, x - 260);
        const snapshot = [agent.id, x, y, vy, action, grounded];
        this.logger.emit({
          type: "best_run_frame",
          t: round(tick / 60, 3),
          tick,
          generation: this.generation,
          alive: grounded || y <= MAX_FALL_Y ? 1 : 0,
          bestFitness: round(agent.fitness, 2),
          generationBest: round(agent.fitness, 2),
          runFitness: round(agent.fitness, 2),
          speed: round(speedFor(x), 3),
          difficulty: round(difficultyAt(x), 4),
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
        .map((agent) => [
          agent.id,
          round(agent.x, 1),
          round(agent.y, 1),
          round(agent.vy, 2),
          agent.action,
          agent.grounded ? 1 : 0,
        ]);

      this.logger.emit({
        type: "frame",
        t: round((now - this.startWall) / 1000, 3),
        tick: this.simTick,
        generation: this.generation,
        alive: this.aliveCount(),
        bestFitness: round(this.bestEverFitness, 2),
        generationBest: round(focus.fitness, 2),
        speed: round(speedFor(focus.x), 3),
        difficulty: round(difficultyAt(focus.x), 4),
        cameraX: round(cameraX, 1),
        focus: [
          focus.id,
          round(focus.x, 1),
          round(focus.y, 1),
          round(focus.vy, 2),
          focus.action,
          focus.grounded ? 1 : 0,
        ],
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
        this.emitBestRun(currentBest);
      }
      const summary = {
        generations: this.generation,
        bestFitness: round(this.bestEverFitness, 2),
        bestGeneration: this.bestEverGeneration,
        simTicks: this.simTick,
      };
      await this.logger.finish(reason, summary);
      this.stopping = false;
    }
  }

  function selectParent(elites, rng) {
    const index = Math.floor(Math.pow(rng.next(), 1.8) * elites.length);
    return elites[clamp(index, 0, elites.length - 1)];
  }

  function startSettingsFromForm() {
    const duration = parseDuration(durationInput.value);
    const population = clamp(Number(populationInput.value), 8, 300);
    const simSpeed = clamp(Number(speedInput.value), 1, 40);
    const logFps = clamp(Number(logFpsInput.value), 5, 60);
    if (!Number.isFinite(population) || !Number.isFinite(simSpeed) || !Number.isFinite(logFps)) {
      throw new Error("Check the numeric settings.");
    }
    return {
      duration,
      population: Math.floor(population),
      simSpeed: Math.floor(simSpeed),
      logFps: Math.floor(logFps),
      seed: (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0,
    };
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

    launchForm.querySelector("button[type='submit']").disabled = true;
    runState.textContent = "Starting";

    trainer = new Trainer(settings);
    try {
      await trainer.start();
    } catch (error) {
      formError.textContent = "Could not start training.";
      console.error(error);
      launchForm.querySelector("button[type='submit']").disabled = false;
      runState.textContent = "Idle";
      return;
    }

    launchOverlay.style.display = "none";
    launchForm.querySelector("button[type='submit']").disabled = false;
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

    const best = trainer.bestEverFitness;
    finishSummary.textContent = `${formatInt(best)} px, ${trainer.generation} generations, ${formatInt(trainer.simTick)} sim ticks`;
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
    bestText.textContent = formatInt(Math.max(trainer.bestEverFitness, focus ? focus.fitness : 0));
    difficultyText.textContent = `${Math.round(difficultyAt(focus ? focus.x : trainer.bestEverFitness) * 100)}%`;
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
    drawObstacles(level, cameraX);

    if (trainer) {
      drawAgents(trainer.agents, cameraX, focus);
    } else {
      drawDemoPlayer(demoX, cameraX, now);
    }
  }

  function drawBackground(cameraX) {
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
    const gaps = level.itemsNear(start, end).filter((item) => item.kind === "gap").sort((a, b) => a.x - b.x);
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

  function drawObstacles(level, cameraX) {
    const items = level.itemsNear(cameraX - 80, cameraX + VIEW_W + 160);
    for (const item of items) {
      if (item.kind === "gap") {
        continue;
      }
      if (item.kind === "spike") {
        drawSpike(item, cameraX);
      } else if (item.kind === "block") {
        drawBlock(item, cameraX);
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
    const y = FLOOR_Y;
    ctx.save();
    ctx.fillStyle = challengeColor(item);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.34)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + item.w * 0.5, y - item.h);
    ctx.lineTo(x + item.w, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawBlock(item, cameraX) {
    const x = item.x - cameraX;
    const y = FLOOR_Y - item.h;
    ctx.fillStyle = challengeColor(item);
    ctx.fillRect(x, y, item.w, item.h);
    ctx.fillStyle = "rgba(5, 8, 12, 0.25)";
    ctx.fillRect(x + 5, y + 5, Math.max(0, item.w - 10), Math.max(0, item.h - 10));
  }

  function drawAgents(agents, cameraX, focus) {
    const alive = agents.filter((agent) => agent.alive);
    const sorted = alive.sort((a, b) => a.x - b.x);
    for (const agent of sorted) {
      const isFocus = focus && agent.id === focus.id;
      drawAgent(agent.x - cameraX, agent.y, agent, isFocus);
    }
  }

  function drawAgent(screenX, screenY, agent, isFocus) {
    if (screenX < -60 || screenX > VIEW_W + 60) {
      return;
    }
    ctx.save();
    ctx.translate(screenX + PLAYER / 2, screenY + PLAYER / 2);
    const rotation = agent.grounded ? 0 : (agent.x / 31) % (Math.PI * 2);
    ctx.rotate(rotation);
    ctx.globalAlpha = isFocus ? 1 : 0.35;
    ctx.fillStyle = isFocus ? "#37e6a0" : "#5fc9f3";
    ctx.fillRect(-PLAYER / 2, -PLAYER / 2, PLAYER, PLAYER);
    ctx.strokeStyle = isFocus ? "#f3f7fb" : "rgba(255, 255, 255, 0.45)";
    ctx.lineWidth = isFocus ? 3 : 1.5;
    ctx.strokeRect(-PLAYER / 2, -PLAYER / 2, PLAYER, PLAYER);
    if (agent.action) {
      ctx.fillStyle = "#f6c85f";
      ctx.fillRect(-5, -5, 10, 10);
    }
    ctx.restore();
  }

  function drawDemoPlayer(worldX, cameraX, now) {
    const fake = {
      x: worldX,
      y: FLOOR_Y - PLAYER - Math.max(0, Math.sin((now || 0) * 0.006) * 76),
      grounded: Math.sin((now || 0) * 0.006) < 0.02,
      action: 1,
    };
    drawAgent(fake.x - cameraX, fake.y, fake, true);
  }

  launchForm.addEventListener("submit", startTraining);
  stopButton.addEventListener("click", () => stopTraining("stopped"));
  restartButton.addEventListener("click", resetUi);

  demoLevel = new Level(24681357);
  requestAnimationFrame(tick);
})();
