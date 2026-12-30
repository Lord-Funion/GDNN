// Smoke-test public level data without committing the layout or logging its contents.
const assert = require("node:assert/strict");
const fs = require("node:fs");
global.window = global;
for (const mod of ["data/gameplay-objects", "gd-codec", "gd-level", "gd-world"]) {
  require("../public/" + mod + ".js");
}
async function check(filename) {
  const response = JSON.parse(fs.readFileSync(filename, "utf8"));
  assert.equal(response.ok, true, response.error);
  const record = response.level;
  assert.equal(record.id, 6508283);
  const raw = await GDNN_CODEC.decode(record.encodedLevel);
  const data = await GDNN_GD_IMPORT.buildLevel(record);
  const expected = raw.split(";").filter(s => s.trim()).length - 1;
  assert.equal(data.objectCount, expected);
  assert.ok(expected > 100);
  assert.equal(data.invalid, 0);
  assert.ok(data.gameplayObjectCount > 0);
  console.log("Unresolved by ID", JSON.stringify(data.unresolved));
  const agent = new GDNN_ImportedLevel(data).fork();
  for (let i = 0; i < 600; i++) {
    agent.advance(i * data.startSpeed);
    agent.itemsNear(i * data.startSpeed, i * data.startSpeed + 90);
  }
  console.log(record.id, data.name, data.source, data.objectCount, "records,", data.gameplayObjectCount,
    "active,", data.unsupported, "unsupported triggers,", data.counts.unknown || 0, "unknown");
}
check(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });
