import assert from 'node:assert/strict';
import { test } from 'node:test';
import { friendTransitCardHeadline, normalizeFriendTransitHeadline } from '../src/shared/personalTransitHeadlines.js';
import { createApiStore } from '../tests/helpers/calendar-review-api.mjs';
import { csvRecordForRow, csvDraftPatch, csvChanges, csvCreateTransitBody, newTransitCsvRow } from '../apps/admin/src/studioCsv.js';
import { personalTransitCopyVersion, retainPersonalTransitAlternate } from '../apps/web/src/content/fallbackArchitectureV3/resolver/personalTransitCopyVersions.mjs';
import { renderTransitNatalPreviewState, normalizeTransitNatalPreviewInput } from '../api/admin/transit-natal-preview.js';
import { fixturePublications } from '../tests/helpers/content-reader-route.mjs';
import { isDynamicTransitNatalExactKey } from '../apps/web/src/content/transitNatalIdentity.js';
import { projectReaderRow } from '../apps/web/src/content/readerRowProjection.mjs';
import { createTransitSynastryRenderer } from '../apps/web/src/content/fallbackArchitectureV3/dist/tldr-content.js';
import {bondEffectExactSourceDraft} from '../apps/admin/src/bondEffectExactDraft.ts';
import {resolveBondEffect} from '../apps/web/src/content/fallbackArchitectureV3/resolver/relationshipTemplate.mjs';

test('a missing exact Friends opening saves, publishes both directions and replaces its shared fallback',async()=>{
  const key='fallback-hook/bond-effect-sextile/lilith';
  const draft=bondEffectExactSourceDraft(key)!;
  const store=await createApiStore([]);
  try{
    const record=draft.sections!.packageRecord as any;
    const {id,...input}=draft;
    const you='Complete You paragraph with {{holder1}}.\n\nExact final sentence.',they='Complete Friend paragraph with {{holder1}}.\n\nExact final sentence.';
    const created=await store.invoke('POST',{...input,eventType:'fallback-hook',body:you,sections:{packageRecord:record,packageDraft:{...record,body_you:you,body_they:they}},reviewStatus:'needs_review'});
    assert.equal(created.status,200,JSON.stringify(created));
    const saved=created.payload.rows[0];
    assert.equal((await store.invoke('PATCH',{id:saved.id,expectedUpdatedAt:saved.updated_at,status:'LIVE',lane:'serving',reviewState:null})).status,400,'An incomplete installed pair cannot publish.');
    const published=await store.invoke('PATCH',{id:saved.id,expectedUpdatedAt:saved.updated_at,ownerAction:'approve-package-revision'});
    assert.equal(published.status,200,JSON.stringify(published));
    const result=await store.invoke('POST',{keys:[key]},'/api/content-reader');
    assert.equal(result.payload.rows.length,1);
    const live=result.payload.rows[0].sections.packageRecord;
    const hooks=new Map([[key,live],['fallback-hook/bond-effect-soft/lilith',{body_you:'Shared fallback.',body_they:'Shared fallback.'}]]);
    for(const endpointOwner of ['reader','friend']){
      const resolved=resolveBondEffect(hooks,{transiting:'lilith',aspect:'sextile',family:'soft',endpointOwner,otherName:'Example Friend'},Error);
      assert.equal(resolved.contentKey,key);
      assert.equal(resolved.effect,(endpointOwner==='reader'?you:they).replace('{{holder1}}','Example Friend'));
    }
  }finally{await store.close();}
});

const key = 'authored/transit-aspect/mercury/venus/trine';
const original = {
  id: 'copy-versions-fixture', content_key: key, surface: 'you', mode: 'in_depth',
  event_type: 'fallback-authored-card', block_type: 'fallback_hook', status: 'LIVE',
  lane: 'serving', review_state: null, provider: 'tldrastro-fallback-architecture-v3',
  updated_at: '2026-10-14T12:00:00.000Z', target_date: null, headline: 'Original title', summary: '',
  body: 'Through {{untilDate}}, Mercury {{aspectWord}} your Venus. Original You passage.',
  facts: { fallbackArchitectureV3: true, readerServing: true },
  source_snapshot: { sourcePackage: 'tldrastro-fallback-architecture-v3', review_status: 'approved' },
  sections: { packageRecord: { contentKey: key, content_role: 'full_copy', review_status: 'approved',
    reader_only: true, render_policy: 'personal-transit-exact-v1', headline: 'Original title',
    editorial_notes: 'Private engine note — {{notAReaderVariable}}.',
    body_you: 'Through {{untilDate}}, Mercury {{aspectWord}} your Venus. Original You passage.',
    body_they: 'Through {{untilDate}}, Mercury {{aspectWord}} their Venus. Original Friend passage.' } }
};

for (const contentKey of [key,`${key}/aquarius/12/11`,'authored/transit-return/chiron']) test(`successive reader edits replace stale audience mirrors: ${contentKey}`, async () => {
  const seed={...original,content_key:contentKey,sections:{...original.sections,
    body_you:original.body,body_they:original.sections.packageRecord.body_they,
    packageRecord:{...original.sections.packageRecord,contentKey,
      body:original.body}}};
  const store=await createApiStore([seed]);
  try {
    let row=seed;
    for(const revision of ['First','Second']){
      const you=`${revision} complete You paragraph.\n\nExact final sentence.`,they=`${revision} complete Friend paragraph.\n\nExact final sentence.`;
      const published=await store.invoke('PATCH',{id:row.id,expectedUpdatedAt:row.updated_at,reviewStatus:'approved',body:you,
        sections:{...row.sections,packageRecord:{...row.sections.packageRecord,body_you:you,body_they:they,
          ...(contentKey.includes('/transit-return/')?{body:you}:{})}}});
      assert.equal(published.status,200,JSON.stringify(published));
      row=published.payload.rows[0];
      assert.equal(row.status,'LIVE');
      assert.equal(row.body,you);
      for(const field of ['body_you','body_they'])assert.equal(row.sections[field],row.sections.packageRecord[field]);
      assert.equal(row.sections.packageRecord.body_you,you);
      if (typeof row.sections.packageRecord.body === 'string') assert.equal(row.sections.packageRecord.body,you);
      assert.equal(row.sections.packageRecord.body_they,they);
      const reader=await store.invoke('POST',{keys:[contentKey]},'/api/content-reader');
      assert.equal(reader.payload.rows[0].sections.packageRecord.body_you,you);
      assert.equal(reader.payload.rows[0].sections.packageRecord.body_they,they);
    }
  } finally {await store.close();}
});

for (const contentKey of [key,`${key}/aquarius/12/11`,'authored/transit-return/chiron']) test(`unchanged audiences survive legacy stale mirrors: ${contentKey}`, async () => {
  for (const edit of ['metadata','you','they','legacy-you','legacy-they']) {
    const seed={...original,content_key:contentKey,sections:{...original.sections,
      body_you:'Obsolete You mirror.',body_they:'Obsolete Friend mirror.',
      packageRecord:{...original.sections.packageRecord,contentKey,
        body:original.body}}};
    const store=await createApiStore([seed]);
    try {
      const you=edit.endsWith('you')?'New complete You paragraph. Exact final sentence.':seed.sections.packageRecord.body_you;
      const they=edit.endsWith('they')?'New complete Friend paragraph. Exact final sentence.':seed.sections.packageRecord.body_they;
      const sections=edit==='metadata'?undefined:edit.startsWith('legacy-')
        ? {...seed.sections,[`body_${edit.slice('legacy-'.length)}`]:edit.endsWith('you')?you:they}
        : {...seed.sections,packageRecord:{...seed.sections.packageRecord,body_you:you,body_they:they}};
      const saved=await store.invoke('PATCH',{id:seed.id,expectedUpdatedAt:seed.updated_at,reviewStatus:'approved',
        headline:'Synthetic saved metadata',...(edit==='metadata'?{}:{body:you,sections})});
      assert.equal(saved.status,200,JSON.stringify(saved));
      const row=saved.payload.rows[0];
      assert.equal(row.sections.packageRecord.body_you,you,`${edit}: preserve current You copy`);
      assert.equal(row.sections.packageRecord.body_they,they,`${edit}: preserve current Friend copy`);
      assert.equal(row.sections.body_you,you);assert.equal(row.sections.body_they,they);
      const reader=await store.invoke('POST',{keys:[contentKey]},'/api/content-reader');
      assert.equal(reader.payload.rows[0].sections.packageRecord.body_you,you);
      assert.equal(reader.payload.rows[0].sections.packageRecord.body_they,they);
    } finally {await store.close();}
  }
});

test('normal CSV edits do not retain an alternate; explicit retention validates its scope', () => {
  const record = csvRecordForRow(original);
  assert.equal(record.keep_current_as_alternate, 'no');
  assert.equal(csvDraftPatch(original, { ...record, body_you: 'Changed.' }).preserveCurrentTransitAsAlternate, undefined);
  assert.equal(csvDraftPatch(original, { ...record, body_you: 'Changed.', keep_current_as_alternate: 'yes' }).preserveCurrentTransitAsAlternate, true);
  assert.throws(() => csvChanges(original, { ...record, keep_current_as_alternate: 'perhaps' }), /yes or no/);
  assert.throws(() => personalTransitCopyVersion(original.sections.packageRecord, 'alternate'), /No verified alternate/);
});

test('the real import, reload, approval and public projection preserve both audiences exactly', async () => {
  const store = await createApiStore([original]);
  try {
    const imported = { ...csvRecordForRow(original), keep_current_as_alternate: 'yes', publish: 'yes',
      primary_owner_authored: 'yes', owner_source_uri: 'thread:01a13201-e1a0-75c0-ab9b-f1b8aa29d3ed',
      body_you: 'Through {{untilDate}}, Mercury {{aspectWord}} your Venus. Primary You passage.',
      body_they: 'Through {{untilDate}}, Mercury {{aspectWord}} their Venus. Primary Friend passage.' };
    const result = await store.invoke('PATCH', { id: original.id, expectedUpdatedAt: original.updated_at,
      ownerAction: 'import-csv-draft', csvRecord: imported });
    assert.equal(result.status, 200, JSON.stringify(result));
    const draft = result.payload.rows[0];
    assert.equal(draft.status, 'DRAFT');
    assert.equal(draft.sections.packageDraft.editorial_notes, original.sections.packageRecord.editorial_notes);
    const reopened = await store.invoke('GET', undefined, `/api/admin/generated-content?id=${draft.id}`);
    assert.equal(reopened.status, 200);
    assert.equal(reopened.payload.rows[0].sections.packageDraft.editorial_notes, original.sections.packageRecord.editorial_notes);
    assert.equal(draft.sections.packageRecord.body_you_alternate, original.sections.packageRecord.body_you);
    assert.equal(draft.sections.packageRecord.body_they_alternate, original.sections.packageRecord.body_they);
    assert.equal(draft.sections.packageRecord.alternate_source_version, original.updated_at);
    assert.equal((await store.invoke('PATCH', { id: original.id, expectedUpdatedAt: original.updated_at,
      ownerAction: 'import-csv-draft', csvRecord: imported })).status, 409);
    const publish = await store.invoke('PATCH', { id: draft.id, expectedUpdatedAt: draft.updated_at, ownerAction: 'approve-package-revision' });
    assert.equal(publish.status, 200, JSON.stringify(publish));
    const saved = publish.payload.rows[0];
    assert.equal(saved.status, 'LIVE');
    assert.equal(saved.sections.packageRecord.editorial_notes, original.sections.packageRecord.editorial_notes);
    const projected = projectReaderRow(saved);
    const record = projected.sections.packageRecord;
    assert.equal(record.editorial_notes, undefined);
    assert.equal(JSON.stringify(projected).includes(original.sections.packageRecord.editorial_notes), false);
    assert.equal(record.body_you, imported.body_you);
    assert.equal(record.owner_authored, true);
    assert.equal(record.body_you_authorship, 'owner_authored');
    assert.equal(record.body_they_authorship, 'owner_authored');
    assert.equal(record.body_you_word_count, imported.body_you.trim().split(/\s+/u).length);
    assert.equal(record.body_they_word_count, imported.body_they.trim().split(/\s+/u).length);
    assert.equal(record.body_you_approval.payloadSha256, record.body_you_sha256);
    assert.equal(record.body_they_approval.payloadSha256, record.body_they_sha256);
    assert.equal(record.body_they, imported.body_they);
    assert.equal(record.body_you_alternate, original.sections.packageRecord.body_you);
    assert.equal(record.body_they_alternate, original.sections.packageRecord.body_they);
    assert.equal(JSON.stringify(projected).includes('csvHistory'), false);
    const publicResult = await store.invoke('POST', { keys: [key] }, '/api/content-reader');
    assert.equal(publicResult.status, 200, JSON.stringify(publicResult));
    assert.equal(publicResult.payload.rows.length, 1);
    assert.equal(publicResult.payload.rows[0].sections.packageRecord.body_you, imported.body_you);
    assert.equal(JSON.stringify(publicResult.payload).includes('editorial_notes'), false);
    assert.equal(JSON.stringify(publicResult.payload).includes(original.sections.packageRecord.editorial_notes), false);
    const preview = renderTransitNatalPreviewState(normalizeTransitNatalPreviewInput({ planet: 'mercury', natalPoint: 'venus', aspect: 'trine', copyVersion: 'alternate', window: 'Until October 20, 2026' }), [saved], fixturePublications([saved]));
    assert.match(preview.body, /Original You passage/);
    assert.equal(preview.paragraphs[0].sources[0].field, 'body_you_alternate');
    const renderer = createTransitSynastryRenderer({ authoredCards: [record] }, { templates: [] }, { hookRows: [], vocabularyRows: [] });
    for (const voice of ['you', 'Example Friend']) {
      const facts = { transiting: 'mercury', natal: 'venus', aspect: 'trine', voice, window: 'Until October 20, 2026' };
      assert.match(renderer.renderTransitAspect(facts).body, voice === 'you' ? /Primary You passage/ : /Primary Friend passage/);
      const alternate = renderer.renderTransitAspect({ ...facts, copyVersion: 'alternate' });
      assert.match(alternate.body, voice === 'you' ? /Original You passage/ : /Original Friend passage/);
      assert.equal(alternate.paragraphSources[0].sources[0].field, voice === 'you' ? 'body_you_alternate' : 'body_they_alternate');
    }
    assert.throws(() => personalTransitCopyVersion({ ...record, body_they_alternate: 'Tampered' }, 'alternate'), /No verified alternate/);
    assert.deepEqual(retainPersonalTransitAlternate(record, 'later'), {});
  } finally { await store.close(); }
});

test('a missing group key is created as a draft and only explicit approval publishes it', async () => {
  const newKey = 'authored/transit-aspect/mars/chiron/hard';
  const identity = { format: 'content-studio-csv/v1', content_id: `new:${newKey}`, content_key: newKey,
    saved_version: 'v:new', content_type: 'transit-to-natal-aspect', publish: 'yes' };
  const imported = { ...csvRecordForRow(newTransitCsvRow(identity)), publish: 'yes',
    body: 'Through {{untilDate}}, Mars {{aspectWord}} your Chiron. New You passage.',
    body_you: 'Through {{untilDate}}, Mars {{aspectWord}} your Chiron. New You passage.',
    body_they: 'Through {{untilDate}}, Mars {{aspectWord}} their Chiron. New Friend passage.' };
  const store = await createApiStore([]);
  try {
    const create = await store.invoke('POST', csvCreateTransitBody(imported));
    assert.equal(create.status, 200, JSON.stringify(create));
    const draft = create.payload.rows[0];
    assert.equal(draft.status, 'DRAFT');
    assert.equal(draft.sections.packageRecord.alternate_copy_sha256, undefined);
    const approved = await store.invoke('PATCH', { id: draft.id, expectedUpdatedAt: draft.updated_at,
      reviewStatus: 'approved' });
    assert.equal(approved.status, 200, JSON.stringify(approved));
    const record = projectReaderRow(approved.payload.rows[0]).sections.packageRecord;
    assert.equal(record.body_you, imported.body_you);
    const renderer = createTransitSynastryRenderer({ authoredCards: [record] }, { templates: [] }, { hookRows: [], vocabularyRows: [] });
    assert.match(renderer.renderTransitAspect({ transiting: 'mars', natal: 'chiron', aspect: 'square', window: 'Until October 20, 2026' }).body, /New You passage/);
    assert.throws(() => renderer.renderTransitAspect({ transiting: 'mars', natal: 'chiron', aspect: 'square', copyVersion: 'alternate' }), /No verified alternate/);
  } finally { await store.close(); }
  assert.throws(() => newTransitCsvRow({ ...identity, content_key: 'authored/transit-aspect/mars/not-a-point/hard' }), /Invalid new/);
});

for (const savedVoice of ['you', 'they']) test(`a legacy ${savedVoice}-only record retains only its actual saved audience`, async () => {
  const contentKey = savedVoice === 'you' ? 'authored/transit-aspect/venus/moon/hard' : 'authored/transit-aspect/mars/chiron/square';
  const [transiting, natal, group] = contentKey.split('/').slice(2);
  const savedField = `body_${savedVoice}`;
  const oldPassage = `Through {{untilDate}}, ${transiting} {{aspectWord}} ${savedVoice === 'you' ? 'your' : 'their'} ${natal}. Saved ${savedVoice} passage.`;
  const legacy = { ...original, content_key: contentKey, body: savedVoice === 'you' ? oldPassage : '',
    sections: { body_you: savedVoice === 'you' ? oldPassage : null, body_they: savedVoice === 'they' ? oldPassage : null,
      packageRecord: { contentKey, content_role: 'full_copy', review_status: 'approved', headline: 'Legacy source', [savedField]: oldPassage } } };
  const store = await createApiStore([legacy]);
  try {
    const imported = { ...csvRecordForRow(legacy), keep_current_as_alternate: 'yes', publish: 'yes',
      primary_owner_authored: 'yes', owner_source_uri: 'thread:01a13201-e1a0-75c0-ab9b-f1b8aa29d3ed',
      body_you: `Through {{untilDate}}, ${transiting} {{aspectWord}} your ${natal}. New primary You passage.`,
      body_they: `Through {{untilDate}}, ${transiting} {{aspectWord}} their ${natal}. New primary Friend passage.` };
    const draft = await store.invoke('PATCH', { id: legacy.id, expectedUpdatedAt: legacy.updated_at,
      ownerAction: 'import-csv-draft', csvRecord: imported });
    assert.equal(draft.status, 200, JSON.stringify(draft));
    const savedDraft = draft.payload.rows[0];
    const published = await store.invoke('PATCH', { id: savedDraft.id, expectedUpdatedAt: savedDraft.updated_at,
      ownerAction: 'approve-package-revision' });
    assert.equal(published.status, 200, JSON.stringify(published));
    const saved = published.payload.rows[0];
    assert.equal(saved.status, 'LIVE');
    const record = projectReaderRow(saved).sections.packageRecord;
    assert.equal(record[`${savedField}_alternate`], oldPassage);
    assert.equal(record[`body_${savedVoice === 'you' ? 'they' : 'you'}_alternate`], undefined);
    assert.equal(record.body_you, imported.body_you);
    assert.equal(record.body_they, imported.body_they);
    const renderer = createTransitSynastryRenderer({ authoredCards: [record] }, { templates: [] }, { hookRows: [], vocabularyRows: [] });
    for (const voice of ['you', 'they']) {
      const facts = { transiting, natal, aspect: group === 'hard' ? 'square' : group, voice: voice === 'you' ? 'you' : 'Example Friend', window: 'Until October 20, 2026' };
      assert.match(renderer.renderTransitAspect(facts).body, voice === 'you' ? /New primary You passage/ : /New primary Friend passage/);
      if (voice === savedVoice) {
        assert.match(renderer.renderTransitAspect({ ...facts, copyVersion: 'alternate' }).body, new RegExp(`Saved ${savedVoice} passage`));
        const preview = renderTransitNatalPreviewState(normalizeTransitNatalPreviewInput({ planet: transiting, natalPoint: natal,
          aspect: facts.aspect, voice: facts.voice, copyVersion: 'alternate', window: facts.window }), [saved], fixturePublications([saved]));
        assert.match(preview.body, new RegExp(`Saved ${savedVoice} passage`));
      } else assert.throws(() => renderer.renderTransitAspect({ ...facts, copyVersion: 'alternate' }), /No verified alternate/);
    }
  } finally { await store.close(); }
});


test('Lilith soft contacts require an exact approved saved passage; square remains unavailable', async () => {
  assert.equal(isDynamicTransitNatalExactKey('authored/transit-aspect/venus/lilith/trine'), true);
  assert.equal(isDynamicTransitNatalExactKey('authored/transit-aspect/venus/lilith/sextile'), true);
  assert.equal(isDynamicTransitNatalExactKey('authored/transit-aspect/venus/lilith/square'), false);
  const contentKey = 'authored/transit-aspect/venus/lilith/soft';
  const source = { contentKey, content_role: 'full_copy', review_status: 'approved',
    body_you: 'Through {{untilDate}}, Venus {{aspectWord}} your Lilith. Approved soft passage.',
    body_they: 'Through {{untilDate}}, Venus {{aspectWord}} their Lilith. Approved Friend soft passage.' };
  const create = record => createTransitSynastryRenderer({ authoredCards: [record] }, { templates: [] }, { hookRows: [], vocabularyRows: [] });
  assert.throws(() => create(source).renderTransitAspect({ transiting: 'venus', natal: 'lilith', aspect: 'trine' }), /SOURCE_GAP/);
  const approved = { ...source, approval: { approvalLevel: 'exact_owner_approved', recordPath: '/api/admin/generated-content?contentKey=' + contentKey,
    payloadSha256: 'a'.repeat(64), approvedAt: '2026-10-14T23:00:00Z' } };
  for (const aspect of ['trine', 'sextile']) for (const voice of ['you', 'Example Friend']) {
    assert.match(create(approved).renderTransitAspect({ transiting: 'venus', natal: 'lilith', aspect, voice, window: 'Until October 20, 2026' }).body, /Approved/);
  }
  assert.throws(() => create(approved).renderTransitAspect({ transiting: 'venus', natal: 'lilith', aspect: 'square' }), /SOURCE_GAP/);
  const draft = { ...original, content_key: contentKey, status: 'DRAFT',
    body: source.body_you, sections: { packageRecord: { ...original.sections.packageRecord, ...source, review_status: 'needs_review' } } };
  const store = await createApiStore([draft]);
  try {
    const result = await store.invoke('PATCH', { id: draft.id, expectedUpdatedAt: draft.updated_at, reviewStatus: 'approved' });
    assert.equal(result.status, 200, JSON.stringify(result));
    const saved = result.payload.rows[0];
    for (const aspect of ['trine', 'sextile']) for (const voice of ['you', 'Example Friend']) {
      const input = normalizeTransitNatalPreviewInput({ planet: 'venus', natalPoint: 'lilith', aspect, voice });
      const preview = renderTransitNatalPreviewState(input, [saved], fixturePublications([saved]));
      assert.match(preview.body, voice === 'you' ? /Approved soft passage/ : /Approved Friend soft passage/);
      assert.equal(preview.paragraphs[0].sources[0].contentKey, contentKey);
      assert.equal(preview.paragraphs[0].sources[0].publication.origin, 'published');
    }
  } finally { await store.close(); }
});

for (const field of ['body_you', 'body_they']) for (const [copy, problem] of [
  ['The engine starts.', 'banned word "engine"'], ['Reader copy—still checked.', 'em dash']
]) test(`owner ${field} preserves wording while automatic edits retain ${problem} checks`, async () => {
  const store = await createApiStore([original]);
  try {
    const imported = { ...csvRecordForRow(original), [field]: copy };
    const patch = csvDraftPatch(original, imported);
    const rejected = await store.invoke('PATCH', { id: original.id, expectedUpdatedAt: original.updated_at, ...patch });
    assert.equal(rejected.status, 400, JSON.stringify(rejected));
    assert.ok(rejected.payload.error.includes(problem), rejected.payload.error);
    const unchanged = await store.invoke('GET', undefined, `/api/admin/generated-content?id=${original.id}`);
    assert.equal(unchanged.payload.rows[0].updated_at, original.updated_at);
    for (const route of ['editor', 'csv']) {
      const baseline = (await store.invoke('GET', undefined, `/api/admin/generated-content?id=${original.id}`)).payload.rows[0];
      const nextImport = { ...csvRecordForRow(baseline), [field]: `${copy} ${route}.` };
      const edited = await store.invoke('PATCH', { id: baseline.id, expectedUpdatedAt: baseline.updated_at,
        ...(route === 'csv' ? { ownerAction: 'import-csv-draft', csvRecord: nextImport }
          : { ...csvDraftPatch(baseline, nextImport), ownerAuthoredWording: true }) });
      assert.equal(edited.status, 200, JSON.stringify(edited));
      const draft = edited.payload.rows[0];
      assert.equal(draft.status, 'DRAFT');
      const before = await store.invoke('POST', { keys: [key] }, '/api/content-reader');
      assert.ok(before.payload.rows.every(row => row.sections.packageRecord[field] !== nextImport[field]), 'Saving owner prose does not publish it.');
      const published = await store.invoke('PATCH', { id: draft.id, expectedUpdatedAt: draft.updated_at,
        ownerAction: 'approve-package-revision' });
      assert.equal(published.status, 200, JSON.stringify(published));
      const reader = await store.invoke('POST', { keys: [key] }, '/api/content-reader');
      assert.equal(reader.payload.rows[0].sections.packageRecord[field], nextImport[field]);
      const reopened = await store.invoke('GET', undefined, `/api/admin/generated-content?id=${original.id}`);
      assert.equal(reopened.payload.rows[0].sections.packageRecord[field], nextImport[field]);
    }
  } finally { await store.close(); }
});

test('owner wording intent cannot bypass unresolved variables or stale versions', async () => {
  const store = await createApiStore([original]);
  try {
    for (const [copy, version, expected] of [
      ['Owner engine—copy with {{unknownOwnerVariable}}.', original.updated_at, 400],
      ['Owner engine—copy.', '2026-10-13T12:00:00.000Z', 409]
    ] as const) {
      const patch = csvDraftPatch(original, { ...csvRecordForRow(original), body_you: copy });
      const rejected = await store.invoke('PATCH', { id: original.id, expectedUpdatedAt: version,
        ...patch, ownerAuthoredWording: true });
      assert.equal(rejected.status, expected, JSON.stringify(rejected));
      if (expected === 400) assert.match(rejected.payload.error, /unresolved placeholder/u);
    }
    const unchanged = await store.invoke('GET', undefined, `/api/admin/generated-content?id=${original.id}`);
    assert.equal(unchanged.payload.rows[0].updated_at, original.updated_at);
    assert.equal(unchanged.payload.rows[0].sections.packageRecord.body_you, original.sections.packageRecord.body_you);
  } finally { await store.close(); }
});

test('editorial notes remain editable, persist through reopen, and stay private', async () => {
  const store = await createApiStore([original]);
  const note = 'Updated internal engine note — {{notAReaderVariable}}.';
  try {
    const result = await store.invoke('PATCH', { id: original.id, expectedUpdatedAt: original.updated_at,
      reviewStatus: 'needs_review', sections: { ...original.sections,
        packageDraft: { ...original.sections.packageRecord, editorial_notes: note } } });
    assert.equal(result.status, 200, JSON.stringify(result));
    const proposal = result.payload.rows[0];
    assert.notEqual(proposal.id, original.id);
    const live = await store.invoke('GET', undefined, `/api/admin/generated-content?id=${original.id}`);
    assert.equal(live.payload.rows[0].status, 'LIVE');
    assert.equal(live.payload.rows[0].updated_at, original.updated_at);
    const reopened = await store.invoke('GET', undefined, `/api/admin/generated-content?id=${proposal.id}`);
    const draft = reopened.payload.rows[0];
    assert.equal(draft.sections.packageDraft.editorial_notes, note);
    const published = await store.invoke('PATCH', { id: draft.id, expectedUpdatedAt: draft.updated_at,
      ownerAction: 'approve-package-revision' });
    assert.equal(published.status, 200, JSON.stringify(published));
    const saved = published.payload.rows[0];
    assert.equal(saved.sections.packageRecord.editorial_notes, note);
    assert.equal(saved.sections.packageRecord.body_you, original.sections.packageRecord.body_you);
    assert.equal(saved.sections.packageRecord.body_they, original.sections.packageRecord.body_they);
    assert.equal(JSON.stringify(projectReaderRow(saved)).includes(note), false);
  } finally { await store.close(); }
});

test('personal transit titles stay separate through draft, publication, projection and preview', async () => {
  const headline = 'I’m tired of doing everything around here.';
  const friend = normalizeFriendTransitHeadline('{name} is tired of doing everything around here.');
  assert.equal(friend, '{{Name}} is tired of doing everything around here.');
  assert.equal(friendTransitCardHeadline(friend, "Jo $&"), "Jo $& is tired of doing everything around here.");
  assert.equal(friendTransitCardHeadline(friend, " "), "");
  assert.equal(friendTransitCardHeadline(headline, "Alex"), "");
  const store = await createApiStore([original]);
  try {
    const save = (headline_they: unknown, title = headline) => store.invoke('PATCH', {
      id: original.id, expectedUpdatedAt: original.updated_at, reviewStatus: 'needs_review', headline: title,
      sections: { ...original.sections, packageDraft: { ...original.sections.packageRecord, headline: title, headline_they } }
    });
    for (const invalid of [headline, '{{Name}} and {{Name}}', '{{Name}} {{untilDate}}', '{{Name}}', 1]) {
      assert.equal((await save(invalid)).status, 400, String(invalid));
    }
    assert.equal((await save(friend, friend)).status, 400);
    const created = await save(friend);
    assert.equal(created.status, 200, JSON.stringify(created));
    const id = created.payload.rows[0].id;
    const reopened = await store.invoke('GET', undefined, '/api/admin/generated-content?id=' + id);
    const draft = reopened.payload.rows[0];
    assert.equal(draft.status, 'DRAFT');
    assert.equal(draft.sections.packageDraft.headline_they, friend);
    assert.equal(draft.sections.packageDraft.headline, headline);
    assert.equal(JSON.stringify(projectReaderRow(draft)).includes(friend), false);
    const live = await store.invoke('POST', { keys: [key] }, '/api/content-reader');
    assert.equal(live.payload.rows[0].sections.packageRecord.headline_they, undefined);
    const publish = await store.invoke('PATCH', { id, expectedUpdatedAt: draft.updated_at, ownerAction: 'approve-package-revision' });
    assert.equal(publish.status, 200, JSON.stringify(publish));
    const saved = publish.payload.rows[0];
    const read = await store.invoke('POST', { keys: [key] }, '/api/content-reader');
    const record = read.payload.rows[0].sections.packageRecord;
    assert.equal(record.headline, headline);
    assert.equal(record.headline_they, friend);
    assert.equal(record.body_you, original.sections.packageRecord.body_you);
    assert.equal(record.body_they, original.sections.packageRecord.body_they);
    assert.equal(projectReaderRow({ ...saved, content_key: 'authored/connection-activation/moon' }).sections.packageRecord.headline_they, undefined);
    const preview = (voice: string) => renderTransitNatalPreviewState(normalizeTransitNatalPreviewInput({
      planet: 'mercury', natalPoint: 'venus', aspect: 'trine', window: 'Until October 20, 2026', voice
    }), [saved], fixturePublications([saved]));
    assert.equal(preview('you').headline, headline);
    const theirs = preview('Alex');
    assert.equal(theirs.headline, 'Alex is tired of doing everything around here.');
    assert.equal(theirs.headlineSources[0].field, 'headline_they');
    assert.equal(theirs.headlineSources[0].contentKey, key);
    assert.match(theirs.body, /Original Friend passage/);
  } finally { await store.close(); }
});

for (const contentKey of [key, key + '/aquarius/12/11', 'authored/transit-aspect/moon/moon/hard/variant-C', 'authored/transit-return/chiron']) {
  test('paired titles survive CSV export, a second edit and approval for ' + contentKey, async () => {
    const source: any = { ...original.sections.packageRecord, contentKey, body: original.body };
    if (contentKey.includes('/transit-return/')) { delete source.body_they; delete source.body_you; }
    delete source.headline;
    const seed = { ...original, content_key: contentKey, sections: { packageRecord: source } };
    const store = await createApiStore([seed]);
    try {
      const exported = csvRecordForRow(seed);
      assert.equal(exported.title, seed.headline);
      assert.equal(exported.headline_they, '');
      const pair = { ...exported, title: 'I’m changing my mind.', headline_they: '{{Name}} is changing their mind.' };
      assert.deepEqual(csvChanges(seed, pair).map(change => change.path).sort(), ['headline', 'headline_they']);
      const first = await store.invoke('PATCH', { id: seed.id, expectedUpdatedAt: seed.updated_at, ...csvDraftPatch(seed, pair) });
      assert.equal(first.status, 200, JSON.stringify(first));
      const draft = first.payload.rows[0];
      assert.notEqual(draft.id, seed.id);
      const reopened = csvRecordForRow(draft);
      assert.equal(reopened.title, pair.title);
      assert.equal(reopened.headline_they, pair.headline_they);
      const legacy = { ...reopened };
      delete legacy.headline_they;
      assert.deepEqual(csvChanges(draft, legacy), []);
      const revised = { ...reopened, title: 'I want a different plan.', headline_they: '{{Name}} wants a different plan.' };
      const second = await store.invoke('PATCH', { id: draft.id, expectedUpdatedAt: draft.updated_at, ...csvDraftPatch(draft, revised) });
      assert.equal(second.status, 200, JSON.stringify(second));
      const edited = second.payload.rows[0];
      assert.equal(edited.sections.packageDraft.headline_they, revised.headline_they);
      assert.equal(edited.sections.packageDraft.headline, revised.title);
      assert.equal(edited.sections.packageRecord.headline_they, undefined);
      const approved = await store.invoke('PATCH', { id: edited.id, expectedUpdatedAt: edited.updated_at, ownerAction: 'approve-package-revision' });
      assert.equal(approved.status, 200, JSON.stringify(approved));
      const result = projectReaderRow(approved.payload.rows[0]).sections.packageRecord;
      assert.equal(result.headline, revised.title);
      assert.equal(result.headline_they, revised.headline_they);
      assert.equal(result.body, source.body);
      if (source.body_they) assert.equal(result.body_they, source.body_they);
    } finally { await store.close(); }
  });
}

test('a title-only proposal inherits both passages without filling an empty body mirror', async () => {
  const contentKey = key + '/aquarius/12/11';
  const seed = { ...original, status: 'DRAFT', lane: 'reference', review_state: 'needs-review', content_key: contentKey,
    sections: { packageRecord: { ...original.sections.packageRecord, contentKey, review_status: 'needs_review', body: '' } } };
  const store = await createApiStore([seed]);
  try {
    const pair = { headline: 'I want a different plan.', headline_they: '{{Name}} wants a different plan.' };
    const edit = await store.invoke('PATCH', { id: seed.id, expectedUpdatedAt: seed.updated_at,
      reviewStatus: 'needs_review', sections: { ...seed.sections, packageDraft: pair } });
    assert.equal(edit.status, 200, JSON.stringify(edit));
    const saved = edit.payload.rows[0];
    assert.equal(saved.status, 'DRAFT');
    assert.equal(saved.sections.packageRecord.body, '');
    const exported = csvRecordForRow(saved);
    assert.equal(exported.title, pair.headline);
    assert.equal(exported.headline_they, pair.headline_they);
    assert.equal(exported.body_you, seed.sections.packageRecord.body_you);
    assert.equal(exported.body_they, seed.sections.packageRecord.body_they);
  } finally { await store.close(); }
});
