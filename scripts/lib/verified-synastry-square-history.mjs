// The historical digests predate this square. Verify its separate, exact
// approval before taking the historical projection used by the three suites.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const key = "fallback-hook/synastry-pair/venus/mars/square";
const recordPath = "packages/astro-knowledge/review/venus-mars-square-2026-12-26.json";
const expectedPayload = "a44174dd61b2e40b4f1da229d80e9cd65c8a7b1692c89327c6892523c4f70453";

export function verifyLaterSynastrySquare(rows) {
  const matches = rows.filter(row => row.contentKey === key);
  assert.equal(matches.length, 1, "Expected exactly one separately approved square");
  const [row] = matches;
  const record = JSON.parse(readFileSync(new URL("../../" + recordPath, import.meta.url), "utf8"));
  assert.equal(row.review_status, "approved");
  assert.deepEqual(row.approval, {
    approvalLevel: "exact_owner_approved", recordPath, payloadSha256: expectedPayload, approvedAt: "2026-12-26"
  });
  assert.equal(record.contentKey, key);
  assert.equal(record.approvalLevel, row.approval.approvalLevel);
  assert.equal(record.approvedAt, row.approval.approvedAt);
  assert.equal(record.payloadSha256, expectedPayload);
  assert.equal(createHash("sha256").update(JSON.stringify(record.payload)).digest("hex"), expectedPayload);
  assert.deepEqual(record.payload, { body_you: row.body_you, body_they: row.body_they });
  return key;
}
