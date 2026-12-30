#!/usr/bin/env node
import { assertFinalSkyCopy } from "../packages/astro-knowledge/scripts/collective-sky-copy.js";
import assert from "node:assert/strict";
import { assertSkyStudioAuthority } from "./lib/assert-sky-studio-authority.mjs";
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const dashboard = fs.readFileSync("apps/admin/src/GeneratedContentAdminDashboard.tsx", "utf8");
const skyContent = fs.readFileSync("apps/web/src/services/skyAspectContent.ts", "utf8");
const app = fs.readFileSync("apps/web/src/App.tsx", "utf8");
const calendar = fs.readFileSync("apps/web/src/features/calendar/LunarCalendar.tsx", "utf8");
const seed = fs.readFileSync("scripts/seed-published-calendar-aspect-content-studio.mjs", "utf8");
const mercuryMars = JSON.parse(fs.readFileSync("packages/astro-knowledge/data/transits/mercury-sextile-mars.json", "utf8"));
const sunMercury = JSON.parse(fs.readFileSync("packages/astro-knowledge/data/transits/sun-conjunction-mercury.json", "utf8"));

assertSkyStudioAuthority(app, calendar);
assert.match(dashboard, /contentKey\.startsWith\("sky\.aspect\."\)/u, "Published exact aspect rows must appear under Calendar Aspects.");
assert.match(skyContent, /resolveSkyAspectContentStudioExact/u, "The reader needs a governed exact-aspect Content Studio resolver.");
assert.match(skyContent, /source\.contentStudioExactAspect !== true/u, "Exact Studio rows must fail closed without their provenance marker.");
assert.match(skyContent, /canonicalContentStudioExactSkyPoint/u, "Exact Studio identity must preserve node poles instead of collapsing them to a generic nodes key.");
execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
  import assert from "node:assert/strict";
  import { canonicalContentStudioExactSkyPoint, contentStudioExactSkyAspectKeys } from "./apps/web/src/services/skyAspectContent.ts";
  import { approveStudioPackageWording } from "./api/_lib/content-studio-approval.ts";
  import { buildRows } from "./scripts/seed-published-calendar-aspect-content-studio.mjs";
  const rows = buildRows();
  assert.equal(rows.length, 439);
  const foreign = rows.at(-1).body;
  for (const { content_key, sections: { packageRecord: source } } of rows) {
    const record = { ...source };
    for (const field of ["owner_authored", "body_you_authorship", "body_they_authorship"]) {
      assert.equal(record[field], field === "owner_authored" ? true : "owner_authored");
      delete record[field];
    }
    const approve = (key, changes) => {
      const candidate = { ...record, ...changes };
      approveStudioPackageWording(candidate, key, "2026-12-29T00:00:00Z");
      return candidate;
    };
    const published = approve(content_key, {});
    assert.equal(published.owner_authored, true, content_key);
    assert.equal(published.body_you_authorship, "owner_authored");
    assert.equal(published.body_they_authorship, "owner_authored");
    const different = source.Body === foreign ? rows[0].body : foreign;
    for (const changes of [{ Body: different, body_they: different, body_you: different },
      { body_you: different }, { body_they: different }, { Summary: different }, { studio_provenance: {} },
      { review_status: "draft" }, { owner_approved: false }, { render_policy: "" }]) {
      assert.equal(approve(content_key, changes).owner_authored, undefined);
    }
    assert.equal(approve(content_key + ".dated", {}).owner_authored, undefined);
  }
  assert.equal(canonicalContentStudioExactSkyPoint("South Node"), "south-node");
  assert.equal(canonicalContentStudioExactSkyPoint("True Node"), "north-node");
  assert.deepEqual(contentStudioExactSkyAspectKeys("South Node", "trine", "Mercury"), ["sky.aspect.south-node.trine.mercury"]);
  assert.deepEqual(contentStudioExactSkyAspectKeys("Mercury", "trine", "North Node"), ["sky.aspect.north-node.trine.mercury", "sky.aspect.south-node.sextile.mercury"]);
  for (const pair of [["North Node", "South Node"], ["Sun", "Sun"], ["Unknown", "Sun"]]) {
    assert.deepEqual(contentStudioExactSkyAspectKeys(pair[0], "conjunction", pair[1]), []);
  }
`], { stdio: "inherit" });
assert.match(skyContent, /Published exact-aspect Content Studio rows have always put the node first/u, "Existing North Node Content Studio keys must remain stable while South Node is added.");
assert.match(seed, /studio_content_type: "aspect"/u, "Published exact rows must use versioned aspect editing.");
assert.match(seed, /studio_editable_fields:[\s\S]*Summary[\s\S]*Body/u, "Summary and Body must remain editable fields for every exact aspect baseline.");
assert.match(seed, /nodeAxisPole/u, "Published node aspect rows must carry explicit pole metadata in Content Studio.");
assert.match(seed, /southNodeRows\.length !== 60/u, "Once released, Content Studio must require all 60 South Node exact rows.");
assert.match(seed, /content_key: contentKey[\s\S]*status: "LIVE"[\s\S]*lane: "serving"/u, "The imported baseline must be visible as published.");
assert.equal(mercuryMars.status, "LIVE");
assertFinalSkyCopy(mercuryMars);
assert.equal(sunMercury.status, "LIVE");
assertFinalSkyCopy(sunMercury);

console.log("Published Calendar aspect Content Studio authority contract passed.");
