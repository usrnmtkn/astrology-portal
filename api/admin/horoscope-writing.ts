import type {IncomingMessage,ServerResponse} from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
import {waitUntil} from '@vercel/functions';
import {horoscopeEditorPayload} from '../_lib/horoscope-editor-payload.js';
import {horoscopePendingReadings,canRecoverHoroscopeReview} from '../../src/astro-writing/horoscopeRecovery.mjs';
import {loadWeeklyPriorEditions,assertWeeklyPriorEditions} from '../_lib/weekly-prior-editions.js';
import {horoscopePreviousReadings} from '../../src/astro-writing/horoscopePreviousReadings.mjs';
import {getContentAdminPrincipal,requireContentAdmin} from '../_lib/admin-auth.js';
import {loadLocalWebEnv} from '../_lib/local-env.js';
import {AdminHttpError,adminFetchJson,adminStorageRows,readAdminJsonBody,sendAdminJson,sendAdminMethodNotAllowed,adminErrorStatus} from '../_lib/admin-http.js';
import {studioStorage} from '../_lib/sky-studio-sources.js';
import {assertHoroscopeRow,prepareHoroscopeBrief,horoscopePublicationIssues} from '../_lib/horoscope-editions.js';
import {listStudioWritingProfiles} from '../_lib/studio-writing-profiles.js';
import {loadExplicitWritingFeedback,hydrateWritingFeedbackRequest} from '../_lib/studio-explicit-writing-feedback.js';
import {prepareHoroscopeWriting,horoscopePlanPreview,writeHoroscopeSign,horoscopeWritingVersionFor} from '../../src/astro-writing/horoscopeWriting.mjs';
import {horoscopeEditionBody,horoscopeReadingSigns,horoscopeCanonicalJson} from '../../apps/web/src/content/horoscopeEditions.mjs';
import {horoscopeWriterConfig,horoscopeWriterOptions,isHoroscopeResponseId} from '../../src/astro-writing/horoscopeWriterModels.mjs';
import {buildHoroscopeProviderRequest,horoscopeProviderRequestSnapshot} from '../_lib/horoscope-provider-codecs.js';
import {startHoroscopeResponse,storedHoroscopeResponse,horoscopeStreamId} from '../_lib/horoscope-provider.js';
import {HoroscopeProviderFailure,horoscopeProviderDiagnostic,readHoroscopeProviderResult} from '../_lib/horoscope-provider-result.js';
import {loadHoroscopeSeasonalSources} from '../_lib/horoscope-seasonal-sources.js';
import {validateHoroscopeReading} from '../../src/astro-writing/horoscopeValidation.mjs';
import {horoscopePunctuationFindings} from '../../src/astro-writing/horoscopeEditorialConstraints.mjs';
import {MONTHLY_HOROSCOPE_FORMAT,composeMonthlyHoroscopeDraft} from '../../src/astro-writing/monthlyHoroscopeFormat.mjs';
import {isMonthlySynthesisVersion} from '../../src/astro-writing/monthlyHoroscopeSynthesis.mjs';
import {monthlyHoroscopeOperation} from '../_lib/monthly-horoscope-operation.js';
import {horoscopeStartupRecovery} from '../../src/astro-writing/horoscopeRecovery.mjs';
import {seasonalHoroscopeOperation} from '../_lib/seasonal-horoscope-operation.js';
import {SEASONAL_WORKFLOW} from '../../src/astro-writing/seasonalDevelopmentPlan.mjs';
import {seasonalEditorialOperation} from '../_lib/seasonal-editorial-operation.js';
import {SEASONAL_EDITORIAL_WORKFLOW} from '../../src/astro-writing/seasonalEditorialAdapter.mjs';
import {HOROSCOPE_RHETORICAL_REVIEW,supportedHoroscopeReview,HOROSCOPE_WRITER_EVALUATION_COVERAGE} from '../../src/astro-writing/horoscopeRhetoricalReview.mjs';
import {isHoroscopeReview,queueHoroscopeReview,horoscopeRhetoricalOperation} from '../_lib/horoscope-rhetorical-operation.js';
import {persistWeeklyHoroscope,horoscopeStorageTimeoutMs} from '../_lib/horoscope-storage-confirmation.js';
import {weeklyEditorialOperation} from '../_lib/weekly-editorial-operation.js';
import {WEEKLY_BATCH_EDITORIAL,weeklyPlanCurrent} from '../../src/astro-writing/weeklyBatchEditorial.mjs';
import {DAILY_BATCH_EDITORIAL} from '../../src/astro-writing/dailyBatchEditorial.mjs';
import {dailyEditorialOperation} from '../_lib/daily-editorial-operation.js';
import {persistDailyHoroscope} from '../_lib/daily-horoscope-storage.js';
import {horoscopeWritingExport} from '../_lib/horoscope-writing-export.js';
loadLocalWebEnv();
export const maxDuration=300;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const nextVersion=(previous:string)=>new Date(Math.max(Date.now(),Date.parse(previous)+1)).toISOString();
class Pending extends Error {}

/** Each start reserves one saved sign. Poll only retrieves its durable provider ID. */
export default async function handler(req:IncomingMessage,res:ServerResponse) {
  if(req.method!=='POST')return sendAdminMethodNotAllowed(res,['POST']);
  if(!await requireContentAdmin(req,res))return;
  try {
    const input=await readAdminJsonBody<Record<string,any>>(req);
    const editorView=input.editorView===true;delete input.editorView;
    const result=await runHoroscopeWriting(input,(await getContentAdminPrincipal(req))!);
    if(['start-batch','resume-batch'].includes(input.action)&&result.status<300){
      const id=result.payload.rows?.[0]?.id;
      if(id)waitUntil(import('../_lib/horoscope-batch.js').then(module=>module.runWeeklyHoroscopeBatch(id)).catch(()=>{console.error('weekly_batch_wake_failed');}));
    }
    return sendAdminJson(res,result.status,editorView?horoscopeEditorPayload(result.payload):result.payload);
  }catch(error){return sendAdminJson(res,adminErrorStatus(error),{ok:false,error:error instanceof AdminHttpError?error.message:'The writing request could not be read.'});}
}

// Server-only entry point. HTTP callers are authenticated above; the scheduled
// runner supplies a saved batch ID, never a caller-supplied approval or identity.
export async function runHoroscopeWriting(input:Record<string,any>,actor:string,batchId?:string,deadline=Date.now()+285000) {
  const invocationDeadline=deadline;
  const reply=(status:number,payload:any)=>({status,payload});
  try {
    if(!['export','prepare','generate','continue','poll','recover-review','release','reject','diagnose','inspect','start-batch','pause-batch','resume-batch','evidence','validate-publication','plan-weekly','review-weekly','poll-weekly','release-weekly','review-daily','poll-daily','release-daily','save-weekly-concern'].includes(input.action)||typeof input.id!=='string'||!input.id
      ||typeof input.expectedUpdatedAt!=='string'||Object.keys(input).some(k=>!['action','id','expectedUpdatedAt','sign','approvedPlanHash','acknowledgeUnknownOutcome','writerChoice','concern'].includes(k)))throw new AdminHttpError(400,'Choose a saved edition and a writing action.');
    if(input.concern!==undefined&&input.action!=='save-weekly-concern')throw new AdminHttpError(400,'Concern edits require the save concern action.');
    if(input.writerChoice!==undefined&&(input.action!=='prepare'||!horoscopeWriterOptions(process.env).some((writer:any)=>writer.id===input.writerChoice)))throw new AdminHttpError(400,'Choose a supported writing model while preparing the plan.');
    const {url,headers}=studioStorage();
    const read=await adminFetchJson(`${url}?${new URLSearchParams({id:`eq.${input.id}`,select:'*',limit:'1'})}`,{headers},horoscopeStorageTimeoutMs);
    if(!read.ok)throw new AdminHttpError(502,'The saved edition could not be read.');
    let row:any=adminStorageRows(read.payload)[0];
    if(!row)throw new AdminHttpError(404,'Edition not found.');
    if(row.updated_at!==input.expectedUpdatedAt)throw new AdminHttpError(409,'This edition changed. Reopen it before continuing.');
    if(!row.content_key?.startsWith('horoscope/')||row.content_key.startsWith('horoscope/planetary/')||(row.status!=='DRAFT'&&!['evidence','export'].includes(input.action)))throw new AdminHttpError(409,'Open an editable horoscope draft.');
    assertHoroscopeRow(row);
    if(['review-daily','poll-daily','release-daily'].includes(input.action)&&row.sections.horoscopeEdition.window.period!=='daily')
      throw new AdminHttpError(400,'This batch review is Daily only.');
    if(input.action==='validate-publication') {
      const issues=horoscopePublicationIssues(row, true);
      const advisories=horoscopePublicationIssues(row, false).filter(issue=>!issues.some(blocker=>blocker.sign===issue.sign&&blocker.detail===issue.detail));
      return reply(200,{ok:true,publication:{id:row.id,updatedAt:row.updated_at,ready:issues.length===0,canOverride:false,issues,advisories}});
    }
    const persist=async(patch:Record<string,unknown>)=>{
      if(row.sections.horoscopeEdition.window.period==='weekly'){
        row=await persistWeeklyHoroscope({url,headers,row,patch,deadline});return row;
      }
      if(row.sections.horoscopeEdition.window.period==='daily'){
        row=await persistDailyHoroscope({url,headers,row,patch,deadline});return row;
      }
      const result=await adminFetchJson(`${url}?${new URLSearchParams({id:`eq.${row.id}`,updated_at:`eq.${row.updated_at}`})}`,{method:'PATCH',headers:{...headers,prefer:'return=representation'},body:JSON.stringify({...patch,updated_at:nextVersion(row.updated_at)})});
      if(!result.ok)throw new AdminHttpError(502,'The save could not be confirmed. Reopen this edition before continuing.');
      const saved:any[]=adminStorageRows(result.payload);
      if(saved.length!==1||saved[0].id!==row.id||!saved[0].updated_at||saved[0].updated_at===row.updated_at)throw new AdminHttpError(409,'This edition changed during generation. Reopen it; newer edits were preserved.');
      row=saved[0];return row;
    };
    let operation=row.source_snapshot?.horoscopeGeneration?.active;
    const batch=row.source_snapshot?.horoscopeGeneration?.batch;
    if(batchId && (batch?.id!==batchId||batch.status!=='running'||!['generate','continue','poll','plan-weekly','review-weekly','poll-weekly','review-daily','poll-daily'].includes(input.action)))throw new AdminHttpError(409,'The approved batch is no longer running.');
    if(batchId&&input.action==='generate'&&(!batch.signs.includes(input.sign)||batch.attempted.includes(input.sign)||input.approvedPlanHash!==batch.planHash))throw new AdminHttpError(409,'This reading is outside the remaining batch approval.');
    if(!batchId&&batch?.status==='running'&&['generate','continue','reject','release'].includes(input.action))throw new AdminHttpError(409,'Pause the saved batch before changing its readings.');
    if(['poll-weekly','release-weekly'].includes(input.action)){
      if(input.action==='release-weekly'&&batch?.status==='running')throw new AdminHttpError(409,'Pause the batch before releasing its check.');
      return await weeklyEditorialOperation({action:input.action,row,persist,actor,acknowledgeUnknownOutcome:input.acknowledgeUnknownOutcome});
    }
    if(['poll-daily','release-daily'].includes(input.action)){
      if(input.action==='release-daily'&&batch?.status==='running')throw new AdminHttpError(409,'Pause the batch before releasing its review.');
      return await dailyEditorialOperation({action:input.action,row,persist,actor,acknowledgeUnknownOutcome:input.acknowledgeUnknownOutcome});
    }
    if(!batchId&&batch?.status==='running'&&['plan-weekly','review-weekly'].includes(input.action))throw new AdminHttpError(409,'The approved batch owns its shared checks. Pause it before starting another.');
    if(!batchId&&batch?.status==='running'&&input.action==='review-daily')throw new AdminHttpError(409,'The approved batch owns its Daily review. Pause it before starting another.');
    if(row.source_snapshot?.horoscopeGeneration?.weeklyEditorial?.pending&&['generate','reject','start-batch'].includes(input.action))
      throw new AdminHttpError(409,'Finish or explicitly release the saved Weekly batch check first.');
    if(row.source_snapshot?.horoscopeGeneration?.dailyEditorial?.pending&&['generate','reject','start-batch'].includes(input.action))
      throw new AdminHttpError(409,'Finish or explicitly release the saved Daily batch review first.');
    if(input.action==='evidence')return reply(200,{ok:true,receipt:row.source_snapshot?.horoscopeGeneration?.readings?.[input.sign]?.ownerEvidence??row.source_snapshot?.horoscopeGeneration?.candidateHolds?.[input.sign]?.receipt?.ownerEvidence??null});
    if(input.action==='recover-review'){
      const held=row.source_snapshot?.horoscopeGeneration?.candidateHolds?.[input.sign];
      if(operation||batch?.status==='running')throw new AdminHttpError(409,'Pause generation and finish its current request before retrieving a held prose review.');
      if(!canRecoverHoroscopeReview(held)||!isHoroscopeReview(held.operation)||held.operation.sign!==input.sign)throw new AdminHttpError(409,'This reading has no completed prose review to retrieve. Its saved draft is kept.');
      const passage=row.sections.horoscopeEdition.passages.find((p:any)=>p.sign===input.sign);
      if(!passage||passage.headline.trim()||passage.body.trim())throw new AdminHttpError(409,'This reading has newer saved wording. Its previous prose review cannot replace it.');
      if(!process.env.OPENAI_API_KEY)throw new AdminHttpError(503,'The prose reviewer is not connected. Its saved draft is kept.');
      const result=await horoscopeRhetoricalOperation({action:input.action,row,persist,apiKey:process.env.OPENAI_API_KEY,recoverSign:input.sign});
      return reply(result.status,result.payload);
    }
    if(['pause-batch','resume-batch'].includes(input.action)){
      if(!batch||!(row.sections.horoscopeEdition.window.period==='weekly'
        ||row.sections.horoscopeEdition.window.period==='daily'&&batch.editorialVersion===DAILY_BATCH_EDITORIAL))
        throw new AdminHttpError(409,'No saved Daily or Weekly batch is available.');
      if(input.action==='resume-batch'&&batch.status!=='paused')throw new AdminHttpError(409,'Review a fresh plan to start another batch.');
      await persist({source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...row.source_snapshot.horoscopeGeneration,batch:{...batch,status:input.action==='pause-batch'?'paused':'running',error:null,...(input.action==='resume-batch'?{connectionFailures:0}:{})}}}});
      return reply(200,{ok:true,rows:[row]});
    }

    if(input.writerChoice!==undefined&&(operation||batch?.status==='running'))throw new AdminHttpError(409,'Finish the saved request before changing its writing model.');
    if(input.action==='inspect'||['poll','continue'].includes(input.action)&&operation?.workflow===SEASONAL_EDITORIAL_WORKFLOW){
      if(row.sections.horoscopeEdition.window.period!=='seasonal')throw new AdminHttpError(400,'Private editorial inspection is Seasonal only.');
      const result=await seasonalEditorialOperation({action:input.action,row,persist,sign:input.sign,apiKey:process.env.OPENAI_API_KEY,actor});
      return reply(result.status,result.payload);
    }
    if(input.action==='release'&&operation?.workflow===SEASONAL_EDITORIAL_WORKFLOW)throw new AdminHttpError(409,'This bounded Seasonal run must be inspected; releasing it cannot reset its paid attempt budget.');
    let dispatchAttempted=false;
    let stage='prepare';
    const diagnostic=(error:unknown)=>({stage,status:adminErrorStatus(error),
      code:error instanceof Error&&['AbortError','TimeoutError'].includes(error.name)?'timeout':error instanceof AdminHttpError?'storage_or_protocol_error':'unexpected_error',
      errorType:error instanceof Error&&['AbortError','TimeoutError','TypeError','SyntaxError','AdminHttpError','Error'].includes(error.name)?error.name:'Error',
      recordedAt:new Date().toISOString()});
    const recordFailure=async(error:HoroscopeProviderFailure)=>{
      const generation=row.source_snapshot?.horoscopeGeneration??{};
      const failure={message:error.message,code:error.code,diagnostic:error.diagnostic,operation,failedAt:new Date().toISOString()};
      await persist({source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...generation,active:null,lastError:failure,
        failures:[...(generation.failures??[]),failure]}}});
      return reply(422,{ok:false,error:error.message,rows:[row]});
    };
    const holdForPunctuation=async(value:{headline:string;body:string},receipt:any)=>{
      const generation=row.source_snapshot?.horoscopeGeneration??{};
      const failure={code:'required_punctuation',message:'The writer used a prohibited em dash. The response is kept for editing. Choose Edit punctuation to correct it without another AI request.',
        operation,failedAt:new Date().toISOString(),candidate:value,receipt};
      // Original output is private correction evidence, never an accepted draft,
      // published reader field or positive writing example. No automatic retry.
      await persist({source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...generation,active:null,lastError:failure,failures:[...(generation.failures??[]),failure]}}});
      return reply(422,{ok:false,error:failure.message,rows:[row]});
    };
    const holdForDailyRules=async(candidate:{headline:string;body:string},receipt:any)=>{
      const findings=receipt.lint?.violations?.filter((v:any)=>v.category.startsWith('daily_'))??[];
      if(!findings.length)return null;
      const generation=row.source_snapshot?.horoscopeGeneration??{};
      const failure={code:'daily_output_boundary',message:`The Daily draft broke a required writing rule. ${[...new Set(findings.map((v:any)=>v.detail))].join(' ')} Its exact wording is saved for editing or rejection.`,
        operation,failedAt:new Date().toISOString(),candidate,receipt};
      await persist({source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...generation,active:null,lastError:failure,
        candidateHolds:{...generation.candidateHolds,[operation.sign]:failure},failures:[...(generation.failures??[]),failure]}}});
      return reply(200,{ok:true,rows:[row],pending:false,held:true});
    };
    if(input.action==='diagnose') {
      const failed=row.source_snapshot?.horoscopeGeneration?.lastError;
      if(!operation&&isHoroscopeReview(failed?.operation))return reply(200,{ok:true,failure:{code:failed.code,message:failed.message,diagnostic:failed.review?.diagnostic??null}});
      if(operation||!failed?.operation?.responseId)throw new AdminHttpError(409,'There is no finished failed request to inspect. Check saved progress to retrieve any running request.');
      const response=await storedHoroscopeResponse({operation:failed.operation});
      if(!response.ok)throw new AdminHttpError(503,'The saved writer response is unavailable. The failed request and saved readings are kept.');
      const payload=await response.json();
      try{readHoroscopeProviderResult(payload,{format:failed.operation.outputFormat,facts:failed.operation.validationFacts??failed.operation.synthesisFacts});}
      catch(error){if(error instanceof HoroscopeProviderFailure)return reply(200,{ok:true,failure:{code:error.code,message:error.message,diagnostic:error.diagnostic}});throw error;}
      return reply(200,{ok:true,failure:{code:'completed_response',message:'The saved response is complete. Your edition is unchanged; this result needs further review before another request is started.',diagnostic:horoscopeProviderDiagnostic(payload)}});
    }
    if(input.action==='reject') {
      if(operation)throw new AdminHttpError(409,'Finish or release the running request before rejecting drafts.');
      if(input.sign!=='all'&&!horoscopeReadingSigns(row.sections.horoscopeEdition).includes(input.sign))throw new AdminHttpError(400,'Choose a reading or all drafts.');
      const all=input.sign==='all',original=row.sections.horoscopeEdition;
      const selected=original.passages.filter((p:any)=>all||p.sign===input.sign);
      if(!selected.some((p:any)=>p.headline.trim()||p.body.trim()||row.source_snapshot?.horoscopeGeneration?.candidateHolds?.[p.sign]))throw new AdminHttpError(409,'These readings are already empty. Review the writing plan to generate them.');
      const snapshot=row.source_snapshot??{},generation=snapshot.horoscopeGeneration??{};
      const profiles=await listStudioWritingProfiles(params=>adminFetchJson(`${url}?${params}`,{headers}));
      const profile=profiles.find(p=>p.profile.period===original.window.period);
      let packet=row.facts.horoscopeBrief;
      if(all) {
        const params=new URLSearchParams({period:original.window.period,date:packet.brief.referenceDate,timeZone:original.window.timeZone});
        if(original.window.period==='monthly'&&original.window.audience==='rising')params.set('monthlySigns','true');
        const fresh=await prepareHoroscopeBrief(new URL(`http://localhost/?${params}`));
        if(horoscopeCanonicalJson(fresh.brief.window)!==horoscopeCanonicalJson(original.window))throw new AdminHttpError(409,'The calculated dates changed. Your drafts are intact; create a new edition for the updated dates.');
        packet={brief:fresh.brief,signature:fresh.signature};
      }
      const targets=new Set(selected.map((p:any)=>p.sign));
      const {rejections=[],...previousGeneration}=generation;
      // A Weekly rejection archives the selected writing and its complete
      // receipts. Existing failure/interruption histories stay in generation;
      // copying them and every other sign into each rejection grows the row
      // on every recovery, even when rejecting a single empty held passage.
      const selectedRecords=(records:any)=>Object.fromEntries(Object.entries(records??{}).filter(([sign])=>targets.has(sign)));
      const rejectedGeneration=original.window.period==='weekly'||generation.dailyEditorial?.version===DAILY_BATCH_EDITORIAL?{
        readings:selectedRecords(generation.readings),candidateHolds:selectedRecords(generation.candidateHolds),
        heldRequests:selectedRecords(generation.heldRequests),
        ...(targets.has(generation.lastError?.operation?.sign)?{lastError:generation.lastError}:{}),
        historyReference:{updatedAt:row.updated_at,rejections:rejections.length,
          failures:(generation.failures??[]).length,interruptions:(generation.interruptions??[]).length}
      }:previousGeneration;
      const rejected={id:randomUUID(),rejectedAt:new Date().toISOString(),rejectedBy:actor,scope:input.sign,
        reason:'Rejected in Content Studio to prepare a fresh draft.',updatedAt:row.updated_at,
        passages:selected,passagesHash:createHash('sha256').update(horoscopeCanonicalJson(selected)).digest('hex'),facts:row.facts,writingProfile:snapshot.studioWritingProfile??null,
        outlines:snapshot.horoscopeOutlines??{},editorialImport:snapshot.editorialImport??null,generation:rejectedGeneration};
      const edition={...original,passages:original.passages.map((p:any)=>targets.has(p.sign)?{...p,headline:'',body:''}:p)};
      const patch={status:'DRAFT',review_state:null,reviewed_at:null,sections:{...row.sections,horoscopeEdition:edition},body:horoscopeEditionBody(edition),
        facts:{...row.facts,horoscopeBrief:packet},source_snapshot:{...snapshot,studioWritingProfile:profile,
          horoscopeOutlines:Object.fromEntries(Object.entries(snapshot.horoscopeOutlines??{}).filter(([sign])=>!targets.has(sign))),
          ...(all?{editorialImport:null}:{}),
          horoscopeGeneration:{...generation,active:null,...(generation.batch?{batch:{...generation.batch,status:'cancelled'}}:{}),lastError:null,rejections:[...rejections,rejected],
            candidateHolds:Object.fromEntries(Object.entries(generation.candidateHolds??{}).filter(([sign])=>!targets.has(sign))),
            readings:Object.fromEntries(Object.entries(generation.readings??{}).filter(([sign])=>!targets.has(sign)))}}};
      assertHoroscopeRow({...row,...patch});await persist(patch);
      if(horoscopeCanonicalJson(row.sections)!==horoscopeCanonicalJson(patch.sections)
        ||horoscopeCanonicalJson(row.facts)!==horoscopeCanonicalJson(patch.facts)
        ||horoscopeCanonicalJson(row.source_snapshot)!==horoscopeCanonicalJson({...patch.source_snapshot,
          ...(['daily','weekly'].includes(original.window.period)?{horoscopeStorageWriteId:row.source_snapshot.horoscopeStorageWriteId}:{})}))throw new AdminHttpError(502,'The exact reset could not be confirmed. Reopen this edition before continuing.');
      return reply(200,{ok:true,rows:[row]});
    }
    if(input.action==='release') {
      const held=input.sign&&row.source_snapshot?.horoscopeGeneration?.heldRequests?.[input.sign];
      if(held){
        if(operation||input.acknowledgeUnknownOutcome!==true)throw new AdminHttpError(409,'Finish the current reading and acknowledge the interrupted request before retrying it.');
        const generation=row.source_snapshot.horoscopeGeneration;
        const heldRequests={...generation.heldRequests};delete heldRequests[input.sign];
        const released={...held,releasedAt:new Date().toISOString(),releasedBy:actor,outcome:'unknown'};
        await persist({source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...generation,heldRequests,lastInterrupted:released,interruptions:[...(generation.interruptions??[]),released]}}});
        return reply(200,{ok:true,rows:[row]});
      }
      if(!operation||Date.now()-Date.parse(operation.startedAt)<310000||input.acknowledgeUnknownOutcome!==true)throw new AdminHttpError(409,'Wait for the in-flight request, then acknowledge its unknown outcome before releasing it.');
      if(operation.responseId){
        const response=await storedHoroscopeResponse({operation,cancel:true});
        const result:any=await response.json();
        // This known retrieval failure also prevents Google cancellation. The
        // explicit aged-request acknowledgment above permits release as unknown,
        // never a claim of cancellation and never an automatic replacement call.
        const unavailableGemini=operation.config?.provider==='gemini'&&result.error?.code==='gemini_retrieval_authentication';
        if(!unavailableGemini&&(!response.ok||!['cancelled','failed','incomplete'].includes(result.status)))throw new AdminHttpError(409,'This request could not be cancelled, or has already completed. Resume generation to retrieve its result.');
      }
      if(isHoroscopeReview(operation)){
        const result=await horoscopeRhetoricalOperation({action:'release',row,persist,apiKey:process.env.OPENAI_API_KEY});
        return reply(result.status,result.payload);
      }
      await persist({source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...row.source_snapshot.horoscopeGeneration,active:null,lastInterrupted:{...operation,releasedAt:new Date().toISOString(),releasedBy:actor,outcome:'unknown'}}}});
      return reply(200,{ok:true,rows:[row]});
    }
    if(input.action==='generate'&&operation)throw new AdminHttpError(409,'A reading is already running. Resume it to retrieve the saved result.');
    const failed=row.source_snapshot?.horoscopeGeneration?.lastError;
    const recoverMonthlyPlan=input.action==='poll'&&!operation&&failed?.code==='invalid_synthesis'
      &&isMonthlySynthesisVersion(failed.operation?.workflow)&&failed.operation.phase==='synthesis'&&failed.operation.responseId;
    if(input.action==='poll'&&!operation&&!recoverMonthlyPlan) return reply(200,{ok:true,rows:[row],pending:false});
    const apiKey=process.env.OPENAI_API_KEY;
    if(['poll','continue'].includes(input.action)&&operation?.workflow===SEASONAL_WORKFLOW){
      if(!apiKey)throw new AdminHttpError(503,'The horoscope writer is not connected.');
      const result=await seasonalHoroscopeOperation({action:input.action,row,persist,apiKey,actor});
      return reply(result.status,result.payload);
    }
    if(['poll','continue'].includes(input.action)&&isHoroscopeReview(operation)){
      if(!apiKey)throw new AdminHttpError(503,'The prose reviewer is not connected. Its saved draft is kept.');
      const result=await horoscopeRhetoricalOperation({action:input.action,row,persist,apiKey});
      return reply(result.status,result.payload);
    }
    if(['poll','continue'].includes(input.action)&&isMonthlySynthesisVersion(operation?.workflow)){
      if(!apiKey)throw new AdminHttpError(503,'The horoscope writer is not connected. Restore its server API key to continue.');
      const result=await monthlyHoroscopeOperation({action:input.action,row,persist,apiKey,actor});
      return reply(result.status,result.payload);
    }
    if(input.action==='continue')throw new AdminHttpError(409,'Check saved progress before continuing this reading.');
    if(input.action==='poll'&&!recoverMonthlyPlan) {
      if(!operation.responseId){
        const recovery=horoscopeStartupRecovery(operation);
        if(recovery==='waiting')return reply(202,{ok:true,rows:[row],pending:true});
        if(recovery){
          const generation=row.source_snapshot.horoscopeGeneration;
          const interrupted={...operation,interruptedAt:new Date().toISOString(),outcome:recovery==='not_dispatched'?'not_dispatched':'unknown'};
          // Never replay a possibly billed request. Keep its complete identity
          // separately so other signs can proceed under their approved plan.
          await persist({source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...generation,active:null,
            interruptions:[...(generation.interruptions??[]),interrupted],
            ...(recovery==='uncertain'?{heldRequests:{...generation.heldRequests,[operation.sign]:interrupted}}:{})}}});
          return reply(200,{ok:true,rows:[row],pending:false,recovery});
        }
        throw new AdminHttpError(409,'This request cannot be retrieved yet. Check saved progress before retrying.');
      }
      const response=await storedHoroscopeResponse({operation});
      const payload:any=await response.json();
      if(payload?.error?.code==='gemini_retrieval_authentication'){
        const generation=row.source_snapshot.horoscopeGeneration;
        const interrupted={...operation,interruptedAt:new Date().toISOString(),outcome:'unknown',
          diagnostic:{code:'gemini_retrieval_authentication'},
          message:'Google could not retrieve this saved Gemini request because of an authentication error. The request may have been billed. It is kept here without an automatic retry; the other readings can continue.'};
        await persist({source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...generation,active:null,
          interruptions:[...(generation.interruptions??[]),interrupted],heldRequests:{...generation.heldRequests,[operation.sign]:interrupted}}}});
        return reply(200,{ok:true,rows:[row],pending:false,recovery:'uncertain'});
      }
      if(!response.ok)throw new AdminHttpError(503,'The writer result is temporarily unavailable. Resume to retrieve the same request.');
      if(['queued','in_progress'].includes(payload.status))return reply(202,{ok:true,rows:[row],pending:true});
      let value;
      try {const raw=readHoroscopeProviderResult(payload,{format:operation.outputFormat});value=operation.outputFormat===MONTHLY_HOROSCOPE_FORMAT?composeMonthlyHoroscopeDraft(raw):raw;}
      catch(error){if(error instanceof HoroscopeProviderFailure)return await recordFailure(error);throw error;}
      const edition={...row.sections.horoscopeEdition,passages:row.sections.horoscopeEdition.passages.map((p:any)=>p.sign===operation.sign?{...p,...value}:p)};
      const lint=validateHoroscopeReading({sign:operation.sign,...value},row.facts.horoscopeBrief.brief,{ownerCorrections:operation.validationCorrections??[],sourcePassages:operation.dailyValidationSources??[]});
      const receipt={...operation.receipt,bodyHash:createHash('sha256').update(horoscopeCanonicalJson(value)).digest('hex'),operationId:operation.id,responseId:operation.responseId,requestHash:operation.requestHash,config:operation.config,usage:payload.usage??null,completedAt:new Date().toISOString(),lint,
        ...(['daily','weekly'].includes(edition.window.period)?{writerEvaluationCoverage:HOROSCOPE_WRITER_EVALUATION_COVERAGE}:{})};
      if(horoscopePunctuationFindings(value).length)return await holdForPunctuation(value,receipt);
      if(operation.dailyValidationSources){const held=await holdForDailyRules(value,receipt);if(held)return held;}
      if(supportedHoroscopeReview(operation.reviewVersion)){
        const result=await queueHoroscopeReview({row,persist,operation,candidate:value,receipt});
        return reply(result.status,result.payload);
      }
      const patch={status:'DRAFT',sections:{horoscopeEdition:edition},body:horoscopeEditionBody(edition),source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...row.source_snapshot.horoscopeGeneration,active:null,lastError:null,readings:{...row.source_snapshot.horoscopeGeneration.readings,[operation.sign]:receipt}}}};
      assertHoroscopeRow({...row,...patch});await persist(patch);return reply(200,{ok:true,rows:[row],pending:false});
    }
    const explicitFeedback=await loadExplicitWritingFeedback({contentKey:row.content_key,period:row.sections.horoscopeEdition.window.period});
    const feedbackReceipt=explicitFeedback.receipt;
    // A new plan always adopts the latest saved instructions. In-flight requests
    // and their historical receipts stay pinned to the instructions they used.
    let writingRow=row;
    if(input.writerChoice!==undefined&&input.writerChoice!==(row.source_snapshot?.horoscopeWriterChoice??'current'))writingRow={...writingRow,source_snapshot:{...writingRow.source_snapshot,horoscopeWriterChoice:input.writerChoice}};
    if(!operation){
      const profiles=await listStudioWritingProfiles(params=>adminFetchJson(`${url}?${params}`,{headers}));
      const latest=profiles.find(p=>p.profile.period===row.sections.horoscopeEdition.window.period);
      if(latest?.id&&horoscopeCanonicalJson(latest)!==horoscopeCanonicalJson(row.source_snapshot?.studioWritingProfile??null)){
        writingRow={...writingRow,source_snapshot:{...writingRow.source_snapshot,studioWritingProfile:latest}};
      }
    }
    if(row.sections.horoscopeEdition.window.period==='weekly'&&!operation){
      // A running approval keeps its frozen comparison. Only a free new plan
      // refreshes history; polling never replays a provider request.
      if(batch?.status!=='running'&&(input.action==='prepare'||!writingRow.source_snapshot?.weeklyComparison)){
        const weeklyComparison=await loadWeeklyPriorEditions(writingRow);
        if(horoscopeCanonicalJson(weeklyComparison)!==horoscopeCanonicalJson(writingRow.source_snapshot?.weeklyComparison??null))
          writingRow={...writingRow,source_snapshot:{...writingRow.source_snapshot,weeklyComparison}};
      }
      if(writingRow.source_snapshot?.weeklyComparison)assertWeeklyPriorEditions(writingRow.source_snapshot.weeklyComparison,writingRow);
    }
    const seasonalSourceRows=await loadHoroscopeSeasonalSources(row.facts?.horoscopeBrief?.brief);
    const writerChoice=writingRow.source_snapshot?.horoscopeWriterChoice??'current';
    const writerConfig=horoscopeWriterConfig(writerChoice,row.sections.horoscopeEdition.window.period);
    const writerModels=horoscopeWriterOptions(process.env);
    const writerAvailable=writerModels.find((writer:any)=>writer.id===writerChoice)?.available;
    let prepared=prepareHoroscopeWriting(writingRow,{feedbackReceipt,explicitFeedback,seasonalSourceRows,writerSelection:writerChoice==='current'?null:writerConfig});
    const editorial=row.source_snapshot?.horoscopeGeneration?.weeklyEditorial;
    if(input.action==='save-weekly-concern'){
      if(prepared.edition.window.period!=='weekly')throw new AdminHttpError(400,'Concern edits are Weekly only.');
      if(operation||editorial?.pending||batch?.status==='running')throw new AdminHttpError(409,'Finish or pause generation before editing concerns.');
      if(writingRow!==row||input.approvedPlanHash!==prepared.planHash)
        throw new AdminHttpError(409,'The writing plan changed. Reopen and review the current plan before saving concerns.');
      const concern=input.concern,keys=['coreConcern','stakes','distinctiveObservation'];
      if(!concern||typeof concern!=='object'||Array.isArray(concern)||Object.keys(concern).sort().join()!==[...keys].sort().join()
        ||keys.some(key=>typeof concern[key]!=='string'||!concern[key].trim()||concern[key].length>5000)
        ||!editorial?.plan?.concerns?.some((entry:any)=>entry.sign===input.sign))
        throw new AdminHttpError(400,'Choose a planned sign and enter its concern, stakes and observation (up to 5,000 characters each).');
      const previous=editorial.plan,editedAt=new Date().toISOString();
      const {error:previousError,...previousFields}=previous;
      const editedPlan={...previousFields,status:'owner-edited',ownerApproved:false,promotionAuthorized:false,ownerEdits:{...previous.ownerEdits,[input.sign]:concern},
        concerns:previous.concerns.map((entry:any)=>entry.sign===input.sign?{...entry,...concern}:entry),editedAt,editedBy:actor};
      const generation={...row.source_snapshot.horoscopeGeneration,weeklyEditorial:{...editorial,plan:editedPlan,review:null},
        weeklyEditorialHistory:[...(row.source_snapshot.horoscopeGeneration.weeklyEditorialHistory??[]),{outcome:'owner-edited',previousPlan:previous,previousReview:editorial.review??null,sign:input.sign,editedAt,editedBy:actor}],
        ...(batch?.status==='paused'?{batch:{...batch,status:'cancelled'}}:{})};
      const editedRow={...row,source_snapshot:{...row.source_snapshot,horoscopeGeneration:generation}};
      const updated=prepareHoroscopeWriting(editedRow,{feedbackReceipt,explicitFeedback,seasonalSourceRows,writerSelection:writerChoice==='current'?null:writerConfig});
      editedPlan.scopeHash=previous.scopeHash===prepared.planHash?updated.planHash:previous.scopeHash;
      await persist({source_snapshot:editedRow.source_snapshot});
      return reply(200,{ok:true,rows:[row],plan:{...horoscopePlanPreview(updated),writerChoice,writerModel:writerConfig.model,writerModels},configured:writerAvailable});
    }
    if(weeklyPlanCurrent(editorial,prepared.planHash))prepared={...prepared,weeklyBatchPlan:editorial.plan};
    if(input.action==='export')return reply(200,{ok:true,writingExport:horoscopeWritingExport(prepared,writingRow)});
    if(['plan-weekly','review-weekly'].includes(input.action)){
      if(writingRow!==row)await persist({source_snapshot:writingRow.source_snapshot});
      return await weeklyEditorialOperation({action:input.action,row,persist,prepared,actor,approvedPlanHash:input.approvedPlanHash});
    }
    if(input.action==='review-daily'){
      if(writingRow!==row)await persist({source_snapshot:writingRow.source_snapshot});
      return await dailyEditorialOperation({action:input.action,row,persist,prepared,actor,approvedPlanHash:input.approvedPlanHash});
    }
    if(recoverMonthlyPlan){
      if(prepared.planHash!==failed.operation.planHash||prepared.edition.passages.some((p:any)=>p.sign==='overview'&&(p.headline.trim()||p.body.trim())))throw new AdminHttpError(409,'The saved plan uses earlier instructions or content. Review the current writing plan before generating. Your saved readings are kept.');
      if(!apiKey)throw new AdminHttpError(503,'The horoscope writer is not connected. Restore its server API key to retrieve this plan.');
      const result=await monthlyHoroscopeOperation({action:'recover',row,persist,apiKey,actor});
      return reply(result.status,result.payload);
    }
    if(input.action==='prepare'){
      if(batch?.status==='paused'&&prepared.planHash!==batch.planHash){
        writingRow={...writingRow,source_snapshot:{...writingRow.source_snapshot,horoscopeGeneration:{...writingRow.source_snapshot.horoscopeGeneration,batch:{...batch,status:'cancelled'}}}};
      }
      if(writingRow!==row){
        await persist({source_snapshot:writingRow.source_snapshot});
        if(horoscopeCanonicalJson(row.source_snapshot)!==horoscopeCanonicalJson({...writingRow.source_snapshot,
          ...(['daily','weekly'].includes(row.sections.horoscopeEdition.window.period)?{horoscopeStorageWriteId:row.source_snapshot.horoscopeStorageWriteId}:{})}))throw new AdminHttpError(502,'The latest writing instructions could not be confirmed. Reopen this edition before continuing.');
      }
      return reply(200,{ok:true,rows:[row],plan:{...horoscopePlanPreview(prepared),writerChoice,writerModel:writerConfig.model,writerModels},configured:writerAvailable});
    }
    if(!writerAvailable)throw new AdminHttpError(503,'The selected writing model or its review connection is unavailable. No replacement model was used.');
    if(input.action==='start-batch'){
      const daily=prepared.edition.window.period==='daily';
      if(!daily&&prepared.edition.window.period!=='weekly')throw new AdminHttpError(400,'Batch generation is Daily or Weekly only.');
      if(daily&&operation)throw new AdminHttpError(409,'Finish the existing Daily sign request before approving a new batch and its full-set review.');
      if(input.approvedPlanHash!==prepared.planHash)throw new AdminHttpError(409,'The writing plan changed. Review it before generating.');
      if(batch?.status==='running')return reply(200,{ok:true,rows:[row]});
      const signs=horoscopePendingReadings(prepared.edition,row.source_snapshot?.horoscopeGeneration).map((p:any)=>p.sign);
      if(operation&&!signs.includes(operation.sign))signs.unshift(operation.sign);
      if(!signs.length)throw new AdminHttpError(409,'The remaining readings need editing or explicit recovery.');
      const generation=row.source_snapshot?.horoscopeGeneration??{};
      const upgraded=!daily&&(!operation||editorial?.version===WEEKLY_BATCH_EDITORIAL);
      const next={id:randomUUID(),status:'running',planHash:prepared.planHash,signs,attempted:operation?[operation.sign]:[],actor,approvedAt:new Date().toISOString(),writerChoice,error:null,
        ...(daily?{editorialVersion:DAILY_BATCH_EDITORIAL}:upgraded?{editorialVersion:WEEKLY_BATCH_EDITORIAL}:{})};
      const weeklyEditorial=upgraded?{version:WEEKLY_BATCH_EDITORIAL,
        plan:weeklyPlanCurrent(editorial,prepared.planHash)?editorial.plan:editorial?.plan?.ownerEdits?{ownerEdits:editorial.plan.ownerEdits}:null,review:null,pending:null}:editorial;
      await persist({source_snapshot:{...writingRow.source_snapshot,horoscopeGeneration:{...generation,
        ...(daily?{dailyEditorial:{version:DAILY_BATCH_EDITORIAL,review:null,pending:null}}:{weeklyEditorial}),
        batch:next,batches:batch?[...(generation.batches??[]),batch]:(generation.batches??[])}}});
      return reply(202,{ok:true,rows:[row],pending:true});
    }
    const sign=input.sign;
    if(!horoscopeReadingSigns(prepared.edition).includes(sign))throw new AdminHttpError(400,'Choose a reading.');
    if(row.source_snapshot?.horoscopeGeneration?.heldRequests?.[sign])throw new AdminHttpError(409,'This reading has an interrupted request with an unknown outcome. Continue the other readings or explicitly release this request before retrying.');
    if(row.source_snapshot?.horoscopeGeneration?.candidateHolds?.[sign])throw new AdminHttpError(409,'This reading has a saved draft awaiting your review. Edit or reject it before generating a replacement.');
    const passage=prepared.edition.passages.find((p:any)=>p.sign===sign);
    if(passage.headline.trim()||passage.body.trim())throw new AdminHttpError(409,'This sign already contains writing. Reject the reading in Review before generating a replacement.');
    const planHash=input.approvedPlanHash;
    if(planHash!==prepared.planHash)throw new AdminHttpError(409,'The writing plan or its sources changed. Review the current plan before generating.');
    if(prepared.edition.window.period==='weekly'&&editorial?.version===WEEKLY_BATCH_EDITORIAL&&!weeklyPlanCurrent(editorial,planHash))
      throw new AdminHttpError(409,'Plan twelve distinct Weekly concerns before drafting this sign.');
    if(prepared.edition.window.period==='monthly'&&sign==='overview'){
      const result=await monthlyHoroscopeOperation({action:'generate',row,persist,prepared,apiKey,actor});
      return reply(result.status,result.payload);
    }
    if(prepared.edition.window.period==='seasonal'){
      const result=await seasonalEditorialOperation({action:'generate',row,persist,prepared,sign,apiKey,actor});
      return reply(result.status,result.payload);
    }
    const config=writerConfig;
    if(!operation) {
      const previousReadings=horoscopePreviousReadings(row,sign);
      if(previousReadings)prepared={...prepared,previousReadings};
      const entry=prepared.entries.find((e:any)=>e.sign===sign);
      operation={id:randomUUID(),sign,planHash,startedAt:new Date().toISOString(),actor,config,responseId:null,state:'starting',
        reviewVersion:HOROSCOPE_RHETORICAL_REVIEW,
        outputFormat:null,
        validationCorrections:entry.validationCorrections,
        receipt:{version:horoscopeWritingVersionFor(prepared.edition.window.period),outputFormat:null,planHash,sign,sourceHash:prepared.sourceHash,sourceIds:entry.sourceIds,seasonalMeaning:entry.seasonalMeaning,profileHash:hash(prepared.writingProfile),argumentHash:entry.argumentOutline.outlineHash,feedback:prepared.feedbackReceipt,...(previousReadings?{previousReadings}:{}),ownerApproved:false,promotionAuthorized:false}};
    }
    let payload:any;
    const writerClient=Object.assign(async({role,instructions,input:prompt,schema,reviewEvidence,ownerEvidence,dailyValidationSources}:any)=>{
        const request=buildHoroscopeProviderRequest({config:operation.config,role,input:prompt,schema,instructions});
        const dispatchedRequest=await hydrateWritingFeedbackRequest(request,operation.receipt.feedback);
        const providerRequest=ownerEvidence?horoscopeProviderRequestSnapshot({config:operation.config,role,request,instructions}):null;
        operation={...operation,requestHash:hash({request:dispatchedRequest,instructions}),reviewEvidence,
          ...(dailyValidationSources?{dailyValidationSources}:{}),
          ...(ownerEvidence?{receipt:{...operation.receipt,ownerEvidence:{...ownerEvidence,providerRequest,providerRequestHash:hash(providerRequest)}}}: {})};
        // Native streams already have a stable local ID. Save it atomically with
        // the reservation, before dispatch. No second write races the result.
        const reservedStreamId=prepared.edition.window.period==='weekly'?horoscopeStreamId(operation):null;
        if(reservedStreamId)operation={...operation,responseId:reservedStreamId,state:'running'};
        // Finish prompt/evidence preparation before reserving. One conditional
        // save contains the complete identity; a failed save never dispatches.
        stage='reserve';
        const generation=row.source_snapshot?.horoscopeGeneration??{};
        const failures=generation.failures??[],legacy=generation.lastError;
        await persist({source_snapshot:{...writingRow.source_snapshot,horoscopeGeneration:{...generation,active:operation,lastError:null,
          ...(batchId?{batch:{...generation.batch,attempted:[...generation.batch.attempted,sign]}}:{}),
          failures:legacy&&!failures.some((failure:any)=>failure.operation?.id===legacy.operation?.id)?[...failures,legacy]:failures}}});
        stage='dispatch';dispatchAttempted=true;
        const {response,payload:result}=await startHoroscopeResponse({config:operation.config,role,request:dispatchedRequest,instructions,context:{period:row.sections.horoscopeEdition.window.period,contentKey:row.content_key,editionId:row.id,operationId:operation.id,requestHash:operation.requestHash,...(reservedStreamId?{deadline:invocationDeadline,weekly:true}:{})}});
        payload=result;
        if(!response.ok) {
          if(response.status>=400&&response.status<500)readHoroscopeProviderResult({...payload,status:'failed'},{format:operation.outputFormat});
          throw new AdminHttpError(503,'The writer request outcome is unknown. Reopen this edition before retrying.');
        }
        if(!isHoroscopeResponseId(operation.config,payload.id))throw new AdminHttpError(502,'The writer did not confirm a response ID. Reopen this edition before retrying.');
        operation={...operation,responseId:payload.id,state:'running'};
        stage='save_response';
        if(!reservedStreamId)await persist({source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...row.source_snapshot.horoscopeGeneration,active:operation}}});
      
      if(['queued','in_progress'].includes(payload.status))throw new Pending();
      return readHoroscopeProviderResult(payload,{format:operation.outputFormat});
    },{provider:operation.config.provider,model:operation.config.model,reasoningEffort:operation.config.reasoningEffort,billed:input.action==='generate'});
    try {
      const result=await writeHoroscopeSign(prepared,sign,{approvedPlanHash:planHash,writerClient,approvalReference:`horoscope-generation/${row.id}/${operation.id}`});
      const edition={...prepared.edition,passages:prepared.edition.passages.map((p:any)=>p.sign===sign?{...p,headline:result.headline,body:result.body}:p)};
      const receipt={...result.receipt,...(operation.receipt.previousReadings?{previousReadings:operation.receipt.previousReadings}:{}),...(operation.receipt.ownerEvidence?{ownerEvidence:operation.receipt.ownerEvidence}:{}),outputFormat:operation.outputFormat,operationId:operation.id,responseId:operation.responseId,requestHash:operation.requestHash,config:operation.config,usage:payload?.usage??null,completedAt:new Date().toISOString(),lint:result.lint,report:result.report};
      if(horoscopePunctuationFindings(result).length)return await holdForPunctuation({headline:result.headline,body:result.body},receipt);
      if(operation.dailyValidationSources){const held=await holdForDailyRules({headline:result.headline,body:result.body},receipt);if(held)return held;}
      if(supportedHoroscopeReview(operation.reviewVersion)){
        const reviewed=await queueHoroscopeReview({row,persist,operation,candidate:{headline:result.headline,body:result.body},receipt});
        return reply(reviewed.status,reviewed.payload);
      }
      const patch={status:'DRAFT',sections:{horoscopeEdition:edition},body:horoscopeEditionBody(edition),source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...row.source_snapshot.horoscopeGeneration,active:null,lastError:null,readings:{...row.source_snapshot.horoscopeGeneration?.readings,[sign]:receipt}}}};
      assertHoroscopeRow({...row,...patch});await persist(patch);
      return reply(200,{ok:true,rows:[row],pending:false});
    } catch(error) {
      if(error instanceof Pending)return reply(202,{ok:true,rows:[row],pending:true});
      if(error instanceof HoroscopeProviderFailure)return await recordFailure(error);
      const detail=diagnostic(error);
      console.error('horoscope_startup_interrupted',{operationId:operation.id,sign, ...detail});
      // Preserve a returned response ID even if its first save failed. Retrying
      // this conditional storage save cannot start another provider request.
      if(dispatchAttempted){
        operation={...operation,startupDiagnostic:detail};
        try{
          const generation=row.source_snapshot.horoscopeGeneration;
          if(operation.responseId){
            await persist({source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...generation,active:operation}}});
            return reply(202,{ok:true,rows:[row],pending:true});
          }
          const held={...operation,interruptedAt:new Date().toISOString(),outcome:'unknown'};
          await persist({source_snapshot:{...row.source_snapshot,horoscopeGeneration:{...generation,active:null,
            heldRequests:{...generation.heldRequests,[sign]:held},interruptions:[...(generation.interruptions??[]),held]}}});
          return reply(200,{ok:true,rows:[row],pending:false,recovery:'uncertain'});
        }catch{/* A conflict or unavailable storage is reconciled by the client. */}
      }
      if(!dispatchAttempted&&stage==='reserve')Object.assign(error as object,{dispatchNotStarted:true});
      throw error;
    }
  }catch(error) {
    if(['WEEKLY_PREVIOUS_READINGS_TOO_LARGE','DAILY_PREVIOUS_READINGS_TOO_LARGE'].includes((error as any)?.code))return reply(409,{ok:false,dispatchNotStarted:true,error:(error as Error).message});
    if((error as any)?.code==='SEASONAL_MEANING_UNAVAILABLE')return reply(409,{ok:false,error:(error as Error).message});
    const status=adminErrorStatus(error);
    return reply(status,{ok:false,...((error as any)?.dispatchNotStarted?{dispatchNotStarted:true}:{}),error:error instanceof AdminHttpError?error.message:'Generation could not complete. Reopen the edition to recover its saved progress; no reading was published.'});
  }
}
