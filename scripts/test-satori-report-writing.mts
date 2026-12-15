import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assembleReportGenerationPayload, reportPromptFromPayload, reportLegacyPromptFromPayload } from '../api/_lib/report-generation.ts';
import { reviseReportDraftForNamedDefects, runReportWriterChain } from '../api/_lib/report-writer-chain.ts';

const fixture = (name: string) => JSON.parse(readFileSync(name,'utf8'));
const source = fixture('scripts/fixtures/report-judge-complete-unit-regressions-v3.json');
const facts = fixture(source.factsSourcePath);
const { reportWindow } = fixture('scripts/fixtures/synthetic-report-package1-facts.json');
const payload = assembleReportGenerationPayload({
  reportId: 'fixture-satori-report', reportDomain: 'general', reportHorizon: '12_months',
  unitId: 'overview', frozenFacts: { ...facts, reportWindow }
});
const marker = 'tldr-reports / generated-reports';
const check = (prompt: string) => {
  assert.equal(prompt.split(marker).length, 2);
  assert(prompt.includes(payload.canonicalOwnerPrompt.text));
  assert(prompt.includes('Use direct, conversational American English.'));
};
check(reportPromptFromPayload(payload));
assert(!reportLegacyPromptFromPayload(payload).includes(marker));

const seen: string[] = [];
const stop = new Error('Offline capture');
const intercept = async ({ prompt, schemaName }: {prompt: string; schemaName: string}): Promise<never> => {
  seen.push(schemaName);
  check(prompt);
  throw stop;
};
await assert.rejects(runReportWriterChain({payload, callModel: intercept}), error => error === stop);
const draft = {headline: 'Synthetic headline', summary:'', tldr:'', body:'Synthetic first line. Keep this sentence.', action:'', timing:'', sections:[]};
await assert.rejects(reviseReportDraftForNamedDefects({
  payload, draft, callModel: intercept,
  defects: [{id:'defect-1', category:'owner_voice_drift', location:'body', sentence_index:0,
    scope_start:0, scope_end:0, quote:'Synthetic first line.', instruction:'Clarify only the first sentence.'}]
}), error => error === stop);
assert.deepEqual(seen, ['report_unit_draft','report_unit_revision_spans']);
assert.equal(payload.outputGovernance.ownerApproved, false);
assert.equal(payload.outputGovernance.promotionAuthorized, false);
console.log('Active report draft and revision use the specialist once. Legacy control stays unchanged.');
