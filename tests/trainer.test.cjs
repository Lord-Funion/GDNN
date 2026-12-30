// Run the browser entry points against a small DOM and canvas test double.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const dir = path.join(__dirname, "../public");
const source = name => fs.readFileSync(path.join(dir, name), "utf8");
const noop = () => {};
const canvas = new Proxy({ createLinearGradient: () => ({ addColorStop: noop }) },
  { get: (ctx, key) => ctx[key] ?? noop });
const elements = {};
function element(id) {
  return elements[id] ||= {
    style: {}, setAttribute: noop, value: "", getContext: () => canvas, querySelector: () => element("submit"),
    querySelectorAll: () => [], addEventListener(name, fn) { this[name] = fn; },
  };
}
for (const [, id] of source("index.html").matchAll(/id="(\w+)"/g)) element(id);
element("launchForm").elements = { courseMode: {value: "level"} };
global.window = global;
global.document = { body: {classList:{toggle:noop}}, getElementById: id => elements[id] };
let tick;
global.requestAnimationFrame = fn => { tick = fn; };
const events = [];
const layout = "kA2,0;1,203,2,40,3,475;1,202,2,125,3,120,129,4;1,901,2,55,3,75,51,4,28,50,10,1;1,8,2,300,3,450,57,4;1,99999,2,50,3,20;1,5,2,15,3,45;";
global.fetch = async (url, options) => {
  if (url === "api/session/log") events.push(...JSON.parse(options.body).events);
  return { ok: true, json: async () => url.startsWith("api/level")
    ? { ok: true, level: { id: 42, encodedLevel: layout } }
    : { ok: true, sessionId: "test", logFile: "test", url: "logs/test" } };
};
for (const [, file] of source("index.html").matchAll(/<script src="([^"?]+)/g)) {
  if (file !== "gd-textures.js") require(path.join(dir, file));
}
for (const [id, value] of Object.entries({levelIdInput:"42", populationInput:"8", durationInput:"10s",
    speedInput:"1", logFpsInput:"60"})) element(id).value = value;

test("inspect ID, train, use only contacted speed portals and replay a champion", async () => {
  tick(0);
  const data = await GDNN_inspector.load();
  assert.equal(data.objectCount, 6);
  assert.match(elements.coverage.textContent, /6 records/);
  await elements.launchForm.submit({preventDefault:noop});
  assert.equal(elements.runState.textContent, "Training");
  const start = performance.now();
  for (let i = 1; i <= 120; i++) {
    tick(start + i * 20);
    await new Promise(resolve => setImmediate(resolve));
  }
  await elements.stopButton.click();
  const frames = events.filter(e => e.type === "best_run_frame");
  assert.ok(frames.length > 20);
  assert.equal(frames[0].speed, 5.8);
  assert.ok(frames.every(f => f.speed !== 8.71));
  assert.ok(frames.some(f => f.speed === 7.21));
  assert.ok(frames.some(f => f.obstacles.some(item => item[11] === 8 && item[1] > 290)));
  assert.ok(frames.some(f => f.obstacles.some(item => item[11] === 99999 && item[0] !== 1)));
  assert.equal(elements.finishPanel.hidden, false);
});

test("restart in endless mode", async () => {
  elements.restartButton.click();
  elements.launchForm.elements.courseMode.value = "endless";
  await elements.launchForm.submit({preventDefault:noop});
  tick(performance.now() + 100);
  assert.equal(elements.runState.textContent, "Training");
  await elements.stopButton.click();
});
