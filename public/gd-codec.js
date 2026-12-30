(() => {
  "use strict";

  const MAX_INPUT = 32 * 1024 * 1024;
  const MAX_OUTPUT = 64 * 1024 * 1024;
  const MAX_RECORDS = 400000;

  function bytes(text) {
    const base = text.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
    const binary = atob(base + "=".repeat((4 - base.length % 4) % 4));
    const result = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) result[i] = binary.charCodeAt(i);
    return result;
  }

  function label(value) {
    try {
      return new TextDecoder().decode(bytes(value || ""));
    } catch {
      return "";
    }
  }

  async function inflate(input, format) {
    const reader = new Blob([input]).stream().pipeThrough(new DecompressionStream(format)).getReader();
    const decoder = new TextDecoder();
    const chunks = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) return chunks.join("") + decoder.decode();
      size += value.length;
      if (size > MAX_OUTPUT) {
        await reader.cancel();
        throw new RangeError("Expanded layout exceeds 64 MiB.");
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
  }

  async function decode(encoded) {
    const text = String(encoded ?? "").trim();
    if (!text) throw new Error("The level has no layout.");
    if (text.length > MAX_INPUT) throw new RangeError("Level input exceeds 32 MiB.");
    if (text.includes(",")) return text;
    if (!globalThis.DecompressionStream) throw new Error("This browser needs DecompressionStream for compressed layouts.");
    const base = text.replace(/\s/g, "");
    for (const prefix of ["", "H4sIAAAAAAAAA"]) {
      try {
        const input = bytes(prefix + base);
        const gzip = input[0] === 31 && input[1] === 139;
        if (!gzip && (input[0] !== 120 || prefix)) continue;
        return (await inflate(input, gzip ? "gzip" : "deflate")).trim();
      } catch (error) {
        if (error instanceof RangeError) throw error;
      }
    }
    throw new Error("Invalid or incomplete compressed layout. Try a fresh download or an exported level.");
  }

  function pairs(line) {
    const tokens = line.split(",");
    const fields = Object.create(null);
    for (let i = 0; i + 1 < tokens.length; i += 2) fields[tokens[i].trim()] = tokens[i + 1];
    return fields;
  }

  function parse(text) {
    const records = [];
    let header = Object.create(null);
    let cursor = 0;
    let index = 0;
    while (cursor < text.length) {
      let end = text.indexOf(";", cursor);
      if (end < 0) end = text.length;
      const raw = text.slice(cursor, end).trim();
      cursor = end + 1;
      if (!raw) continue;
      const p = pairs(raw);
      if (++index === 1 && !("1" in p) && Object.keys(p).some(k => k.startsWith("k"))) {
        header = p;
        continue;
      }
      if (records.length >= MAX_RECORDS) throw new RangeError("Over 400,000 records. Split the level before loading it.");
      const id = Number(p[1]);
      const x = Number(p[2]);
      const y = Number(p[3]);
      const valid = Number.isSafeInteger(id) && id > 0 && !!p[2]?.trim() && !!p[3]?.trim()
        && Math.abs(x) <= 1e8 && Math.abs(y) <= 1e8;
      records.push({ index: records.length, raw, p, id, x, y, valid });
    }
    if (!records.some(r => r.valid)) throw new Error("No positioned objects found. Expected ID, X and Y fields.");
    return { header, records };
  }

  function fileRecord(text, name) {
    const value = text.trim();
    const local = { name, source: "Local file" };
    if (value.startsWith("{")) {
      const data = JSON.parse(value);
      const row = data.level || data;
      if (Array.isArray(row.records) && row.header && row.records.every(r => typeof r === "string")) {
        const header = Object.entries(row.header).flat().join(",");
        return { ...local, encodedLevel: [header, ...row.records].join(";") + ";" };
      }
      return { ...local, name: row.name || row.level_name || row.k2 || name,
        encodedLevel: row.encodedLevel || row.level_string || row.k4 };
    }
    if (value.startsWith("<")) {
      const doc = new DOMParser().parseFromString(value, "application/xml");
      const keys = [...doc.querySelectorAll("k, key")];
      const layouts = keys.filter(k => k.textContent === "k4");
      if (doc.querySelector("parsererror") || layouts.length !== 1) {
        throw new Error("Select an unencrypted XML export containing one level.");
      }
      return { ...local, name: keys.find(k => k.textContent === "k2")?.nextElementSibling?.textContent || name,
        encodedLevel: layouts[0].nextElementSibling?.textContent };
    }
    if (/^\d+:/.test(value)) {
      const tokens = value.split("#", 1)[0].split(":");
      const fields = new Map();
      for (let i = 0; i + 1 < tokens.length; i += 2) fields.set(tokens[i], tokens[i + 1]);
      return { ...local, name: fields.get("2") || name, encodedLevel: fields.get("4") };
    }
    return { ...local, encodedLevel: value };
  }

  window.GDNN_CODEC = { decode, parse, label, fileRecord, MAX_INPUT };
})();
