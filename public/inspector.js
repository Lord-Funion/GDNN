(() => {
  "use strict";

  const el = id => document.getElementById(id);
  const form = el("launchForm");
  const codec = window.GDNN_CODEC;
  const submit = form.querySelector("button[type='submit']");
  let loaded, matches, position, current;
  const mode = () => form.elements.courseMode.value;

  function reset() {
    current?.abort();
    current = null;
    loaded = null;
    window.GDNN_inspector?.onPreview?.(null);
    matches = [];
    el("report").hidden = true;
    el("inspect").hidden = mode() === "endless";
    el("inspect").disabled = false;
    el("levelIdField").hidden = el("levelIdInput").disabled = mode() !== "level";
    el("levelFileField").hidden = el("levelFile").disabled = mode() !== "file";
    el("formError").textContent = "";
    el("runState").textContent = "Ready";
    el("progressLabel").textContent = mode() === "endless" ? "Difficulty" : "Progress";
    el("courseHint").textContent = {
      endless: "Train on a generated course that gets harder as your agents advance.",
      level: "Load a public Geometry Dash level to preview its layout and inspect every object.",
      file: "The layout is parsed in your browser. Training logs include visible geometry.",
    }[mode()];
    submit.disabled = false;
  }

  async function source(signal) {
    if (mode() === "file") {
      const file = el("levelFile").files[0];
      if (!file) throw new Error("Choose a level file first.");
      if (file.size > codec.MAX_INPUT) throw new Error("File exceeds 32 MiB.");
      return codec.fileRecord(await file.text(), file.name);
    }
    const id = el("levelIdInput").value.trim();
    if (!/^[1-9]\d{0,8}$/.test(id)) throw new Error("Enter a positive level ID of up to nine digits.");
    const response = await fetch("api/level?id=" + id, { signal });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok || +data.level?.id !== +id) {
      throw new Error(data?.error || "Could not fetch this level. Try a local export.");
    }
    return data.level;
  }

  async function load() {
    if (loaded) return loaded;
    const request = current = new AbortController();
    const timer = setTimeout(() => request.abort(), 50000);
    el("inspect").disabled = true;
    submit.disabled = true;
    el("formError").textContent = "";
    el("runState").textContent = "Loading level";
    try {
      const record = await source(request.signal);
      const level = await window.GDNN_GD_IMPORT.buildLevel(record);
      if (request !== current || request.signal.aborted) return null;
      loaded = level;
      window.GDNN_inspector.onPreview?.(level);
      el("levelTitle").textContent = level.name;
      el("levelSource").textContent = level.source + " · " + level.startMode + " · " + level.startSpeed + " px/step";
      el("coverage").textContent = [
        level.objectCount.toLocaleString() + " records",
        level.gameplayObjectCount.toLocaleString() + " active",
        (level.counts.trigger || 0) + " triggers",
        level.disabled + " No Touch",
      ].join("  ·  ");
      const notes = [...level.warnings];
      for (const [kind, counts] of Object.entries(level.unresolved)) {
        const groups = Object.entries(counts).sort((a,b) => b[1] - a[1]);
        if (groups.length) notes.push(kind + " by ID " + groups.slice(0, 10)
          .map(([id, count]) => "#" + id + " × " + count).join(", "));
      }
      el("caveats").textContent = notes.join(" · ");
      el("courseHint").textContent = "Schematic view. Trigger effects and physics are approximate.";
      el("report").hidden = false;
      el("filter").value = "";
      filter();
      plot(level);
      return level;
    } catch (error) {
      if (request === current) el("formError").textContent = request.signal.aborted
        ? "Download timed out. Try a local file." : error.message;
      return null;
    } finally {
      clearTimeout(timer);
      if (request === current) {
        current = null;
        el("inspect").disabled = false;
        submit.disabled = !!loaded?.inspectionOnly;
        el("runState").textContent = loaded ? "Loaded" : "Ready";
      }
    }
  }

  function plot(level) {
    const canvas = el("overview");
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#070e18";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let left = 0, right = 30, bottom = 0, top = 90;
    for (const r of level.records) if (r.valid) {
      left = Math.min(left, r.x); right = Math.max(right, r.x);
      bottom = Math.min(bottom, r.y); top = Math.max(top, r.y);
    }
    const sx = (canvas.width - 36) / (right - left);
    const sy = (canvas.height - 36) / (top - bottom);
    ctx.fillStyle = "#36495b";
    ctx.fillRect(0, 18 + top * sy, canvas.width, 2);
    for (const r of level.records) if (r.valid) {
      const item = r.item;
      ctx.fillStyle = !item.active ? "#465778" : item.challenge === 2 ? "#ff7592"
        : item.challenge === 1 ? "#56deb2" : "#f5c874";
      const w = Math.max(2, Math.min(28, item.w * sx));
      const h = Math.max(3, Math.min(22, item.h * sy));
      ctx.fillRect(18 + (r.x - left) * sx - w / 2, 18 + (top - r.y) * sy - h / 2, w, h);
    }
  }

  function filter() {
    const query = el("filter").value.trim().toLowerCase();
    matches = !query ? loaded.records : loaded.records.filter(r =>
      String(r.id) === query || (r.item?.kind || "invalid").includes(query) || r.item?.subtype?.includes(query));
    position = 0;
    show();
  }

  function show() {
    const r = matches[position];
    el("position").textContent = (r ? position + 1 : 0) + " / " + matches.length;
    el("prev").disabled = !position;
    el("next").disabled = position + 1 >= matches.length;
    el("objectFields").textContent = !r ? "No matches" :
      "#" + (r.index + 1) + " · " + (r.item?.kind || "invalid") + " · " +
      (r.item?.active ? "active" : "record only") + "\n" + r.raw;
  }

  el("prev").onclick = () => { position--; show(); };
  el("next").onclick = () => { position++; show(); };
  el("filter").oninput = filter;
  el("inspect").onclick = () => { reset(); load(); };
  el("levelFile").onchange = el("levelIdInput").oninput = reset;
  el("exportRecords").onclick = () => {
    const link = document.createElement("a");
    const { header, records } = loaded;
    link.href = URL.createObjectURL(new Blob([JSON.stringify({ header, records: records.map(r => r.raw) })],
      { type: "application/json" }));
    link.download = "gdnn-" + loaded.fingerprint + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  for (const radio of form.querySelectorAll("input[name='courseMode']")) radio.onchange = reset;
  reset();
  window.GDNN_inspector = { mode, load };
})();
