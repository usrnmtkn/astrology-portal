import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { assembleSkyDebilityCopy } from "../apps/web/src/content/skyDebilityAssembly.ts";
import { skyPlanetTopics } from "../apps/web/src/content/skyDebilityCopy.ts";
import { skyDebilityField } from "../apps/web/src/content/skyDebilityCatalog.ts";
import { skyDebilityPhraseSets } from "../apps/web/src/content/skyDebilityPhrases.ts";
import { buildSkyDebilityComposition } from "../apps/admin/src/skyDebilityComposition.ts";
import { presentSkyDebilityParts, skyDebilityPlacementLinks, skyDebilityTemplateParts, type SkyDebilityDisplayPart } from "../apps/web/src/content/skyDebilityPresentation.ts";
import { DIGNITY_SIGNS, TRADITIONAL_DIGNITY_PLANETS, planetSignDebilities, traditionalSkyDebilities } from "../apps/web/src/services/planetSignDignity.mjs";
import { skyDebilityInterpretationKey } from "../apps/web/src/content/skyDebilityIdentity.mjs";
import type { LiveGeneratedContent } from "../apps/web/src/services/generatedContent.ts";
import { linkedThreePlanetContext, highlightedCountStatement } from "../tests/fixtures/sky-effort-short.ts";

// Compile the real web component with Vite's env boundary; use the same React
// instance as the server renderer while keeping this test independent of Vite.
const component = buildSync({
  entryPoints: [fileURLToPath(new URL('../apps/web/src/features/sky/SkyDebilityCard.tsx', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic',
  define: { 'import.meta.env': '{}' }, logLevel: 'error'
}).outputFiles[0].text;
const compiled = { exports: {} as { SkyDebilityCard: typeof import('../apps/web/src/features/sky/SkyDebilityCard.tsx').SkyDebilityCard } };
new Function('require', 'module', 'exports', component)(createRequire(import.meta.url), compiled, compiled.exports);
const { SkyDebilityCard } = compiled.exports;
const textOf = (parts: readonly SkyDebilityDisplayPart[]) => parts.map(part => part.text).join("");
const positions = (selected: Record<string, string>, motion: "direct" | "retrograde" = "direct") => TRADITIONAL_DIGNITY_PLANETS.map(planet => ({
  planet, sign: selected[planet] ?? DIGNITY_SIGNS.find(sign => !planetSignDebilities(planet, sign).length)!, motion
}));
let combinations = 0, presentations = 0;
const countCoverage = new Set<number>();
const headingOnlyCoverage = new Set<number>();
function verify(selected: Record<string, string>) {
  combinations++;
  for (const motion of ["direct", "retrograde"] as const) {
    const skyPositions = positions(selected, motion);
    const snapshot = traditionalSkyDebilities(skyPositions);
    const copy = assembleSkyDebilityCopy(snapshot);
    const map = buildSkyDebilityComposition(snapshot);
    assert.deepEqual(map.errors, []);
    countCoverage.add(snapshot.count);
    if (!copy.visible) { assert.equal(snapshot.count, 0); assert.deepEqual(copy.paragraphTemplates, []); continue; }
    if (snapshot.count === 1) {
      assert.equal(renderToStaticMarkup(createElement(SkyDebilityCard, { positions: skyPositions })), "", "A single planet in fall, detriment, or both must not render the dignity section");
    } else if (!headingOnlyCoverage.has(snapshot.count)) {
      const markup = renderToStaticMarkup(createElement(SkyDebilityCard, { positions: skyPositions }));
      assert.equal(markup.match(/<header[^>]*>([\s\S]*?)<\/header>/u)?.[1], "<h3>What may take more effort</h3>");
      assert.deepEqual([...markup.matchAll(/<h4[^>]*>([^<]+)<\/h4>/gu)].map(match => match[1]), ["In detriment", "In fall"]);
      assert.doesNotMatch(markup, /<p>|A planet feels at home|A planet is exalted/);
      assert.match(markup, /aria-label="What is dignity\?"[^>]+aria-haspopup="dialog"/);
      assert(!markup.includes(`${snapshot.count} of 7`));
      headingOnlyCoverage.add(snapshot.count);
    }
    const links = skyDebilityPlacementLinks(copy.allPlacementKeys, skyPositions, "reading");
    assert.equal(links.length, snapshot.count);
    for (const [index, template] of copy.paragraphTemplates.entries()) {
      const reader = presentSkyDebilityParts(skyDebilityTemplateParts(template, copy.slots), links);
      const mapped = presentSkyDebilityParts(map.paragraphs[index], links);
      assert.equal(textOf(reader), textOf(mapped), "All formatted map and reader paragraphs must agree");
      assert.deepEqual(reader.filter(part => part.href).map(({ text, href }) => ({ text, href })).sort((a, b) => a.href!.localeCompare(b.href!)), index === 1 ? links.map(({ text, href }) => ({ text, href })).sort((a, b) => a.href.localeCompare(b.href)) : []);
      if (index === 0) assert.equal(textOf(reader), copy.paragraphs[0], "The complete experience paragraph is unchanged");
      else {
        assert.equal(textOf(reader.filter(part => part.emphasized)), `${copy.slots.countWord} of the seven classical planets ${snapshot.count === 1 ? "is" : "are"} currently in detriment or fall`);
        assert.equal(reader.filter(part => part.href).length, snapshot.count, "Include every qualifying planet, not just the three examples");
        assert.equal(new Set(reader.filter(part => part.href).map(part => part.href)).size, snapshot.count);
        for (const link of links) {
          const key = link.href.split("/placement/")[1];
          const position = skyPositions.find(row => `${row.planet.toLowerCase()}/${row.sign.toLowerCase()}` === key)!;
          const rx = motion === "retrograde" && !["Sun", "Moon"].includes(position.planet);
          assert.equal(link.text, `${["Sun", "Moon"].includes(position.planet) ? "the " : ""}${position.planet}${rx ? " retrograde" : ""} in ${position.sign}`);
        }
      }
    }
    const sentenceTemplate = "{countWord} out of the {totalWord} classical planets {countVerb} currently in detriment or fall. Fixture explanation remains plain.";
    const sentence = presentSkyDebilityParts(skyDebilityTemplateParts(sentenceTemplate, copy.slots), links);
    assert.equal(textOf(sentence.filter(part => part.emphasized)), `${copy.slots.countWord} out of the seven classical planets ${copy.slots.countVerb} currently in detriment or fall.`);
    assert.equal(textOf(sentence), sentenceTemplate.replace(/\{([^{}]+)\}/gu, (_, name) => copy.slots[name]));
    presentations++;
  }
}
function all(index: number, selected: Record<string, string>) {
  if (index === TRADITIONAL_DIGNITY_PLANETS.length) return verify(selected);
  const planet = TRADITIONAL_DIGNITY_PLANETS[index];
  all(index + 1, selected);
  for (const row of skyDebilityPhraseSets.filter(row => row.planetTitle === planet)) all(index + 1, { ...selected, [planet]: row.signTitle });
}
all(0, {});
assert.equal(combinations, 6912);
assert.equal(presentations, 13822);
assert.deepEqual([...countCoverage].sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
assert.deepEqual([...headingOnlyCoverage].sort(), [2, 3, 4, 5, 6, 7]);

const original = positions({ Venus: "Scorpio", Mars: "Cancer", Saturn: "Aries" }).map(row => ({ ...row, motion: row.planet === "Saturn" ? "retrograde" as const : "direct" as const }));
const snapshot = traditionalSkyDebilities(original), copy = assembleSkyDebilityCopy(snapshot);
const links = skyDebilityPlacementLinks(copy.allPlacementKeys, original, "reading");
const display = presentSkyDebilityParts(skyDebilityTemplateParts(copy.paragraphTemplates[1], copy.slots), links);
assert.equal(textOf(display), linkedThreePlanetContext);
assert.equal(textOf(display.filter(part => part.emphasized)), highlightedCountStatement);
assert(!skyDebilityPlacementLinks(["saturn/aries"])[0].text.includes("Rx"));
assert(!skyDebilityPlacementLinks(["saturn/aries"], [{ planet: "Saturn", sign: "Pisces", motion: "retrograde" }])[0].text.includes("Rx"));
assert.equal(skyDebilityPlacementLinks(["saturn/aries"], [{ planet: " SATURN ", sign: " aries ", motion: "retrograde" }])[0].text, "Saturn Rx in Aries");
for (const motion of ["direct", "retrograde", "direct"] as const)
  assert.equal(skyDebilityPlacementLinks(["saturn/aries"], [{ planet: "Saturn", sign: "Aries", motion }])[0].text, `Saturn${motion === "retrograde" ? " Rx" : ""} in Aries`);

// Reordered/custom owner wording must not be reconstructed or overwritten.
const customTemplate = "It may help to {responseList}. {countWord} out of the {totalWord} classical planets {countVerb} in detriment or fall: {planetList}. {dignityExplanationSentence} With {planetReference}, it can take more effort to {planetFunctionList}.";
const customMap = buildSkyDebilityComposition(snapshot, key => key.endsWith("/contextTemplate") ? customTemplate : skyDebilityField(key)?.body);
assert.deepEqual(customMap.errors, []);
const custom = presentSkyDebilityParts(customMap.paragraphs[1], links);
assert.equal(textOf(custom), textOf(presentSkyDebilityParts(skyDebilityTemplateParts(customTemplate, customMap.copy.slots), links)));
assert.equal(textOf(custom.filter(part => part.emphasized)), "Three out of the seven classical planets are in detriment or fall");
assert(custom.some(part => part.sourceKey === "cms/sky-debility/contextTemplate"));

const countSentence = "{countWord} out of the {totalWord} classical planets {countVerb} currently in detriment or fall.";
const standaloneTemplate = `Fixture prefix. ${countSentence} Fall ({fallCount}): {fallPlanetList}.`;
const standaloneParts = skyDebilityTemplateParts(standaloneTemplate, { ...copy.slots, fallCount: "2", fallPlanetList: "Mars in Cancer and Saturn retrograde in Aries" }).map(part => ({ ...part, sourceKey: "fixture-source" }));
const standalone = presentSkyDebilityParts(standaloneParts, links);
assert.equal(textOf(standalone), textOf(standaloneParts));
assert.equal(textOf(standalone.filter(part => part.emphasized)), `${highlightedCountStatement.replace(" of ", " out of ")}.`);
assert(standalone.every(part => part.sourceKey === "fixture-source"));
for (const template of [countSentence.replace("{totalWord}", "seven"), countSentence.replace("{countVerb}", "{planetReference}"), countSentence.replace("{countWord}", "{countWord}."), countSentence.slice(0, -1)]) {
  const parts = skyDebilityTemplateParts(template, copy.slots);
  const presented = presentSkyDebilityParts(parts, links);
  assert.equal(textOf(presented), textOf(parts));
  assert.equal(presented.some(part => part.emphasized), false);
}

// The reader groups the calculated placements even when an old complete reading is live.
const legacyKey = skyDebilityInterpretationKey(original)!;
const html = renderToStaticMarkup(createElement(SkyDebilityCard, {
  positions: original,
  generatedContent: new Map([[legacyKey, { status: "LIVE", headline: "Old title", body: "{planetList} old prediction." }]]) as never
}));
assert.equal((html.match(/href="#sky\/placement\//gu) ?? []).length, 3);
assert.match(html, /<h3>What may take more effort<\/h3>/);
assert.doesNotMatch(html, /Old title|old prediction|effort-count-statement|You may/);
const [detriment, fall] = html.split(/<h4[^>]*>In fall<\/h4>/u);
assert.match(detriment, /In detriment<\/h4>.*Venus in Scorpio/);
assert.doesNotMatch(detriment, /Mars in Cancer|Saturn Rx in Aries/);
assert.match(fall, /Mars in Cancer.*Saturn Rx in Aries/);
assert.doesNotMatch(fall, /Venus in Scorpio/);
assert.deepEqual(Object.keys(skyPlanetTopics), [...TRADITIONAL_DIGNITY_PLANETS]);
assert.deepEqual(skyPlanetTopics, {
  Sun: "Identity, vitality & purpose",
  Moon: "Feelings, care & belonging",
  Mercury: "Thinking & communication",
  Venus: "Love, beauty, money & values",
  Mars: "Desire, action & conflict",
  Jupiter: "Growth, belief & opportunity",
  Saturn: "Time, limits & commitments"
});
assert.doesNotMatch(html, /<p>|A planet feels at home|A planet is exalted/);
assert.match(detriment, /Venus in Scorpio.*Love, beauty, money &amp; values/);
assert.match(fall, /Saturn Rx in Aries.*Time, limits &amp; commitments/);
const dual = renderToStaticMarkup(createElement(SkyDebilityCard, { positions: positions({ Mercury: "Pisces", Venus: "Aries" }) }));
assert.equal((dual.match(/href="#sky\/placement\/mercury\/pisces"/gu) ?? []).length, 2);
assert.equal((dual.match(/Thinking &amp; communication/gu) ?? []).length, 2);
assert.equal(new Set([...dual.matchAll(/aria-describedby="([^"]+)"/gu)].map(m => m[1])).size, 3);
assert.equal((dual.match(/href="#sky\/placement\/venus\/aries"/gu) ?? []).length, 1);
assert.equal(renderToStaticMarkup(createElement(SkyDebilityCard, { positions: positions({}) })), "");
assert.equal(renderToStaticMarkup(createElement(SkyDebilityCard, { positions: original.slice(1) })), "");
const publishedSingleCases = [
  { planet: "Saturn", sign: "Aries", motion: "retrograde" },
  { planet: "Venus", sign: "Scorpio", motion: "direct" },
  { planet: "Saturn", sign: "Aries", motion: "direct" },
  { planet: "Mercury", sign: "Pisces", motion: "direct" }
] as const;
for (const fixture of publishedSingleCases) {
  const input = positions({ [fixture.planet]: fixture.sign }).map(row => ({
    ...row, motion: row.planet === fixture.planet ? fixture.motion : row.motion
  }));
  assert.equal(traditionalSkyDebilities(input).count, 1);
  const key = skyDebilityInterpretationKey(input)!;
  const row: LiveGeneratedContent = {
    id: "synthetic-single-reading", contentKey: key, surface: "sky", mode: "card",
    status: "LIVE", headline: "Synthetic single-planet heading", summary: null,
    body: "Synthetic complete opening.\n\n{planetList} stays in its exact reading.\n\nSynthetic complete ending.",
    eventType: null, targetDate: null, sections: null, model: null,
    updatedAt: "2026-11-18T12:00:00.000Z"
  };
  const markup = renderToStaticMarkup(createElement(SkyDebilityCard, {
    positions: input, generatedContent: new Map([[key, row]])
  }));
  assert.equal(markup, "", `The Sky section stays hidden for ${fixture.planet} in ${fixture.sign} even with a published exact reading`);
  for (const status of ["DRAFT", "REVIEWED", "ARCHIVED"] as const) {
    assert.equal(renderToStaticMarkup(createElement(SkyDebilityCard, {
      positions: input, generatedContent: new Map([[key, { ...row, status }]])
    })), "", "Unpublished one-planet copy must remain hidden");
  }
  assert.equal(renderToStaticMarkup(createElement(SkyDebilityCard, {
    positions: input, generatedContent: new Map([[key, { ...row, body: "" }]])
  })), "", "Unavailable exact wording must remain hidden");
}
console.log(JSON.stringify({ result: "passed", combinations, directAndRetrogradePresentations: presentations, countCoverage: [...countCoverage].sort(), headingOnlyCoverage: [...headingOnlyCoverage].sort(), hiddenPublishedSingleReadings: publishedSingleCases.length, exactOwnerDisplay: true, groupedPlacementLinks: true, sourceMapParity: true }, null, 2));
