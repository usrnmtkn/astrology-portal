import assert from "node:assert/strict";
import fs from "node:fs";
import { buildAskTldrEvergreenSupportAudit } from "../api/_lib/ask-tldr-evergreen-support-audit.ts";

const fixture = new URL("./fixtures/synthetic-report-frozen-facts.json", import.meta.url);
const studioSnapshot = new URL("../config/ask-tldr/studio-calibration.json", import.meta.url);
const referenceAt = "2026-09-05T12:00:00Z";
const audit = buildAskTldrEvergreenSupportAudit({
  reportWindow: JSON.parse(fs.readFileSync(fixture, "utf8")),
  now: new Date(referenceAt)
});
const projection = {
  schema: "ask-tldr-studio-calibration.v1",
  referenceAt,
  totalQuestions: audit.totalQuestions,
  counts: audit.counts,
  rows: audit.rows.map(({ questionId, question, status, blockReason }) => ({ questionId, question, status, blockReason: blockReason ?? null }))
};
const serialized = `${JSON.stringify(projection, null, 2)}\n`;
if (process.argv.includes("--write-studio")) {
  fs.writeFileSync(studioSnapshot, serialized);
  console.log(`Wrote the Studio calibration snapshot for ${audit.totalQuestions} questions.`);
} else if (process.argv.includes("--check-studio")) {
  assert.equal(JSON.stringify(JSON.parse(fs.readFileSync(studioSnapshot, "utf8"))), JSON.stringify(projection), "Run the Ask TLDR audit with --write-studio to refresh the Studio calibration snapshot.");
  console.log(`Studio calibration matches the frozen audit for ${audit.totalQuestions} questions.`);
} else {
  console.log(JSON.stringify(audit, null, 2));
}
