const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const zlib = require("node:zlib");
global.window = global;
for (const mod of ["data/gameplay-objects", "gd-codec", "gd-level", "gd-world", "gd-markers"]) {
  require("../public/" + mod + ".js");
}
const load = encodedLevel => GDNN_GD_IMPORT.buildLevel({ encodedLevel });
const world = async text => new GDNN_ImportedLevel(await load(text));
const example = "kA2,2,kA3,1,kA4,3,kA8,1,kA11,1;2,135,1,8,3,15,57,4.8,2123,custom;";

test("compressed, shortened, XML-field JSON, raw server response and headerless layout", async () => {
  const gzip = zlib.gzipSync(example).toString("base64url");
  for (const input of [example, gzip, gzip.slice(13), zlib.deflateSync(example).toString("base64"),
    JSON.stringify({ k4: gzip }), "1:999:2:Sample:4:" + gzip + "#extra"]) {
    const r = await GDNN_GD_IMPORT.buildLevel(GDNN_CODEC.fileRecord(input, "example"));
    assert.deepEqual([r.startMode, r.startMini, r.startSpeed, r.startDual, r.startGravity], ["ball", true, 8.71, true, -1]);
    assert.equal(r.items.length, 1);
    assert.deepEqual(r.items[0].groups, [4, 8]);
    assert.equal(r.records[0].p[2123], "custom");
  }
  assert.equal((await load("1,1,2,0,3,0")).objectCount, 1);
  await assert.rejects(load(gzip.slice(0, -12)), /compressed/);
  await assert.rejects(load("kA2,1;1,1,2,5;"), /positioned/);
});

test("preserve overlaps, no touch, custom properties, outliers and unknown records", async () => {
  const level = await world("kA22,1;1,1,2,-520,3,3030;1,1,2,-520,3,3030;1,8,2,55,3,60,121,1;1,999999,2,1,3,1;1,914,2,100,3,10,31,SGk=;1,2,2,4;");
  assert.equal(level.objectCount, 6);
  assert.equal(level.invalid, 1);
  assert.equal(level.disabled, 1);
  assert.equal(level.counts.unknown, 1);
  assert.equal(level.records[4].item.label, "Hi");
  assert.equal(level.inspectionOnly, true);
  assert.equal(level.fork().itemsNear(-1000, 500).length, 2);
  assert.equal(level.fork().visualItemsNear(-1000, 500).length, 5);
});

test("all catalog entries survive without becoming accidental solids", async () => {
  const ids = GDNN_GAMEPLAY_OBJECTS.knownRanges.flatMap(([a,b]) => Array.from({length:b-a+1}, (_,i) => i+a));
  const data = await load(ids.map((id,i) => "1," + id + ",2," + 30*i + ",3,15").join(";"));
  assert.equal(data.objectCount, ids.length);
  assert.ok(ids.length > 3900);
  assert.deepEqual(data.records.map(r => r.item.sourceId), ids);
  assert.equal(data.counts.unknown || 0, 0);
  assert.equal(data.records.find(r => r.id === 5).item.active, false);
  console.log("Catalog IDs tested", ids.length);
});

test("timed movement crosses buckets and remains local to a single agent and its replay", async () => {
  const level = await world("kA4,0;1,901,2,0,3,30,51,4,28,1200,29,60,10,1;1,8,2,100,3,15,57,4;");
  const a = level.fork(), b = level.fork();
  a.advance(10);
  for (let i = 0; i < 60; i++) a.advance(100);
  assert.equal(a.itemsNear(1280, 1320)[0].y, 500);
  assert.equal(b.itemsNear(1280, 1320).length, 0);
  assert.equal(b.itemsNear(90, 110)[0].x, 85);
  const replay = level.fork(a.history).seek(31);
  assert.equal(replay.itemsNear(680, 720)[0].x, 685);
  assert.ok(Math.abs(replay.seek(61).itemsNear(1280, 1320)[0].x - 1285) < 1e-8);
});

test("spawn delay, toggle and item counts", async () => {
  const level = await world("1,1268,2,5,3,10,51,7,63,0.05;1,1049,2,30,3,30,62,1,57,7,51,9;1,8,2,400,3,15,57,9;1,1611,2,10,3,15,80,3,77,1,51,9,56,1;1,1817,2,60,3,15,80,3,77,1;");
  const a = level.fork();
  for (let i = 0; i < 3; i++) a.advance(20);
  assert.equal(a.itemsNear(380, 420).length, 1);
  a.advance(20);
  assert.equal(a.itemsNear(380, 420).length, 0);
  a.advance(60);
  assert.equal(a.itemsNear(380, 420).length, 1);
});

test("linked and separate teleport exits are one way", async () => {
  const level = await load("1,747,2,55,3,20,54,150;1,2902,2,200,3,25,51,4;1,2064,2,830,3,200,57,1.4;");
  assert.equal(level.items.length, 4);
  assert.equal(level.records[0].item.targetY, 420);
  assert.equal(level.records[1].item.targetX, 830);
  assert.equal(level.records[1].item.targetY, 390);
  assert.ok(level.items.filter(i => i.subtype === "teleport-orange").every(i => i.targetY === undefined));
});

test("50,000 records load with no merge or snapshot limit", async () => {
  const level = await world(Array.from({length:50000}, (_,i) => "1,1,2," + i + ",3,15;").join(""));
  assert.equal(level.objectCount, 50000);
  assert.equal(level.fork().snapshot(0, 49999, i => i.id).length, 50000);
});

if (process.env.LEVEL_FILE) test("external layout matches its source object count", async () => {
  const text = fs.readFileSync(process.env.LEVEL_FILE, "utf8").trim();
  const data = await load(text);
  assert.equal(data.objectCount, text.split(";").filter(Boolean).length - 1);
  assert.equal(data.invalid, 0);
  console.log(data.counts);
});

test("rotation, color and alpha affect visual state without removing a hitbox", async () => {
  const data = await world("kS38,1_0_2_0_3_0_6_4|;1,1,2,90,3,15,21,4,57,8;1,899,2,0,3,1,23,4,7,255,8,50,9,10,10,1;1,1007,2,0,3,4,51,8,35,0;1,1346,2,0,3,5,51,8,68,90;");
  const a = data.fork();
  for (let i = 0; i < 31; i++) a.advance(0);
  const block = a.visualItemsNear(70,120)[0];
  assert.equal(block.opacity, 0);
  assert.equal(block.tint, "rgb(128,25,5)");
  assert.equal(a.itemsNear(70,120)[0].rotation, 90);
  assert.equal(data.fork().visualItemsNear(70,120)[0].tint, "rgb(0,0,0)");
});

test("GDNN inventory exports are importable", async () => {
  const json = JSON.stringify({ header: { kA3: "1" }, records: ["1,1,2,0,3,0,57,3.5,57,3.9"] });
  const data = await GDNN_GD_IMPORT.buildLevel(GDNN_CODEC.fileRecord(json, "a.json"));
  assert.ok(data.startMini);
  assert.equal(data.records[0].raw, JSON.parse(json).records[0]);
});
