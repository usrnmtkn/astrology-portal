import policyHistory from '../src/astro-writing/rhetoricalPatternHistory.cjs';
import {horoscopeProseInstructions} from '../src/astro-writing/horoscopeProseInstructions.mjs';
import {LEGACY_HOROSCOPE_RHETORICAL_REVIEW} from '../src/astro-writing/horoscopeRhetoricalReview.mjs';
import {assertHoroscopeRequestEvidence,horoscopeRequestMeaningPassages} from './assert-horoscope-request-evidence.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {store,installHoroscopeWriterFixture,invokeHoroscopeWritingWithReview as invokeHoroscopeWriting,writerFixture,fixtureMonthlySynthesis,fixtureMonthlyContext,seedLegacyMonthlyPlanFailure} from '../tests/helpers/sky-article-save-api.mts';
import {readerRouteResponse} from '../tests/helpers/content-reader-route.mjs';
import {horoscopeCivilWindow,prepareHoroscopeBrief} from '../api/_lib/horoscope-editions';
import {emptyHoroscopeEdition,validateHoroscopeEdition,horoscopeEditionBody,horoscopeEditionKey,horoscopeEditionAt,HOROSCOPE_SIGNS} from '../apps/web/src/content/horoscopeEditions.mjs';
import {defaultHoroscopeProfile,horoscopeEditorialPrompt} from '../src/astro-writing/horoscopeWritingProfiles.mjs';
import {prepareHoroscopeWriting,horoscopeWriterEngineFacts} from '../src/astro-writing/horoscopeWriting.mjs';
import {validateHoroscopeReading} from '../src/astro-writing/horoscopeValidation.mjs';
import {MONTHLY_HOROSCOPE_FORMAT,composeMonthlyHoroscopeDraft} from '../src/astro-writing/monthlyHoroscopeFormat.mjs';
import {getAstrodienstSky} from '../apps/web/src/services/ephemeris';
import {validateMonthlySynthesis,applyMonthlySynthesis,MONTHLY_SYNTHESIS_SLOT} from '../src/astro-writing/monthlyHoroscopeSynthesis.mjs';
import {loadMonthlyHoroscopeEvidence,MONTHLY_EVIDENCE_MANIFEST} from '../src/astro-writing/monthlyHoroscopeEvidence.mjs';

const packaged=new Set(fs.globSync(JSON.parse(fs.readFileSync('vercel.json','utf8')).functions['api/admin/horoscope-writing.ts'].includeFiles));
for(const source of ['src/astro-writing/horoscopeOverviewInput.mjs','src/astro-writing/monthlyHoroscopeFormat.mjs','src/astro-writing/monthlyHoroscopeGuidance.mjs','src/astro-writing/monthlyHoroscopeEvidence.mjs','src/astro-writing/horoscopeAspectClaims.mjs','packages/astro-knowledge/data/primitives/aspects.json','data/writing/seasonal-horoscope-units.json','data/writing/monthly-horoscope-units.json'])assert(packaged.has(source),source);
installHoroscopeWriterFixture();
const readSource=(path:string)=>fs.readFileSync(path,'utf8');
const [monthlySource]=loadMonthlyHoroscopeEvidence(readSource);
const monthlyArticle=readSource(monthlySource.sourcePath);
assert.equal(monthlySource.text,monthlyArticle.slice(0,monthlyArticle.indexOf('\n#### Key Dates')).trim(),'Complete monthly overview ends at the separate calendar, not inside the essay');
assert.equal(monthlySource.wordCount,764);
assert.throws(()=>loadMonthlyHoroscopeEvidence(path=>path===monthlySource.sourcePath?readSource(path)+' changed':readSource(path)),/integrity failed/);
assert.throws(()=>loadMonthlyHoroscopeEvidence(path=>{
 if(path!==MONTHLY_EVIDENCE_MANIFEST)return readSource(path);
 const shortened=JSON.parse(readSource(path));shortened.sources[0].overview.end-=100;
 return JSON.stringify(shortened);
}),/complete monthly owner passage changed/);
assert.deepEqual(horoscopeCivilWindow('monthly','2028-02-20','Australia/Sydney'),{start:'2028-02-01',end:'2028-03-01'});
assert.deepEqual(horoscopeCivilWindow('monthly','2026-12-31','UTC'),{start:'2026-12-01',end:'2027-01-01'});
const checkedAspects=new Set<string>();
for(const [date,timeZone,hours] of [['2028-02-20','UTC',696],['2026-03-10','America/New_York',743],['2026-04-10','Australia/Sydney',721]] as const){
 const packet=await prepareHoroscopeBrief(new URL(`http://localhost/?period=monthly&date=${date}&timeZone=${timeZone}`));
 assert.equal((Date.parse(packet.brief.window.endsAt)-Date.parse(packet.brief.window.startsAt))/3600000,hours);
 assert.equal(packet.brief.referenceDate,date.slice(0,7)+'-01');
 const aspects=packet.brief.events.filter((e:any)=>e.type==='aspect');assert(aspects.length,'Exact major aspects reach the monthly brief');
 for(const type of ['conjunction','sextile','square','trine','opposition']){
 const aspect=aspects.find((e:any)=>e.aspect===type) as any;if(!aspect)continue;checkedAspects.add(type);
 const sky=await getAstrodienstSky({label:'Fixture',latitude:0,longitude:0,timeZone},new Date(aspect.startsAt),{includeTransitWindows:false});
 const longitude=(planet:string)=>{const p=sky.positions.find(p=>p.planet===planet)!;return HOROSCOPE_SIGNS.indexOf(p.sign.toLowerCase())*30+p.degree;};
 const delta=Math.abs(longitude(aspect.planets[0])-longitude(aspect.planets[1]));
 const angle=Math.min(delta,360-delta),expected=({conjunction:0,sextile:60,square:90,trine:120,opposition:180} as any)[aspect.aspect];
 assert(Math.abs(angle-expected)<0.05,`${aspect.title}: ${angle} versus ${expected}`);
 }
}
assert.deepEqual([...checkedAspects].sort(),['conjunction','opposition','sextile','square','trine']);
const packet=await prepareHoroscopeBrief(new URL('http://localhost/?period=monthly&date=2026-10-16&timeZone=America/New_York'));
assert.equal(packet.brief.window.audience,'collective');
const edition=emptyHoroscopeEdition(packet.brief.window);assert.deepEqual(edition.passages.map(p=>p.sign),['overview']);
assert.throws(()=>validateHoroscopeEdition({...edition,passages:HOROSCOPE_SIGNS.map(sign=>({sign,headline:'',body:''}))}),/one shared overview/);
const profile=defaultHoroscopeProfile('monthly');profile.voiceGuidance+='\nPrivate fixture preference stays in the full prompt.';
let result=await store.invoke('POST',{profile,expectedUpdatedAt:null},'/api/admin/generated-content?writingProfiles=true');assert.equal(result.status,200,JSON.stringify(result.payload));
const savedProfile=result.payload.profile;
result=await store.invoke('POST',{contentKey:horoscopeEditionKey(edition.window),surface:'sky',mode:'article',eventType:'horoscope-edition',provider:'manual-admin',status:'DRAFT',lane:'serving',headline:'October overview fixture',body:horoscopeEditionBody(edition),sections:{horoscopeEdition:edition},facts:{horoscopeBrief:packet},sourceSnapshot:{studioWritingProfile:savedProfile}});
assert.equal(result.status,200,JSON.stringify(result.payload));let row=result.payload.rows[0];
const action=(action:string,extra:any={})=>invokeHoroscopeWriting({action,id:row.id,expectedUpdatedAt:row.updated_at,...extra});
const read=async(at='2026-10-16T12:00:00.000Z')=>{const response=await readerRouteResponse('/api/content-reader',{method:'POST',body:JSON.stringify({horoscope:{period:'monthly',at,timeZone:'America/New_York'}})});assert.equal(response.status,200);return response.json();};
assert.equal((await read()).rows.length,0);
assert.equal((await store.invoke('PATCH',{id:row.id,expectedUpdatedAt:row.updated_at,status:'LIVE'})).status,422);
const plan=await action('prepare');assert.equal(plan.status,200,JSON.stringify(plan.payload));assert.equal(plan.payload.plan.writerCalls,1);assert.equal(plan.payload.plan.synthesisCalls,1);assert.equal(plan.payload.plan.readings.length,1);
assert.equal(plan.payload.plan.readings[0].house,null);
assert.equal(writerFixture.calls,0);
assert.equal((await action('generate',{sign:'aries',approvedPlanHash:plan.payload.plan.planHash})).status,400);
const initialVersion=row.updated_at;
result=await action('generate',{sign:'overview',approvedPlanHash:plan.payload.plan.planHash});assert.equal(result.status,202,JSON.stringify(result.payload));row=result.payload.rows[0];
assert.equal(writerFixture.calls,1);
assert.equal((await invokeHoroscopeWriting({action:'generate',id:row.id,expectedUpdatedAt:initialVersion,sign:'overview',approvedPlanHash:plan.payload.plan.planHash})).status,409);
assert.equal((await action('generate',{sign:'overview',approvedPlanHash:plan.payload.plan.planHash})).status,409);
assert.equal(row.source_snapshot.horoscopeGeneration.active.phase,'synthesis');
const plannerRequest=writerFixture.requests.get(row.source_snapshot.horoscopeGeneration.active.responseId);
assert.deepEqual(plannerRequest.reasoning,{effort:'medium'});
assert.equal(plannerRequest.max_output_tokens,6000);
assert(plannerRequest.instructions.includes('Preserve that mechanism through the story.'));
assert(plannerRequest.instructions.startsWith('HOROSCOPE SYNTHESIS AUTHORITY'));assert(!plannerRequest.instructions.includes('SKY PLACEMENT ARTICLE SPINE'));
assert.deepEqual(plannerRequest.text.format.schema.required,['thesis','stories','readingMovement','endingChange']);
assert(!plannerRequest.text.format.schema.properties.body,'The synthesis cannot return prose');
result=await action('poll');assert.equal(result.status,202);row=result.payload.rows[0];
assert.equal(row.source_snapshot.horoscopeGeneration.active.state,'ready');
assert.equal(row.sections.horoscopeEdition.passages[0].body,'');
const synthesis=structuredClone(row.source_snapshot.horoscopeGeneration.active.synthesisReceipt);
await action('poll');assert.equal(writerFixture.calls,1,'Polling a ready synthesis must not charge for prose');
// Resume a saved monthly synthesis whose future prose request was frozen before the rule update.
const frozenMonthly=store.rows.get(row.id)!.source_snapshot.horoscopeGeneration.active;
const currentMonthlyInstructions=frozenMonthly.draftRequest.instructions;
assert.equal(currentMonthlyInstructions,horoscopeProseInstructions('monthly'));
frozenMonthly.reviewVersion=LEGACY_HOROSCOPE_RHETORICAL_REVIEW;
const legacyMonthlyInstructions=policyHistory.LEGACY_HOROSCOPE_WRITER_POLICY+'\n\nFrozen synthetic Monthly instructions.';
frozenMonthly.draftRequest.instructions=legacyMonthlyInstructions;
result=await action('continue');assert.equal(result.status,202);row=result.payload.rows[0];
assert.equal(writerFixture.calls,2);
assert.equal((await action('continue')).status,409,'A second continue cannot launch a duplicate prose request');
const request=writerFixture.requests.get(row.source_snapshot.horoscopeGeneration.active.responseId);
assert(request.instructions.startsWith(policyHistory.LEGACY_HOROSCOPE_WRITER_POLICY));
assert.equal(request.instructions,legacyMonthlyInstructions,'Resuming a prepared request keeps its exact original instructions');
assert(!request.instructions.includes('AVOID AI WRITING PATTERNS'));
assert.deepEqual(request.reasoning,{effort:'medium'},'Monthly prose must not inherit the general extra-high reasoning budget');
assert.equal(request.max_output_tokens,12000,'The response-limit repair does not raise the per-request output ceiling');
assert.equal(request.model,plannerRequest.model,'Planning and drafting keep the selected writer model');
assert.equal(request.input.split('tldr-horoscope-editions / edition-monthly').length,2);
assert(request.input.includes(synthesis.brief.thesis));
assert(!request.input.includes('[MONTHLY_SYNTHESIS_REQUIRED_BEFORE_DRAFT]'));

assert.deepEqual(request.text.format.schema.properties.headline.enum,['October 2026 Overview']);
assert.deepEqual(request.text.format.schema.required,['headline','tldr','body']);
assert.equal(row.source_snapshot.horoscopeGeneration.active.outputFormat,MONTHLY_HOROSCOPE_FORMAT);
assert(request.input.includes('Begin with a true TLDR'));
assert(request.input.includes('The opening TLDR gives the month’s meaning without calendar dates.'));
assert(request.input.includes('The TLDR comes before the dated forecast.'));
assert(profile.structure.includes('In the dated forecast after the TLDR, include the supplied month and day'));
const expectedMonthly=composeMonthlyHoroscopeDraft({headline:'October 2026 Overview',tldr:'You can read the complete monthly summary fixture.\n\nYour summary ends here.',body:'You can read the complete overview fixture opening.\n\nYour saved fixture ends here.'});
assert(request.input.includes(horoscopeEditorialPrompt(profile)));
assert.equal(request.input.split(horoscopeEditorialPrompt(profile)).length-1,1,'Saved editorial instructions reach the provider once');
assert(!request.input.includes('MONTHLY READING FORMAT\nBegin with a true TLDR'),'The output schema does not append another editorial overlay');
assert(request.input.includes('REVIEWED EDITORIAL SCOPE'));
assert(!request.input.includes('current-approved-argument-and-close'));
assert(!request.input.includes('meaningPlanHash'));
assert(!request.input.includes('permission earned by the passage'),'Monthly no longer inherits a permission ending from sign-reading scaffolding');
assert(!request.input.includes('BEGIN EXACT OCTOBER TLDR'),'Starter profiles never lock a historical summary');
assert(request.input.includes('Preserve meaning before changing expression.'));
assert(request.input.includes('Do not turn every development into a reason to reconsider an attachment.'));
assert(request.input.includes("Preserve each story's particular astrological cause and human consequence"));
assert(request.input.includes('a generic planning, productivity or relationship maxim cannot replace that meaning'));

assert(!/450[–-]700/.test(profile.structure),'Monthly depth must not be compressed to the old word-count target');
assert(currentMonthlyInstructions.startsWith('MONTHLY HOROSCOPE\n'));
assert(currentMonthlyInstructions.includes('Follow the profile\'s explicit primary reference before supporting examples'));
assert(!request.input.includes('retain their primary voice role'));
assert(!currentMonthlyInstructions.includes('a useful next move'));
for(const unrelated of ['SKY PLACEMENT ARTICLE SPINE','SPINE QUALITY GATES','NEGATION-PIVOT CAP','at least two short imperatives','4-12 word sentences']) {
 assert(!currentMonthlyInstructions.includes(unrelated),`A horoscope must not receive the conflicting general article rule: ${unrelated}`);
}
for(const boundary of ['Only the supplied calculations and governed meaning','Keep grammar, clear references','Preserve complete sources, corrections, identities','one shared calendar-month overview, without a personal rising sign or houses','A sign is not its associated house'])assert(currentMonthlyInstructions.includes(boundary),boundary);
assertHoroscopeRequestEvidence(request.input);
const essays=JSON.parse(request.input.match(/COMPLETE OWNER COLLECTIVE ESSAYS — PRIMARY PROSE EVIDENCE\n([^\n]+)\n\n/)[1]);
assert.equal(essays.length,4);
for(const season of ['pisces','gemini','virgo'])assert(essays.some((essay:any)=>essay.id===`owner-seasonal:${season}-season-2025:overview`),'Designated primary essays remain complete primary evidence');
assert(essays.some((essay:any)=>essay.id==='owner-monthly-register:monthly-overview-june-2025'),'A same-format owner monthly overview must reach the writer as primary prose evidence');
for(const essay of essays){
 const source=fs.readFileSync(essay.sourcePath,'utf8');
 assert(packaged.has(essay.sourcePath),'Complete overview source is packaged');
 assert.equal(essay.text,source.slice(essay.provenance.start,essay.provenance.end));
 assert.equal(essay.sourceRecordSha256,createHash('sha256').update(essay.text).digest('hex'));
 assert.equal(essay.horoscopeAudienceSign,'overview');assert.equal(essay.factUseAuthorized,false);
 assert.equal(request.input.split(JSON.stringify(essay.text).slice(1,-1)).length-1,1,'The complete primary essay must be supplied once, without compression');
}
const supporting=JSON.parse(request.input.match(/SUPPORTING OWNER PASSAGES\n([^\n]+)\n\n/)[1]);
const completePassages=new Map([...essays,...supporting,...horoscopeRequestMeaningPassages(request.input)].map((p:any)=>[p.id,p]));
const shared=JSON.parse(request.input.match(/SHARED FIVE-ROLE EVIDENCE\n([^\n]+)\n\n/)[1]);
const relevant=JSON.parse(request.input.match(/RELEVANT OWNER PASSAGES\n([^\n]+)\n\n/)[1]);
assert.deepEqual(Object.keys(shared.roles).sort(),['argument','meaning','phrase','register','scene']);
for(const entry of [...shared.entries,...Object.values(shared.roles).flat(),...relevant] as any[]){
 if(entry.completePassageRef)assert(completePassages.has(entry.completePassageRef),'Every role reference resolves to a complete passage in this request');
}
for(const passage of supporting)assert.equal(request.input.split(JSON.stringify(passage.text).slice(1,-1)).length-1,1,'Supporting passage remains exact and unduplicated');
const registerEntries=shared.entries.filter((e:any)=>e.role==='register'&&e.completePassageRef);
assert(registerEntries.length>=3);assert(registerEntries.every((e:any)=>!Object.hasOwn(e,'text')));
const facts=JSON.parse(request.input.match(/CALCULATED FACTS\n([^\n]+)\n\n/)[1]);assert.equal(facts.window.audience,'collective');assert(!facts.house&&!facts.risingSign&&!facts.signs);
// The old writer must still receive its originally authorized independent check.
writerFixture.pendingPolls=1;result=await action('poll');assert.equal(result.status,202);row=result.payload.rows[0];
result=await action('poll');assert.equal(result.status,200,JSON.stringify(result.payload));row=result.payload.rows[0];
assert.equal(row.source_snapshot.horoscopeGeneration.readings.overview.rhetoricalReview.version,LEGACY_HOROSCOPE_RHETORICAL_REVIEW);
assert.equal(writerFixture.calls,2);assert.equal(row.status,'DRAFT');assert.equal(row.sections.horoscopeEdition.passages[0].headline,'October 2026 Overview');
assert.equal(row.source_snapshot.horoscopeGeneration.readings.overview.ownerApproved,false);
assert.equal(row.source_snapshot.horoscopeGeneration.readings.overview.outputFormat,MONTHLY_HOROSCOPE_FORMAT);
assert.equal(row.sections.horoscopeEdition.passages[0].body,expectedMonthly.body);
assert.equal(row.body,horoscopeEditionBody(row.sections.horoscopeEdition));
assert.equal((await read()).rows.length,0);
result=await store.invoke('PATCH',{id:row.id,expectedUpdatedAt:row.updated_at,status:'LIVE'});assert.equal(result.status,200,JSON.stringify(result.payload));row=result.payload.rows[0];
const published=await read();assert.equal(published.rows.length,1);assert(!JSON.stringify(published).includes(synthesis.brief.thesis));assert(!JSON.stringify(published).includes('synthesisReceipt'));assert(!JSON.stringify(published).includes('draftRequest'));assert(!JSON.stringify(published).includes('Private fixture preference'));assert(!JSON.stringify(published).includes('horoscopeBrief'));
assert.equal(horoscopeEditionAt(published.rows,'monthly','2026-10-16T12:00:00.000Z','America/New_York')?.passages[0].body,row.sections.horoscopeEdition.passages[0].body);
assert.equal((await read(packet.brief.window.endsAt)).rows.length,0);
// New seasons include a shared introduction; old saved seasons retain twelve units.
const seasonalPacket=await prepareHoroscopeBrief(new URL('http://localhost/?period=seasonal&date=2026-10-01&timeZone=America/New_York'));
const season=emptyHoroscopeEdition(seasonalPacket.brief.window);assert.equal(season.passages.length,13);assert.equal(season.passages[0].sign,'overview');
const seasonal=prepareHoroscopeWriting({sections:{horoscopeEdition:season},facts:{horoscopeBrief:seasonalPacket},source_snapshot:{}});
assert.equal(seasonal.entries[0].seasonalMeaning.seasonSign,'libra');assert.equal(seasonal.entries[0].seasonalMeaning.sources.length,2);assert(!seasonal.entries[0].seasonalMeaning.areas);
assert.equal(seasonal.entries[1].seasonalMeaning.risingSign,'aries');
const legacy={...season,passages:season.passages.slice(1)};assert.equal(validateHoroscopeEdition(legacy).passages.length,12);
const issues=(body:string)=>validateHoroscopeReading({sign:'overview',headline:'October 2026 Overview',body},packet.brief).violations.filter((v:any)=>v.category==='horoscope_fact_boundary');
assert(issues('You can notice the Sun in Libra in your seventh house.').length);
const aspect=packet.brief.events.find((e:any)=>e.type==='aspect'&&e.aspect==='opposition') as any;assert(aspect);
const localDate=new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',timeZone:packet.brief.window.timeZone}).format(new Date(aspect.startsAt));
assert.deepEqual(issues(`You can reconsider a commitment as ${aspect.planets[0]} opposes ${aspect.planets[1]} on ${localDate}.`),[]);
assert(issues(`You can reconsider a commitment as ${aspect.planets[0]} opposes ${aspect.planets[1]} on October 31.`).length);
for(const claim of [
 `${aspect.planets[0]} in ${aspect.fromSign} opposes ${aspect.planets[1]} in ${aspect.toSign}`,
 `the opposition between ${aspect.planets[0]} and ${aspect.planets[1]}`,
 `${aspect.planets[0]}–${aspect.planets[1]} opposition`,
 `${aspect.planets[0]} and ${aspect.planets[1]} opposition`
]){
 assert.deepEqual(issues(`You can reconsider a commitment around ${claim} on ${localDate}.`),[],claim);
 assert(issues(`You can reconsider a commitment around ${claim} on October 31.`).length,claim);
}

// Rejection preserves the exact published prose in history and clears only the draft.
result=await store.invoke('PATCH',{id:row.id,expectedUpdatedAt:row.updated_at,status:'DRAFT'});assert.equal(result.status,200);row=result.payload.rows[0];
const previous=row.sections.horoscopeEdition.passages[0].body;
result=await action('reject',{sign:'all'});assert.equal(result.status,200,JSON.stringify(result.payload));row=result.payload.rows[0];
assert.equal(row.sections.horoscopeEdition.passages[0].body,'');assert.equal(row.source_snapshot.horoscopeGeneration.rejections[0].passages[0].body,previous);assert.equal(writerFixture.calls,2);
console.log('PASS monthly overview: local month/DST/leap boundaries, Swiss aspect exactness, complete owner essays, one saved synthesis then one durable prose call, recovery, owner publication, public privacy, rejection and legacy seasons.');

const providerResult=(draft:any)=>({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(draft)}]}]});
const reset=async()=>{const r=await action('reject',{sign:'all'});assert.equal(r.status,200,JSON.stringify(r.payload));row=r.payload.rows[0];};
const start=async()=>{const p=await action('prepare');assert.equal(p.status,200);row=p.payload.rows[0];let r=await action('generate',{sign:'overview',approvedPlanHash:p.payload.plan.planHash});row=r.payload.rows[0];if(row.source_snapshot.horoscopeGeneration.active.state!=='ready'){r=await action('poll');assert.equal(r.status,202);row=r.payload.rows[0];}r=await action('continue');row=r.payload.rows[0];return r;};
const good={headline:'October 2026 Overview',tldr:'A complete summary opening.\n\nA complete summary ending.',body:'The complete dated forecast opening.\n\nThe complete dated forecast ending.'};
for(const invalid of [{headline:good.headline,body:good.body},{...good,tldr:' '},{...good,tldr:'x'.repeat(20000)}]){
 assert.equal((await start()).status,202);
 const calls=writerFixture.calls;
 writerFixture.nextResult=providerResult(invalid);
 const failure=await action('poll');assert.equal(failure.status,422,failure.payload.error);row=failure.payload.rows[0];
 assert.equal(row.source_snapshot.horoscopeGeneration.lastError.code,'invalid_reading');
 assert.equal(row.sections.horoscopeEdition.passages[0].body,'');
 assert.equal(writerFixture.calls,calls,'Malformed output never launches an automatic paid retry');
}
const syncPlan=await action('prepare');row=syncPlan.payload.rows[0];result=await action('generate',{sign:'overview',approvedPlanHash:syncPlan.payload.plan.planHash});row=result.payload.rows[0];if(row.source_snapshot.horoscopeGeneration.active.state!=='ready'){result=await action('poll');row=result.payload.rows[0];}
writerFixture.startResult=providerResult(good);
result=await action('continue');row=result.payload.rows[0];
assert.equal(result.status,200,'A synchronous monthly completion uses the same composition as a polled response');
assert.equal(row.sections.horoscopeEdition.passages[0].body,composeMonthlyHoroscopeDraft(good).body);
assert.equal(row.source_snapshot.horoscopeGeneration.readings.overview.outputFormat,MONTHLY_HOROSCOPE_FORMAT);
await reset();
assert.equal((await start()).status,202);
// Reproduce an operation dispatched before v13. Do not demand a new field from
// a request already stored with the old two-field provider schema.
const legacyOperation=store.rows.get(row.id)!.source_snapshot.horoscopeGeneration.active;
delete legacyOperation.outputFormat;delete legacyOperation.workflow;
const legacyDraft={headline:good.headline,body:'An older complete monthly opening.\n\nIts exact ending.'};
writerFixture.nextResult=providerResult(legacyDraft);
const callsBeforeRecovery=writerFixture.calls;
result=await action('poll');assert.equal(result.status,200,JSON.stringify(result.payload));row=result.payload.rows[0];
assert.equal(row.sections.horoscopeEdition.passages[0].body,legacyDraft.body);
assert.equal(writerFixture.calls,callsBeforeRecovery);
console.log('PASS monthly TLDR: required provider field, exact summary-before-forecast preservation, one-call sync/poll parity, missing-field recovery and legacy response compatibility.');

// A deployment can change the instruction version while a paid v1 planner is
// still running. Retrieve it, then continue its exact saved prose request.
await reset();
const oldPlan=await action('prepare');row=oldPlan.payload.rows[0];
result=await action('generate',{sign:'overview',approvedPlanHash:oldPlan.payload.plan.planHash});row=result.payload.rows[0];
const oldOperation=store.rows.get(row.id)!.source_snapshot.horoscopeGeneration.active;
oldOperation.workflow='monthly-synthesis/v1';oldOperation.outputFormat='monthly-synthesis/v1';
oldOperation.receipt.version='horoscope-writer/v16';
oldOperation.draftConfig.reasoningEffort='low';
oldOperation.draftRequest.instructions+='\nSynthetic stored v1 instruction.';
const oldDraft=structuredClone(oldOperation.draftRequest),oldCalls=writerFixture.calls;
writerFixture.nextResult=providerResult(fixtureMonthlySynthesis(oldOperation.synthesisFacts));
result=await action('poll');assert.equal(result.status,202,JSON.stringify(result.payload));row=result.payload.rows[0];
assert.equal(row.source_snapshot.horoscopeGeneration.active.synthesisReceipt.version,'monthly-synthesis/v1');
assert.equal(writerFixture.calls,oldCalls);
result=await action('continue');assert.equal(result.status,202,JSON.stringify(result.payload));row=result.payload.rows[0];
const resumedRequest=writerFixture.requests.get(row.source_snapshot.horoscopeGeneration.active.responseId);
assert.equal(resumedRequest.instructions,oldDraft.instructions);
assert.deepEqual(resumedRequest.reasoning,{effort:'low'});
assert.deepEqual(resumedRequest.text.format.schema,oldDraft.schema);
assert.equal(writerFixture.calls,oldCalls+1,'Only the explicitly continued prose request starts');
// If that old prose fails, a new v2 run must not reuse its v1 synthesis.
writerFixture.nextResult={status:'incomplete',incomplete_details:{reason:'max_output_tokens'},output:[]};
result=await action('poll');assert.equal(result.status,422);row=result.payload.rows[0];
assert.equal(row.source_snapshot.horoscopeGeneration.lastError.operation.synthesisReceipt.version,'monthly-synthesis/v1');
const newPlan=await action('prepare');row=newPlan.payload.rows[0];
result=await action('generate',{sign:'overview',approvedPlanHash:newPlan.payload.plan.planHash});assert.equal(result.status,202);row=result.payload.rows[0];
assert.equal(row.source_snapshot.horoscopeGeneration.active.workflow,'monthly-synthesis/v2');
assert.equal(row.source_snapshot.horoscopeGeneration.active.synthesisReceipt,null);
assert.equal(writerFixture.calls,oldCalls+2,'A newly approved v2 run plans again instead of reusing a v1 brief');
result=await action('poll');assert.equal(result.status,202);row=result.payload.rows[0];
result=await action('continue');assert.equal(result.status,202);row=result.payload.rows[0];
// v1 prose already in flight at deploy time must also finish unchanged.
store.rows.get(row.id)!.source_snapshot.horoscopeGeneration.active.workflow='monthly-synthesis/v1';
const completionCalls=writerFixture.calls;
writerFixture.nextResult=providerResult(good);
result=await action('poll');assert.equal(result.status,200,JSON.stringify(result.payload));row=result.payload.rows[0];
assert.equal(row.sections.horoscopeEdition.passages[0].body,composeMonthlyHoroscopeDraft(good).body);
assert.equal(writerFixture.calls,completionCalls);
console.log('PASS monthly version transition: v1 planner/prose recovery, saved settings preserved, no automatic dispatch and no v1 synthesis reuse in a new v2 run.');

// Planning failure never reaches prose. Recovery uses exact saved facts and IDs.
await reset();
let planning=await action('prepare');row=planning.payload.rows[0];
let before=writerFixture.calls;
result=await action('generate',{sign:'overview',approvedPlanHash:planning.payload.plan.planHash});row=result.payload.rows[0];
let activePlan=row.source_snapshot.horoscopeGeneration.active;
const invalidPlan=fixtureMonthlySynthesis(activePlan.synthesisFacts);
invalidPlan.stories[0].development[0].factId='not-a-calculated-event';
writerFixture.nextResult=providerResult(invalidPlan);
result=await action('poll');assert.equal(result.status,422);row=result.payload.rows[0];
assert.equal(row.source_snapshot.horoscopeGeneration.lastError.code,'invalid_synthesis');
assert.equal(row.source_snapshot.horoscopeGeneration.lastError.diagnostic.validationCode,'unknown_fact');
assert.equal(writerFixture.calls,before+1);assert.equal(row.sections.horoscopeEdition.passages[0].body,'');
assert.equal((await action('continue')).status,409);
// A real production failure grouped Mercury's station with the Mercury–Mars
// story. Validate related context without relabeling the station as Mars.
const contextPlan=fixtureMonthlyContext(activePlan.synthesisFacts);
assert.deepEqual(validateMonthlySynthesis(contextPlan,activePlan.synthesisFacts),contextPlan);
const hydrated=JSON.parse(applyMonthlySynthesis(MONTHLY_SYNTHESIS_SLOT,contextPlan,activePlan.synthesisFacts));
const contextTurn=hydrated.stories.find((s:any)=>s.planet==='mars').development.at(-1);
assert.equal(contextTurn.role,'related-participant-context');assert.equal(contextTurn.fact.planet,'mercury');
for(const [kind,edit] of [
 ['unknown_fact',(p:any)=>{p.stories[0].development.at(-1).factId='invented-event';}],
 ['duplicate_fact',(p:any)=>{p.stories[0].development.push(p.stories[0].development[0]);}],
 ['insufficient_direct_developments',(p:any)=>{p.stories[0].development.splice(0,1);}],
 ['unrelated_context',(p:any)=>{p.stories[0].development.at(-1).factId=Object.values(activePlan.synthesisFacts.factsById).find((f:any)=>f.planet==='moon').id;}]
] as const){const invalid=structuredClone(contextPlan);edit(invalid);assert.throws(()=>validateMonthlySynthesis(invalid,activePlan.synthesisFacts),(e:any)=>e.code===kind,kind);}
// Still-invalid saved output cannot turn a progress check into a retry or write.
writerFixture.nextResult=providerResult(invalidPlan);const invalidVersion=row.updated_at;
result=await action('poll');assert.equal(result.status,422);assert.equal(result.payload.rows[0].updated_at,invalidVersion);
assert.equal(writerFixture.calls,before+1);

planning=await action('prepare');row=planning.payload.rows[0];
result=await action('generate',{sign:'overview',approvedPlanHash:planning.payload.plan.planHash});row=result.payload.rows[0];
row=seedLegacyMonthlyPlanFailure(row.id);before=writerFixture.calls;
const history=structuredClone(row.source_snapshot.horoscopeGeneration.failures);
const recoveryOperation=row.source_snapshot.horoscopeGeneration.lastError.operation;
const savedOutlines=structuredClone(store.rows.get(row.id)!.source_snapshot.horoscopeOutlines);
store.rows.get(row.id)!.source_snapshot.horoscopeOutlines={overview:'A changed owner outline must not resume the old plan.'};
const pollsBeforeChangedPlan=writerFixture.polls;
result=await action('poll');assert.equal(result.status,409);assert.equal(writerFixture.polls,pollsBeforeChangedPlan);
assert.equal(store.rows.get(row.id)!.source_snapshot.horoscopeGeneration.active,null);
store.rows.get(row.id)!.source_snapshot.horoscopeOutlines=savedOutlines;
result=await action('poll');assert.equal(result.status,202,JSON.stringify(result.payload));row=result.payload.rows[0];
assert.equal(row.source_snapshot.horoscopeGeneration.active.state,'ready');
assert.equal(row.source_snapshot.horoscopeGeneration.active.responseId,recoveryOperation.responseId);
assert.deepEqual(row.source_snapshot.horoscopeGeneration.active.synthesisReceipt.brief,contextPlan);
assert.deepEqual(row.source_snapshot.horoscopeGeneration.failures,history);
assert.equal(row.source_snapshot.horoscopeGeneration.lastError,null);
assert.equal(row.sections.horoscopeEdition.passages[0].body,'');assert.equal(writerFixture.calls,before);
await action('poll');assert.equal(writerFixture.calls,before);
result=await action('continue');row=result.payload.rows[0];assert.equal(writerFixture.calls,before+1);
result=await action('poll');row=result.payload.rows[0];assert.equal(result.status,200);
await reset();
// Ready synthesis survives checking/reopening. Simultaneous continue attempts
// cannot both reserve a prose call, and a failed draft retries only that stage.
planning=await action('prepare');row=planning.payload.rows[0];
result=await action('generate',{sign:'overview',approvedPlanHash:planning.payload.plan.planHash});row=result.payload.rows[0];
result=await action('poll');row=result.payload.rows[0];
const readyVersion=row.updated_at,readySynthesis=structuredClone(row.source_snapshot.horoscopeGeneration.active.synthesisReceipt);
// A deployment must not rewrite an already reserved operation's settings.
store.rows.get(row.id)!.source_snapshot.horoscopeGeneration.active.draftConfig.reasoningEffort='xhigh';
before=writerFixture.calls;
await action('poll');assert.equal(writerFixture.calls,before);
const concurrent=await Promise.all([action('continue'),action('continue')]);
assert.deepEqual(concurrent.map(r=>r.status).sort(),[202,409]);
row=concurrent.find(r=>r.status===202)!.payload.rows[0];assert.equal(writerFixture.calls,before+1);
assert.equal(writerFixture.requests.get(row.source_snapshot.horoscopeGeneration.active.responseId).reasoning.effort,'xhigh');
assert.equal((await invokeHoroscopeWriting({action:'continue',id:row.id,expectedUpdatedAt:readyVersion})).status,409);
writerFixture.nextResult={status:'incomplete',incomplete_details:{reason:'max_output_tokens'},usage:{input_tokens:50000,output_tokens:12000,output_tokens_details:{reasoning_tokens:11302}},output:[{type:'message',content:[{type:'output_text',text:'{"headline":"Incomplete fixture'}]}]};
result=await action('poll');assert.equal(result.status,422);row=result.payload.rows[0];
const outputFailure=structuredClone(row.source_snapshot.horoscopeGeneration.lastError);
assert.equal(outputFailure.code,'output_limit');assert.equal(outputFailure.diagnostic.usage.reasoningTokens,11302);
assert.equal(row.sections.horoscopeEdition.passages[0].body,'','A truncated response is never saved as a complete reading');
before=writerFixture.calls;
result=await action('poll');assert.equal(result.status,200);row=result.payload.rows[0];
assert.equal(writerFixture.calls,before,'Checking the output-limit failure never starts a billed retry');
planning=await action('prepare');row=planning.payload.rows[0];
before=writerFixture.calls;
result=await action('generate',{sign:'overview',approvedPlanHash:planning.payload.plan.planHash});assert.equal(result.status,202);row=result.payload.rows[0];
assert.equal(writerFixture.calls,before,'A valid saved synthesis is not billed again');
assert.deepEqual(row.source_snapshot.horoscopeGeneration.active.synthesisReceipt,readySynthesis);
result=await action('continue');row=result.payload.rows[0];
assert.equal(writerFixture.requests.get(row.source_snapshot.horoscopeGeneration.active.responseId).reasoning.effort,'medium','An explicit retry uses the corrected draft effort');
assert.deepEqual(row.source_snapshot.horoscopeGeneration.failures.at(-1),outputFailure,'Retry preserves the failed attempt and diagnostic');
result=await action('poll');assert.equal(result.status,200);row=result.payload.rows[0];
assert.equal(writerFixture.calls,before+1);
assert.deepEqual(row.source_snapshot.horoscopeGeneration.readings.overview.synthesis,readySynthesis);
assert(!row.body.includes(readySynthesis.brief.thesis));
assert(!JSON.stringify((await read())).includes('synthesisReceipt'));
console.log('PASS monthly synthesis: invalid facts stop before prose, read-only progress, concurrent continuation, version conflicts, one-stage retry, private saved plan.');

// A changed editorial profile cannot reuse an earlier plan, and an ambiguous
// dispatch stays reserved rather than starting an automatic second request.
await reset();planning=await action('prepare');row=planning.payload.rows[0];
result=await action('generate',{sign:'overview',approvedPlanHash:planning.payload.plan.planHash});row=result.payload.rows[0];
result=await action('poll');row=result.payload.rows[0];result=await action('continue');row=result.payload.rows[0];
writerFixture.terminalNext=true;result=await action('poll');row=result.payload.rows[0];
const profiles=await store.invoke('GET',null,'/api/admin/generated-content?writingProfiles=true');
const currentProfile=profiles.payload.profiles.find((p:any)=>p.profile.period==='monthly');
assert.equal((await store.invoke('POST',{profile:{...currentProfile.profile,voiceGuidance:currentProfile.profile.voiceGuidance+' Changed fixture direction.'},expectedUpdatedAt:currentProfile.updatedAt},'/api/admin/generated-content?writingProfiles=true')).status,200);
planning=await action('prepare');row=planning.payload.rows[0];before=writerFixture.calls;
writerFixture.unknownNext=true;
result=await action('generate',{sign:'overview',approvedPlanHash:planning.payload.plan.planHash});assert.equal(result.status,500);
row=structuredClone(store.rows.get(row.id));
assert.equal(row.source_snapshot.horoscopeGeneration.active.phase,'synthesis');
assert.equal(row.source_snapshot.horoscopeGeneration.active.synthesisReceipt,null);
assert.equal(writerFixture.calls,before+1);
assert.equal((await action('generate',{sign:'overview',approvedPlanHash:planning.payload.plan.planHash})).status,409);
assert.equal((await action('poll')).status,409);assert.equal(writerFixture.calls,before+1);
console.log('PASS monthly synthesis: changed instructions invalidate saved planning; ambiguous dispatch stays reserved with no automatic re-charge.');

// A new month has one collective essay and twelve independent sign readings.
const fullPacket=await prepareHoroscopeBrief(new URL('http://localhost/?period=monthly&monthlySigns=true&date=2026-12-15&timeZone=America/New_York'));
const full=emptyHoroscopeEdition(fullPacket.brief.window);
const units=['overview',...HOROSCOPE_SIGNS];
assert.deepEqual(full.passages.map(p=>p.sign),units);
assert.throws(()=>validateHoroscopeEdition({...full,passages:full.passages.slice(1)}),/overview and all twelve/);
assert.throws(()=>validateHoroscopeEdition({...full,passages:[full.passages[0],...full.passages.slice(0,-1)]}),/one headline/);
assert.throws(()=>validateHoroscopeEdition({...full,window:{...full.window,audience:'collective'}}),/one shared overview/);
assert.throws(()=>validateHoroscopeEdition(full,true),/Finish every reading/);
result=await store.invoke('POST',{contentKey:horoscopeEditionKey(full.window),surface:'sky',mode:'article',eventType:'horoscope-edition',provider:'manual-admin',status:'DRAFT',lane:'serving',headline:'December complete fixture',body:horoscopeEditionBody(full),sections:{horoscopeEdition:full},facts:{horoscopeBrief:fullPacket},sourceSnapshot:{}});
assert.equal(result.status,200);row=result.payload.rows[0];
const fullPrepared=prepareHoroscopeWriting(row);
assert.deepEqual(fullPrepared.entries.map(e=>e.sign),units);
assert.deepEqual(fullPrepared.entries.slice(1).map(e=>e.traditionalRuler),['mars','venus','mercury','moon','sun','mercury','venus','mars','jupiter','saturn','saturn','jupiter']);
for(const entry of fullPrepared.entries){
 const facts=horoscopeWriterEngineFacts(fullPrepared,entry);
 assert.equal(facts.window.audience,entry.sign==='overview'?'collective':'rising');
 assert.deepEqual(facts.signs.map(s=>s.sign),entry.sign==='overview'?[]:[entry.sign]);
 if(entry.sign!=='overview')assert(entry.ownerContext.primaryRegisterPassages.some(p=>p.id.includes('owner-monthly')&&p.id.endsWith(':'+entry.sign)));
}
const initialCalls=writerFixture.calls,initialReviews=writerFixture.reviewCalls;
const completeAction=async(name:string,options:any={})=>{
 const response=await action(name,options);
 assert([200,202].includes(response.status),name+' returned '+response.status);
 row=response.payload.rows?.[0]??row;return response.payload;
};
const fullPlan=(await completeAction('prepare')).plan;
assert.deepEqual([fullPlan.writerCalls,fullPlan.reviewCalls,fullPlan.synthesisCalls,fullPlan.maximumPaidCalls],[13,13,1,27]);
const exportedMonth=(await completeAction('export')).writingExport;
assert.equal(exportedMonth.requestCount,13);
assert(Buffer.byteLength(JSON.stringify(exportedMonth))<4_500_000);
for(const unit of exportedMonth.units.slice(1)){
 const request=exportedMonth.text.slice(unit.start,unit.end);
 assert(request.includes('MONTHLY RISING-SIGN SCOPE')&&request.includes('edition-monthly-sign'));
 assert(/House [0-9]+ ·/.test(request)&&!request.includes('one shared calendar-month overview'));
}
assert.equal(writerFixture.calls,initialCalls);
for(const [i,sign] of units.entries()){
 await completeAction('generate',{sign,approvedPlanHash:fullPlan.planHash});
 if(i===0)assert(writerFixture.requests.get(row.source_snapshot.horoscopeGeneration.active.responseId).input.includes('"audience":"collective"'));
 for(let attempt=0;attempt<6&&row.source_snapshot.horoscopeGeneration?.active;attempt++)await completeAction(row.source_snapshot.horoscopeGeneration.active.state==='ready'?'continue':'poll');
 assert.deepEqual(row.sections.horoscopeEdition.passages.filter((p:any)=>p.body).map((p:any)=>p.sign),units.slice(0,i+1));
}
assert.equal(writerFixture.calls-initialCalls,14);
assert.equal(writerFixture.reviewCalls-initialReviews,13);
const completed=validateHoroscopeEdition(row.sections.horoscopeEdition,true);
assert(completed.passages[0].body.includes('**TLDR**'));
for(const p of completed.passages.slice(1))assert(p.body.includes(p.sign)&&!p.body.includes('**TLDR**'));
console.log('PASS monthly signs: scoped Satori sources, one synthesis, twelve independent houses and rulers, and thirteen reviewed passages.');
