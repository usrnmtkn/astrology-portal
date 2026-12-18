import assert from 'node:assert/strict';
import {GHOSTWRITING_SKILL_INSTRUCTIONS} from '../src/astro-writing/ghostwritingSkill.mjs';
import {Readable} from 'node:stream';
import {store} from '../tests/helpers/sky-article-save-api.mts';
import handler from '../api/admin/calendar-daily-writing';
import publication from '../api/admin/content-publication';
import {dailyFacts,dailySynthesisPlan,digest,PROFILE_FIELDS} from '../api/_lib/calendar-daily-writing';
import responses from '../src/astro-writing/openAIResponses.cjs';
import {calendarDailyReviewDraft} from '../api/_lib/calendar-daily-review';
import {calendarPassageKey,calendarPassageRecord} from '../src/shared/features/calendar/calendarPassageTemplates';
const storageFetch=globalThis.fetch;
let calls=0,polls=0,unknown=false,failed=false,request:any;
const candidate='  Synthetic untouched first-pass paragraph.\n';
globalThis.fetch=async(input:any,options:any={})=>{
  const url=new URL(String(input));
  if(url.origin==='https://api.openai.com'){
    if(options.method==='POST'){calls++;request=JSON.parse(options.body);if(unknown)throw new Error('Synthetic unknown outcome');return Response.json({id:`resp_daily_${calls}`,status:'queued'});}
    polls++;return Response.json({id:url.pathname.split('/').at(-1),status:failed?'incomplete':'completed',usage:{input_tokens:10,output_tokens:20},output:[{type:'message',content:[{type:'output_text',text:candidate}]}]});
  }
  return storageFetch(input,options);
};
process.env.OPENAI_API_KEY='synthetic-only';
process.env.STUDIO_UUID_IDS='1';
async function invoke(body:any,secret='calendar-api-fixture',endpoint=handler){
  const req:any=Readable.from([JSON.stringify(body)]);req.method='POST';req.url='/api/admin/calendar-daily-writing';req.headers={'x-content-generation-secret':secret};
  const res:any={statusCode:200,setHeader(){},end(raw:string){this.payload=JSON.parse(raw);}};await endpoint(req,res);return{status:res.statusCode,...res.payload};
}
const selection={date:'2026-10-07',timeZone:'America/New_York'};
assert.equal((await invoke({action:'load',...selection},'wrong')).status,401);
const initial=await invoke({action:'load',...selection});assert.equal(initial.status,200);assert.equal(initial.row,null);
const profile=Object.fromEntries(PROFILE_FIELDS.map(k=>[k,`Synthetic ${k} full reference marker.`]));
let profileRow=(await invoke({action:'save-profile',profile,expectedUpdatedAt:null})).profileRow;
assert.equal((await invoke({action:'save-profile',profile,expectedUpdatedAt:null})).status,409);
const workspace={thought:'Synthetic limited concern and mechanism.',exclusions:'Synthetic excluded framing.'};
let row=(await invoke({action:'save',...selection,workspace,expectedUpdatedAt:null})).row;
assert(row);assert.equal(row.body,'');assert.equal(row.status,'DRAFT');assert.equal(row.lane,'reference');
assert.equal((await invoke({action:'save',...selection,workspace,expectedUpdatedAt:null})).status,409);
for(const date of ['2026-02-30','2026-13-01'])assert.equal((await invoke({action:'load',...selection,date})).status,400);
assert.equal((await invoke({action:'load',...selection,timeZone:'invalid'})).status,400);
for(const action of ['publish','retire'])assert.equal((await invoke({action,id:row.id,contentKey:row.content_key,expectedUpdatedAt:row.updated_at},'calendar-api-fixture',publication)).status,400);
assert.equal((await store.invoke('PATCH',{id:row.id,status:'LIVE'})).status,400);
const call=(action:string,extra:any={})=>invoke({action,...selection,expectedUpdatedAt:row.updated_at,...extra});
let prep=(await call('prepare')).prepared;
assert(prep.request.input.includes('APPROVED THOUGHT\n\n'+workspace.thought));
assert(!prep.request.input.includes('DAILY SYNTHESIS PLAN'));
const exportBefore=JSON.stringify([...store.rows]);
const exported=await call('export');assert.equal(exported.status,200,JSON.stringify(exported));
assert(exported.writingExport.text.includes(prep.instructions));assert(exported.writingExport.text.includes(prep.request.input));
assert.equal(exported.writingExport.providerCalls,0);assert.equal(exported.writingExport.published,false);
assert.equal(JSON.stringify([...store.rows]),exportBefore,'Copying the Daily input cannot reserve a writer or save content');
assert.equal((await invoke({action:'export',...selection,expectedUpdatedAt:row.updated_at},'wrong')).status,401);
assert.equal((await invoke({action:'export',...selection,expectedUpdatedAt:'stale'})).status,409);
assert.equal(prep.facts.mainSign,'Virgo');assert.equal(prep.facts.transition,null);assert.equal(prep.facts.signs[0].hours,24);
assert.equal(calls,0);
assert.equal((await call('generate',{requestHash:prep.requestHash})).status,409);
assert.equal((await call('generate',{requestHash:'stale',authorizeWriterCall:true})).status,409);
profileRow=(await invoke({action:'save-profile',profile:{...profile,instructions:profile.instructions+' Latest edit.'},expectedUpdatedAt:profileRow.updated_at})).profileRow;
assert.equal((await call('generate',{requestHash:prep.requestHash,authorizeWriterCall:true})).status,409);assert.equal(calls,0);
prep=(await call('prepare')).prepared;
const race=await Promise.all([call('generate',{requestHash:prep.requestHash,authorizeWriterCall:true}),call('generate',{requestHash:prep.requestHash,authorizeWriterCall:true})]);
assert.deepEqual(race.map(v=>v.status).sort(),[202,409]);row=race.find(v=>v.status===202).row;assert.equal(calls,1);
assert.deepEqual(request,{...prep.request,instructions:prep.instructions});assert(request.input.includes('Latest edit.'));assert(!request.instructions.includes('SPINE'));
assert(request.instructions.includes(GHOSTWRITING_SKILL_INSTRUCTIONS));
assert(request.instructions.includes('Let sentences take their natural length within developed paragraphs'));
assert(request.instructions.includes('Avoid slogans and wordplay'));
assert(request.instructions.includes('Today events and next-day events are separate'));
assert(request.instructions.includes('current owner writing rules remain authoritative'));
assert(!request.instructions.includes('Write one paragraph'));
assert(request.input.includes("tldr-moon-calendar / calendar-daily-passage"));
assert(request.input.includes("short, self-contained paragraph"));
assert(request.input.includes("every exact aspect"));
assert(request.instructions.includes("Never insert weekly Moon passages"));
assert(request.input.includes("phase and its defining aspect once"));
assert(request.input.includes(JSON.stringify(prep.facts,null,2)));
assert.equal((await call('save',{workspace})).status,409);assert.equal((await call('generate',{requestHash:prep.requestHash,authorizeWriterCall:true})).status,409);
row=(await call('poll')).row;assert.equal(polls,1);assert.equal(calls,1);
const result=row.sections.run.results[0];assert.equal(result.candidate,candidate);assert.equal(result.outputHash,digest(candidate));assert.equal(result.ownerApproved,false);assert.equal(result.promotionAuthorized,false);assert.equal(result.status,'needs_review');
assert.deepEqual(result.response.usage,{input_tokens:10,output_tokens:20});assert.equal((await invoke({action:'load',...selection})).row.sections.run.results[0].candidate,candidate);
// A writer result opens a separate editable Calendar draft. Only explicit owner
// publication changes the normal reader; private generation evidence stays put.
const context={surface:'calendar' as const,...selection,sourceKey:calendarPassageKey('daily',selection.date,selection.timeZone),writerResultId:result.id};
const review=calendarDailyReviewDraft(row,context);
assert.equal(review.body,candidate);assert.deepEqual(Object.keys(review).sort(),['body','source']);
assert.deepEqual(Object.keys(review.source).sort(),['outputHash','requestHash','resultId','workspaceKey']);
const projected=await invoke({action:'load',...selection,writerResultId:result.id});
assert.equal(projected.status,200);assert.deepEqual(projected.review,review);
assert.deepEqual(Object.keys(projected).sort(),['ok','review','status'],'Review loads return no private workspace, request or writing references');
assert(!JSON.stringify(projected).includes(profile.instructions));
assert.equal((await invoke({action:'load',...selection,writerResultId:result.id},'wrong')).status,401);
assert.equal((await invoke({action:'generate',...selection,writerResultId:result.id})).status,400);
for(const patch of [{writerResultId:'missing'},{writerResultId:''},{date:'2026-10-08'},{timeZone:'UTC'}])assert.equal((await invoke({action:'load',...selection,writerResultId:result.id,...patch})).status,400);
assert.equal(calls,1,'Reviewing a saved result never dispatches another writer call');
for(const invalid of [
  {...context,date:'2026-10-08'}, {...context,timeZone:'UTC'}, {...context,writerResultId:'missing'},
])assert.throws(()=>calendarDailyReviewDraft(row,invalid));
for(const patch of [{status:'invalid'},{response:{status:'incomplete'}},{candidate:''},{facts:{...result.facts,date:'2026-10-08'}}]){
  assert.throws(()=>calendarDailyReviewDraft({...row,sections:{...row.sections,run:{results:[{...result,...patch}]}}},context));
}
const originalGeneration=structuredClone(row);
const draftBody=review.body+'\nComplete owner-edited ending.';
const record=calendarPassageRecord(context.sourceKey,draftBody);
let passageResult=await store.invoke('POST',{contentKey:context.sourceKey,surface:'sky',mode:'feed',eventType:'calendar-passage',blockType:'fallback_hook',status:'DRAFT',lane:'reference',headline:record.headline,body:draftBody,
  facts:{fallbackArchitectureV3:true},provider:'tldrastro-fallback-architecture-v3',sections:{packageRecord:record,packageDraft:record,calendarDailyWriterSource:review.source},sourceSnapshot:{sourcePackage:record.source_package,content_role:'full_copy',review_status:'needs_review'}});
assert.equal(passageResult.status,200,JSON.stringify(passageResult));let passage=passageResult.payload.rows[0];
assert.equal((await store.invoke('POST',{keys:[context.sourceKey]},'/api/content-reader')).payload.rows.length,0);
assert.equal((await store.invoke('PATCH',{id:passage.id,expectedUpdatedAt:'2020-01-01T00:00:00.000Z',sections:{}})).status,409);
passageResult=await store.invoke('PATCH',{id:passage.id,expectedUpdatedAt:passage.updated_at,ownerAction:'approve-package-revision'});
assert.equal(passageResult.status,200,JSON.stringify(passageResult));passage=passageResult.payload.rows[0];assert.equal(passage.status,'LIVE');
const publicPassage=await store.invoke('POST',{keys:[context.sourceKey]},'/api/content-reader');assert.equal(publicPassage.status,200);
assert.equal(publicPassage.payload.rows[0].body,draftBody);
assert(!JSON.stringify(publicPassage.payload).includes('Latest edit.'),'Private instructions cannot enter the published projection');
assert(!JSON.stringify(publicPassage.payload).includes('openai_response_id'));
assert(!JSON.stringify(publicPassage.payload).includes('calendarDailyWriterSource'));
assert(!JSON.stringify(publicPassage.payload).includes('studio-writing-profile/'));
assert.deepEqual(store.rows.get(row.id),originalGeneration,'Review and publication must retain the untouched writer operation');
const unpublish=await store.invoke('POST',{action:'retire',contentKey:context.sourceKey,id:passage.id,expectedUpdatedAt:passage.updated_at},'/api/admin/content-publication');
assert.equal(unpublish.status,200,JSON.stringify(unpublish));assert.equal((await store.invoke('POST',{keys:[context.sourceKey]},'/api/content-reader')).payload.rows.length,0);
assert.equal((await call('generate',{requestHash:prep.requestHash,authorizeWriterCall:true})).status,409);assert.equal(calls,1);
// Invalid output is preserved, with no hidden evaluator or retry.
row=(await call('save',{workspace:{...workspace,thought:'Synthetic second distinct owner-approved concern.'}})).row;prep=(await call('prepare')).prepared;
row=(await call('generate',{requestHash:prep.requestHash,authorizeWriterCall:true})).row;failed=true;row=(await call('poll')).row;assert.equal(row.sections.run.results[1].status,'invalid');assert.equal(row.sections.run.results[0].candidate,candidate);assert.equal(calls,2);
// Uncertain dispatch remains reserved; a new click cannot bill again.
row=(await call('save',{workspace:{...workspace,thought:'Synthetic uncertain transport case.'}})).row;prep=(await call('prepare')).prepared;unknown=true;
assert.equal((await call('generate',{requestHash:prep.requestHash,authorizeWriterCall:true})).ok,false);row=(await invoke({action:'load',...selection})).row;assert(row.sections.run.active);assert.equal((await call('poll')).status,409);assert.equal((await call('generate',{requestHash:prep.requestHash,authorizeWriterCall:true})).status,409);assert.equal(calls,3);
const late=await dailyFacts('2026-10-06','America/New_York');assert.equal(late.mainSign,'Leo');assert.equal(late.transition?.to,'Virgo');assert.match(late.transition!.localTime,/10:52 PM/);assert(late.signs[1].hours<2);
for(const [date,zone,hours] of [['2026-11-01','America/New_York',25],['2026-03-08','America/New_York',23],['2026-10-07','Pacific/Kiritimati',24]] as const){const facts=await dailyFacts(date,zone);assert.equal(facts.signs.reduce((sum,v)=>sum+v.hours,0),hours);assert.equal(facts.date,date);}
// A full daily brief needs the calculated events, not facts borrowed from a style example.
const november17=await dailyFacts('2026-11-17','America/New_York');
const november18=await dailyFacts('2026-11-18','America/New_York');
assert(november17.events.some(event=>event.type==='lunation'&&event.title.startsWith('First Quarter Moon')));
assert.equal(november17.transition?.from,'Aquarius');assert.equal(november17.transition?.to,'Pisces');
const sunJupiter=(events:any[])=>events.find(event=>event.type==='aspect'&&event.planets?.includes('Sun')&&event.planets?.includes('Jupiter')&&event.aspect==='square');
assert(!sunJupiter(november17.events));assert(sunJupiter(november17.nextDay.events));assert(sunJupiter(november18.events));
assert.deepEqual(november17.nextDay.events,november18.events);
assert.equal(november18.mainSign,'Pisces');
assert(november18.positions.every(position=>!('house' in position)));
assert(november18.positions.some(position=>position.planet==='Saturn'&&position.motion==='retrograde'));
assert(!november18.events.some(event=>event.type==='lunation'),'A reference phase label is not a new phase event');
for(const facts of [november17,november18]){
  assert.equal(facts.referenceAt,`${facts.date}T17:00:00.000Z`);
  assert(facts.events.every(event=>event.dateKey===facts.date));
  assert(facts.nextDay.events.every(event=>event.dateKey===facts.nextDay.date));
  assert(facts.events.every(event=>event.localTime.length>0));
  assert(facts.events.every(event=>event.phase!=='retrograde-passage'));
  assert(facts.nextDay.events.every(event=>event.phase!=='retrograde-passage'));
  assert(facts.aspects.every(aspect=>Number.isFinite(aspect.orb)));
}
assert.notEqual(responses.instructionsForRole('WRITER','',{surface:'calendar-lunation',family:'lunations'}),prep.instructions);
// No workspace or note is needed. Preparation, export and refused calls are read-only.
unknown=false;failed=false;
const blank={date:'2026-11-17',timeZone:selection.timeZone,expectedUpdatedAt:null};
const beforeAuto=calls,storedBefore=JSON.stringify([...store.rows]);
const auto=await invoke({...blank,action:'prepare'});
assert.equal(auto.status,200);
const {prepared}=auto;
assert(prepared.request.input.includes('DAILY SYNTHESIS PLAN'));
assert(!prepared.request.input.includes('APPROVED THOUGHT'));
assert(prepared.request.input.includes(profile.bookExamples));
assert(prepared.request.input.includes('Latest edit.'));
assert(prepared.instructions.includes('A thought for this date is optional'));
const plan=dailySynthesisPlan(prepared.facts);
assert(plan.includes('Weigh every exact contact'));
for(const event of november17.events)assert(plan.includes(event.localTime+' · '+event.title));
assert(!plan.includes(sunJupiter(november18.events).title));
assert(dailySynthesisPlan({...november17,events:[]}).includes('quiet day'));
const copy=await invoke({...blank,action:'export'});
assert(copy.writingExport.text.includes(prepared.request.input));
const runBlank={...blank,action:'generate',requestHash:prepared.requestHash};
assert.equal((await invoke(runBlank)).status,409);
assert.equal((await invoke({...runBlank,authorizeWriterCall:true,requestHash:'changed'})).status,409);
assert.equal(calls,beforeAuto);
assert.equal(JSON.stringify([...store.rows]),storedBefore);
const pair=await Promise.all([1,2].map(()=>invoke({...runBlank,authorizeWriterCall:true})));
assert.deepEqual(pair.map(r=>r.status).sort(),[202,409]);
assert.equal(calls,beforeAuto+1);
const reserved=pair.find(r=>r.status===202).row;
assert.deepEqual(reserved.sections.workspace,{thought:'',exclusions:''});
assert.deepEqual(request,{...prepared.request,instructions:prepared.instructions});
const saved=(await invoke({...blank,action:'poll',expectedUpdatedAt:reserved.updated_at})).row;
assert.equal(saved.status,'DRAFT');
assert.equal(saved.sections.run.results[0].ownerApproved,false);
assert.equal(saved.sections.run.results[0].promotionAuthorized,false);
assert.equal((await invoke({...runBlank,authorizeWriterCall:true,expectedUpdatedAt:saved.updated_at})).status,409);
assert.equal(calls,beforeAuto+1);
const onlyExclusions=(await invoke({...blank,action:'save',expectedUpdatedAt:saved.updated_at,workspace:{thought:'  ',exclusions:workspace.exclusions}})).row;
const edited=(await invoke({...blank,action:'prepare',expectedUpdatedAt:onlyExclusions.updated_at})).prepared;
assert(edited.request.input.includes('DAILY SYNTHESIS PLAN'));
assert(edited.request.input.includes(workspace.exclusions));
assert.notEqual(edited.requestHash,prepared.requestHash);
assert.equal((await invoke({...runBlank,authorizeWriterCall:true})).status,409);
assert.equal(calls,beforeAuto+1);
console.log('PASS daily Calendar: owner auth, private CRUD, stale writes, dynamic Swiss facts and DST, exact latest references, explicit one-call approval, race prevention, untouched durable output, invalid preservation, uncertain hold, no publication; mock provider only.');
