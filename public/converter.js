(() => {
  "use strict";

  const canvas = document.getElementById("replayCanvas");
  const ctx = canvas.getContext("2d");
  const fileInput = document.getElementById("fileInput");
  const serverLogs = document.getElementById("serverLogs");
  const fpsInput = document.getElementById("fpsInput");
  const recordButton = document.getElementById("recordButton");
  const downloadLink = document.getElementById("downloadLink");
  const converterMessage = document.getElementById("converterMessage");
  const loadState = document.getElementById("loadState");
  const frameState = document.getElementById("frameState");
  const recordState = document.getElementById("recordState");

  const VIEW_W = 1280;
  const VIEW_H = 720;
  const FLOOR_Y = 590;
  const PLAYER = 34;
  const CODE_KIND = { 1: "spike", 2: "block", 3: "gap", 4: "pad", 5: "orb", 6: "speed" };

  let replay = null;
  let recording = false;
  let lastObjectUrl = "";

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lerp(start, end, amount) {
    return start + (end - start) * amount;
  }

  function round(value, places = 2) {
    const scale = 10 ** places;
    return Math.round(value * scale) / scale;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${round(bytes / 1024, 1)} KB`;
    }
    return `${round(bytes / (1024 * 1024), 1)} MB`;
  }

  function parseJsonl(text) {
    const events = [];
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      try {
        events.push(JSON.parse(trimmed));
      } catch (error) {
        console.warn("Skipped invalid JSONL line", error);
      }
    }

    const meta = events.find((event) => event.type === "session_start") || {};
    const allFrames = events
      .filter((event) => (event.type === "frame" || event.type === "best_run_frame") && event.focus && event.obstacles)
      .map(normalizeFrame)
      .filter(Boolean);

    if (allFrames.length === 0) {
      throw new Error("No frame events were found in that log.");
    }

    const bestRun = selectBestRun(events, allFrames);
    return { meta, frames: bestRun.frames, bestRun };
  }

  function selectBestRun(events, allFrames) {
    const championFrames = allFrames.filter((frame) => frame.frameType === "best_run_frame");
    if (championFrames.length > 0) {
      const bestGeneration = championFrames.reduce(
        (best, frame) => (frame.runFitness > best.fitness
          ? { generation: frame.generation, fitness: frame.runFitness, agent: frame.focus.id }
          : best),
        { generation: 0, fitness: -1, agent: 0 },
      );
      return {
        ...bestGeneration,
        frames: championFrames.filter((frame) => frame.generation === bestGeneration.generation),
      };
    }

    const candidates = events
      .filter((event) => event.type === "generation_end" || event.type === "death")
      .map((event) => ({
        generation: Number(event.generation) || 0,
        agent: Number(event.bestAgent ?? event.agent) || 0,
        fitness: Number(event.bestFitness ?? event.fitness) || 0,
      }))
      .filter((run) => run.generation > 0 && run.agent > 0)
      .sort((a, b) => b.fitness - a.fitness);

    for (const candidate of candidates) {
      const frames = allFrames
        .filter((frame) => frame.generation === candidate.generation)
        .map((frame) => focusFrameOnAgent(frame, candidate.agent))
        .filter(Boolean);
      if (frames.length > 0) {
        return { ...candidate, frames };
      }
    }

    const fallbackGeneration = allFrames.reduce(
      (best, frame) => (frame.generationBest > best.fitness
        ? { generation: frame.generation, fitness: frame.generationBest }
        : best),
      { generation: allFrames[0].generation, fitness: 0 },
    );
    const frames = allFrames.filter((frame) => frame.generation === fallbackGeneration.generation);
    return {
      generation: fallbackGeneration.generation,
      agent: frames[0].focus.id,
      fitness: fallbackGeneration.fitness,
      frames,
    };
  }

  function focusFrameOnAgent(frame, agentId) {
    const winner = frame.agents.find((agent) => agent.id === agentId)
      || (frame.focus.id === agentId ? frame.focus : null);
    if (!winner) {
      return null;
    }
    const cameraX = Math.max(0, winner.x - 260);
    return { ...frame, cameraX, focus: winner, agents: [winner] };
  }

  function normalizeFrame(frame) {
    const focus = decodeAgent(frame.focus);
    if (!focus) {
      return null;
    }
    const cameraX = Number.isFinite(frame.cameraX) ? frame.cameraX : Math.max(0, focus.x - 260);
    return {
      frameType: frame.type,
      t: Number(frame.t) || 0,
      generation: frame.generation || 0,
      alive: frame.alive || 0,
      bestFitness: frame.bestFitness || 0,
      generationBest: frame.generationBest || 0,
      runFitness: frame.runFitness || 0,
      difficulty: frame.difficulty || 0,
      cameraX,
      focus,
      agents: Array.isArray(frame.agents) ? frame.agents.map(decodeAgent).filter(Boolean) : [focus],
      obstacles: Array.isArray(frame.obstacles) ? frame.obstacles.map(decodeObstacle).filter(Boolean) : [],
    };
  }

  function decodeAgent(value) {
    if (!Array.isArray(value) || value.length < 6) {
      return null;
    }
    return {
      id: value[0],
      x: Number(value[1]) || 0,
      y: Number(value[2]) || 0,
      vy: Number(value[3]) || 0,
      action: Number(value[4]) || 0,
      grounded: Boolean(value[5]),
    };
  }

  function decodeObstacle(value) {
    if (!Array.isArray(value) || value.length < 5) {
      return null;
    }
    const height = Number(value[3]) || 0;
    const encodedY = Number(value[5]);
    return {
      kind: CODE_KIND[value[0]] || "spike",
      x: Number(value[1]) || 0,
      w: Number(value[2]) || 0,
      h: height,
      challenge: Number(value[4]) || 0,
      y: Number.isFinite(encodedY) ? encodedY : FLOOR_Y - height,
      rotation: Number(value[6]) || 0,
    };
  }

  async function loadServerLogs() {
    try {
      const response = await fetch("api/logs");
      if (!response.ok) {
        throw new Error("log list failed");
      }
      const data = await response.json();
      renderServerLogs(data.logs || []);
    } catch (error) {
      serverLogs.innerHTML = "<small>Server log list unavailable.</small>";
      console.warn(error);
    }
  }

  function renderServerLogs(logs) {
    serverLogs.textContent = "";
    if (logs.length === 0) {
      const empty = document.createElement("small");
      empty.textContent = "No saved logs yet.";
      serverLogs.appendChild(empty);
      return;
    }

    for (const log of logs.slice(0, 12)) {
      const button = document.createElement("button");
      button.type = "button";
      const name = document.createElement("span");
      name.textContent = log.name;
      const meta = document.createElement("small");
      meta.textContent = formatBytes(log.size);
      button.append(name, meta);
      button.addEventListener("click", async () => {
        try {
          converterMessage.textContent = "Loading log...";
          const response = await fetch(log.url);
          if (!response.ok) {
            throw new Error(`Could not load that log (HTTP ${response.status}).`);
          }
          const text = await response.text();
          loadReplay(text, log.name);
        } catch (error) {
          replay = null;
          recordButton.disabled = true;
          loadState.textContent = "No log";
          frameState.textContent = "0 frames";
          converterMessage.textContent = error.message;
          drawEmpty();
        }
      });
      serverLogs.appendChild(button);
    }
  }

  function loadReplay(text, name) {
    try {
      replay = parseJsonl(text);
      recordButton.disabled = false;
      downloadLink.hidden = true;
      loadState.textContent = name || "Loaded";
      frameState.textContent = `${replay.frames.length.toLocaleString()} frames`;
      recordState.textContent = "Ready";
      converterMessage.textContent = `Best run: generation ${replay.bestRun.generation}, agent ${replay.bestRun.agent}, ${Math.floor(replay.bestRun.fitness).toLocaleString()} px.`;
      drawFrame(replay.frames[0]);
    } catch (error) {
      replay = null;
      recordButton.disabled = true;
      loadState.textContent = "No log";
      frameState.textContent = "0 frames";
      converterMessage.textContent = error.message;
      drawEmpty();
    }
  }

  function drawEmpty() {
    drawBackground(0);
    drawFloor([], 0);
    ctx.fillStyle = "rgba(243, 247, 251, 0.7)";
    ctx.font = "28px system-ui, sans-serif";
    ctx.fillText("Load a GDNN JSONL log", 56, 96);
  }

  function drawFrame(frame) {
    const cameraX = frame.cameraX;
    drawBackground(cameraX);
    drawFloor(frame.obstacles, cameraX);
    drawObstacles(frame.obstacles, cameraX);
    drawAgents(frame.agents, frame.focus, cameraX);
    drawOverlay(frame);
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

  function drawFloor(obstacles, cameraX) {
    const start = cameraX - 100;
    const end = cameraX + VIEW_W + 100;
    const gaps = obstacles.filter((item) => item.kind === "gap").sort((a, b) => a.x - b.x);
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

  function drawObstacles(obstacles, cameraX) {
    for (const item of obstacles) {
      if (item.kind === "spike") {
        drawSpike(item, cameraX);
      } else if (item.kind === "block") {
        drawBlock(item, cameraX);
      } else if (item.kind === "pad") {
        drawPad(item, cameraX);
      } else if (item.kind === "orb") {
        drawOrb(item, cameraX);
      } else if (item.kind === "speed") {
        drawSpeedPortal(item, cameraX);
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
    ctx.fillStyle = challengeColor(item);
    ctx.fillRect(x, y, item.w, item.h);
    ctx.fillStyle = "rgba(5, 8, 12, 0.25)";
    ctx.fillRect(x + 5, y + 5, Math.max(0, item.w - 10), Math.max(0, item.h - 10));
  }

  function drawPad(item, cameraX) {
    const x = item.x - cameraX;
    ctx.fillStyle = "#f6c85f";
    ctx.beginPath();
    ctx.moveTo(x, item.y + item.h);
    ctx.lineTo(x + 5, item.y);
    ctx.lineTo(x + item.w - 5, item.y);
    ctx.lineTo(x + item.w, item.y + item.h);
    ctx.closePath();
    ctx.fill();
  }

  function drawOrb(item, cameraX) {
    const x = item.x - cameraX + item.w / 2;
    const y = item.y + item.h / 2;
    ctx.save();
    ctx.strokeStyle = "#f6c85f";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(x, y, item.w * 0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(246, 200, 95, 0.28)";
    ctx.fill();
    ctx.restore();
  }

  function drawSpeedPortal(item, cameraX) {
    const x = item.x - cameraX;
    ctx.save();
    ctx.strokeStyle = "#5fc9f3";
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(x, item.y, item.w, item.h);
    ctx.restore();
  }

  function drawAgents(agents, focus, cameraX) {
    for (const agent of agents) {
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

  function drawOverlay(frame) {
    ctx.save();
    ctx.fillStyle = "rgba(8, 12, 18, 0.70)";
    ctx.fillRect(24, 24, 360, 106);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.strokeRect(24, 24, 360, 106);
    ctx.fillStyle = "#f3f7fb";
    ctx.font = "24px system-ui, sans-serif";
    ctx.fillText(`Generation ${frame.generation}`, 44, 60);
    ctx.fillStyle = "#98a8b8";
    ctx.font = "17px system-ui, sans-serif";
    ctx.fillText(`Alive ${frame.alive}  Best ${Math.floor(frame.bestFitness).toLocaleString()} px`, 44, 91);
    ctx.fillText(`Difficulty ${Math.round(frame.difficulty * 100)}%`, 44, 116);
    ctx.restore();
  }

  function findFrameAt(frames, sourceTime, cursor) {
    let index = cursor;
    while (index < frames.length - 1 && frames[index + 1].t <= sourceTime) {
      index += 1;
    }
    return index;
  }

  function interpolateAgent(left, right, amount) {
    if (!right || left.id !== right.id) {
      return left;
    }
    return {
      ...left,
      x: lerp(left.x, right.x, amount),
      y: lerp(left.y, right.y, amount),
      vy: lerp(left.vy, right.vy, amount),
      action: amount < 0.5 ? left.action : right.action,
      grounded: amount < 0.5 ? left.grounded : right.grounded,
    };
  }

  function interpolateFrame(frames, index, sourceTime) {
    const left = frames[index];
    const right = frames[Math.min(index + 1, frames.length - 1)];
    const span = Math.max(0.0001, right.t - left.t);
    const amount = clamp((sourceTime - left.t) / span, 0, 1);
    const focus = interpolateAgent(left.focus, right.focus, amount);
    return {
      ...left,
      cameraX: lerp(left.cameraX, right.cameraX, amount),
      bestFitness: lerp(left.bestFitness, right.bestFitness, amount),
      generationBest: lerp(left.generationBest, right.generationBest, amount),
      difficulty: lerp(left.difficulty, right.difficulty, amount),
      focus,
      agents: [focus],
    };
  }

  function supportedMimeType() {
    const options = [
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm",
    ];
    return options.find((type) => MediaRecorder.isTypeSupported(type)) || "";
  }

  async function recordReplay() {
    if (!replay || recording) {
      return;
    }
    if (!canvas.captureStream || typeof MediaRecorder === "undefined") {
      converterMessage.textContent = "This browser cannot record canvas video.";
      return;
    }

    recording = true;
    recordButton.disabled = true;
    downloadLink.hidden = true;
    recordState.textContent = "Recording";
    converterMessage.textContent = "";

    if (lastObjectUrl) {
      URL.revokeObjectURL(lastObjectUrl);
      lastObjectUrl = "";
    }

    const fps = clamp(Number(fpsInput.value) || 60, 12, 60);
    const playback = 1;
    const frames = replay.frames;
    const firstT = frames[0].t;
    const lastT = frames[frames.length - 1].t;
    let stream = canvas.captureStream(0);
    let videoTrack = stream.getVideoTracks()[0];
    const manualFrames = videoTrack && typeof videoTrack.requestFrame === "function";
    if (!manualFrames) {
      stream = canvas.captureStream(fps);
      videoTrack = stream.getVideoTracks()[0];
    }
    const mimeType = supportedMimeType();
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 5_000_000 } : undefined);
    const chunks = [];

    recorder.addEventListener("dataavailable", (event) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    });

    const stopped = new Promise((resolve) => {
      recorder.addEventListener("stop", resolve, { once: true });
    });

    let cursor = 0;
    const started = performance.now();
    drawFrame(frames[0]);
    if (manualFrames) {
      videoTrack.requestFrame();
    }
    recorder.start();

    const interval = window.setInterval(() => {
      const elapsed = (performance.now() - started) / 1000;
      const sourceT = firstT + elapsed * playback;
      cursor = findFrameAt(frames, sourceT, cursor);
      drawFrame(interpolateFrame(frames, cursor, sourceT));
      if (manualFrames) {
        videoTrack.requestFrame();
      }
      const progress = clamp((sourceT - firstT) / Math.max(0.01, lastT - firstT), 0, 1);
      recordState.textContent = `${Math.round(progress * 100)}%`;
      if (sourceT >= lastT) {
        window.clearInterval(interval);
        drawFrame(frames[frames.length - 1]);
        if (manualFrames) {
          videoTrack.requestFrame();
        }
        window.setTimeout(() => {
          try {
            recorder.requestData();
          } catch (error) {
            console.warn(error);
          }
          recorder.stop();
        }, 160);
      }
    }, 1000 / fps);

    await stopped;
    for (const track of stream.getTracks()) {
      track.stop();
    }

    const blob = new Blob(chunks, { type: mimeType || "video/webm" });
    lastObjectUrl = URL.createObjectURL(blob);
    downloadLink.href = lastObjectUrl;
    downloadLink.download = `gdnn_replay_${Date.now()}.webm`;
    downloadLink.hidden = false;
    if (blob.size > 0) {
      converterMessage.textContent = `Created ${formatBytes(blob.size)} WebM.`;
      recordState.textContent = "Done";
    } else {
      converterMessage.textContent = "The browser returned an empty recording.";
      recordState.textContent = "Empty";
    }
    recordButton.disabled = false;
    recording = false;
  }

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) {
      return;
    }
    const text = await file.text();
    loadReplay(text, file.name);
  });

  recordButton.addEventListener("click", recordReplay);
  drawEmpty();
  loadServerLogs();
})();
