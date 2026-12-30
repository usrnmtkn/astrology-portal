const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs");

const manifestPath = "packages/astro-knowledge/review/collective-sky-aspects-2026-12-29/manifest.json";
const raw = fs.readFileSync(path.resolve(__dirname, "../../..", manifestPath));
const hash = data => createHash("sha256").update(data).digest("hex");
assert.equal(hash(raw), "a835bc2e40729a9f24f57e407a1e13a3484d9fed052e28fb69beeac87ee534ef", "Collective Sky import receipt changed");
const { contacts } = JSON.parse(raw);
const records = new Map();
const mirror = { conjunction: "opposition", sextile: "trine", square: "square", trine: "sextile", opposition: "conjunction" };
assert.equal(contacts.length, 379);
assert.equal(new Set(contacts.map(c => c.bodySha256)).size, 379);
for (const [index, contact] of contacts.entries()) {
  assert.equal(contact.sourceRow, index + 2);
  const ids = contact.targets.map(t => t.id);
  const node = ids[0].match(/^([a-z]+)-([a-z]+)-(north|south)-node$/);
  if (node) {
    const [, planet, angle, pole] = node;
    assert.equal(ids.length, 2);
    assert.equal(ids[1], [planet, mirror[angle], pole === "north" ? "south" : "north", "node"].join("-"));
  } else {
    assert.equal(ids.length, 1);
  }
  for (const target of contact.targets) {
    assert(!records.has(target.id), "Duplicate Sky transit " + target.id);
    records.set(target.id, { ...contact, previousPayloadSha256: target.previousPayloadSha256 });
  }
}
assert.equal(records.size, 439);

// The final CSV supplies one complete interpretation per contact and no short version.
// A missing summary is authorized only for these exact, hash-verified replacements.
function assertFinalSkyCopy(row, predecessor) {
  const receipt = records.get(row.id);
  assert(receipt, "Unrecognized Sky transit " + row.id);
  assert.equal(row.id, [row.transiting, row.aspect, row.other].join("-"));
  assert.equal(row.status, "LIVE");
  const copy = row.readerCopy;
  assert.equal(copy.approvedVia, manifestPath + "#row-" + receipt.sourceRow);
  assert.equal(copy.summary, "");
  assert.equal(copy.calendarLeadIn, undefined);
  assert.equal(hash(copy.body), receipt.bodySha256, row.id + ": passage drift");
  assert.equal(copy.body.split(/\s+/u).length, receipt.wordCount, row.id + ": word count drift");
  if (predecessor) {
    const { summary, body } = predecessor;
    assert.equal(hash(JSON.stringify({ summary, body })), receipt.previousPayloadSha256, row.id + ": unexpected predecessor");
  }
  return copy;
}

module.exports = { assertFinalSkyCopy, records };
