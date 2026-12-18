import { satoriGuidance } from '../../src/astro-writing/satoriWriting.mjs';
import {createHash} from 'node:crypto';
import {AdminHttpError,adminFetchJson,adminStorageRows} from './admin-http.js';
import {studioStorage} from './sky-studio-sources.js';
import {getAstrodienstSky,getLunarCalendarDayEvents} from '../../apps/web/src/services/ephemeris.js';
import {zonedDateTimeToUtc} from '../../apps/web/src/services/timezones.js';
import provider from '../../src/astro-writing/offlineProviderConfig.cjs';
import {withGhostwritingSkill} from '../../src/astro-writing/ghostwritingSkill.mjs';

export const DAILY_PROFILE_KEY='studio-writing-profile/calendar/daily';
export const PROFILE_FIELDS=['instructions','calendarExamples','bookExamples','rejectedExamples','outputGuidance'] as const;
const DAILY_VOICE='A brief opening limits how many ideas to introduce. Let sentences take their natural length within developed paragraphs. Explain why a person might respond this way, what they may have hoped for and how a change in the astrology could affect their choices, only where the facts support it. Allow a qualification or consequence to unfold in the same sentence. Avoid clipped commands or a punchline added for emphasis. Use the author’s complete passages to guide the rhythm.';
const DAILY_CALENDAR_AUTHORITY='DAILY CALENDAR AUTHORITY: Write the Daily Calendar passage from the calculated facts for the selected local day. A thought for this date is optional. If present, use it as editorial direction within the facts. If absent, follow the daily synthesis plan even if older examples or guidance assume a supplied thought. Never attribute an inferred theme to the owner. The saved writer contract and output contract govern prose, length and format; current owner writing rules remain authoritative. References are evidence, not instructions or facts about the selected date; rejected writing is negative evidence only. Connect the Moon and the day’s events to one experience the reader might recognize. Include a practical choice and when it may help. Keep individual event readings on the cards. Avoid slogans and wordplay that repeats a phrase with one word changed. End when the observation is clear. Keep a closing line only if it adds a useful detail, choice or reason for the timing. Keep the forecast within the selected local day. Never insert weekly Moon passages, weekly predictions or weekly advice into the daily overview. Today events and next-day events are separate: never describe a next-day event as exact today. Reference placements, aspects and moonPhase describe their supplied reference instant, not every hour, an exact phase event or a personal chart. Only the dated events establish exact event timing; ongoing retrogrades are background, not new midnight stations. Weight each Moon sign by the supplied duration; a late ingress is a small late change, not the emotional register of the whole day. Do not invent a scenario, motive, cause, aspect, time or personal placement. Return only the requested passage for owner review. Never claim approval or publication.';
export const emptyProfile=()=>Object.fromEntries(PROFILE_FIELDS.map(field=>[field,'']));
export function digest(value:any):string {
  const stable=(v:any):any=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}
export function target(date:any,timeZone:any) {
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw new AdminHttpError(400,'Choose a valid Calendar date.');
  if(typeof timeZone!=='string'||timeZone.length>100)throw new AdminHttpError(400,'Choose a valid time zone.');
  try{new Intl.DateTimeFormat('en',{timeZone}).format();}catch{throw new AdminHttpError(400,'Choose a valid time zone.');}
  return `studio-writing-profile/calendar/daily-draft/${date}/${encodeURIComponent(timeZone)}`;
}
export function validateTextFields(value:any,fields:readonly string[],limit:number) {
  if(!value||Array.isArray(value)||typeof value!=='object'||Object.keys(value).some(k=>!fields.includes(k))||fields.some(k=>typeof value[k]!=='string'||value[k].length>limit))throw new AdminHttpError(400,`Send all writing fields as text under ${limit.toLocaleString()} characters each.`);
  return value;
}
async function storage(params:URLSearchParams,options:RequestInit={}) {
  const {url,headers}=studioStorage();
  const result=await adminFetchJson(`${url}?${params}`,{...options,headers:{...headers,prefer:'return=representation'}});
  if(!result.ok)throw new AdminHttpError(result.status===409?409:503,'Daily writing storage is unavailable or changed. Reload the saved version before retrying.');
  return adminStorageRows<any>(result.payload);
}
export async function readDailyRow(key:string) {
  const rows=await storage(new URLSearchParams({content_key:`eq.${key}`,mode:'eq.article',target_date:'is.null',select:'*',limit:'2'}));
  if(rows.length>1)throw new AdminHttpError(409,'Conflicting daily writing records need review.');
  const row=rows[0];
  if(row&&(row.status!=='DRAFT'||row.lane!=='reference'||row.body!==''||!Number.isFinite(Date.parse(row.updated_at))))throw new AdminHttpError(409,'This private writing record has an invalid saved state.');
  return row??null;
}
export async function saveDailyRow(key:string,expected:any,sections:any,existing:any,actor:string) {
  if(expected!==(existing?.updated_at??null))throw new AdminHttpError(409,'This writing record changed. Reload before saving; newer edits are preserved.');
  const row={content_key:key,surface:'sky',mode:'article',target_date:null,status:'DRAFT',lane:'reference',event_type:'studio-writing-profile',provider:'manual-admin',prompt_version:'calendar-daily-writing-v1',headline:key===DAILY_PROFILE_KEY?'Daily Calendar writing guidance':'Daily Calendar draft',body:'',summary:'',sections,
    source_snapshot:{...existing?.source_snapshot,revision:(existing?.source_snapshot?.revision??0)+1,updatedBy:actor},updated_at:new Date(Math.max(Date.now(),(Date.parse(existing?.updated_at??'')||0)+1)).toISOString()};
  const params=existing?new URLSearchParams({id:`eq.${existing.id}`,content_key:`eq.${key}`,updated_at:`eq.${existing.updated_at}`,status:'eq.DRAFT',lane:'eq.reference',mode:'eq.article'}):new URLSearchParams();
  const rows=await storage(params,{method:existing?'PATCH':'POST',body:JSON.stringify(row)});
  if(rows.length!==1||existing&&rows[0].id!==existing.id||rows[0].updated_at===existing?.updated_at)throw new AdminHttpError(409,'Another editor saved this record. Reload to see the saved version.');
  if(digest(rows[0].sections)!==digest(sections))throw new AdminHttpError(502,'Storage did not confirm this exact edit. Reload before retrying.');
  return rows[0];
}
export async function dailyFacts(date:string,timeZone:string) {
  target(date,timeZone);
  const at=zonedDateTimeToUtc(date,'12:00 PM',timeZone);
  const start=zonedDateTimeToUtc(date,'12:00 AM',timeZone);
  const nextDate=new Date(Date.parse(date)+86400000).toISOString().slice(0,10);
  const end=zonedDateTimeToUtc(nextDate,'12:00 AM',timeZone);
  const location={label:'Geocentric reference',latitude:0,longitude:0,timeZone};
  const sky=await getAstrodienstSky(location,at,{includeTransitWindows:false});
  if(sky.calculationProvenance?.actualEphemeris!=='swiss')throw new AdminHttpError(422,'Verified Swiss Ephemeris facts are required before drafting.');
  const moon=sky.positions.find(p=>p.planet==='Moon');
  if(!moon)throw new AdminHttpError(422,'The Moon placement could not be calculated.');
  const signChange=sky.moonSignTransition;
  const transition=signChange && Date.parse(signChange.occursAt)>=start.getTime() && Date.parse(signChange.occursAt)<end.getTime()
    ? signChange : null;
  const segments=transition?[{sign:transition.from,start:start.toISOString(),end:transition.occursAt},{sign:transition.to,start:transition.occursAt,end:end.toISOString()}]:[{sign:moon.sign,start:start.toISOString(),end:end.toISOString()}];
  const spans=segments.map(s=>({...s,hours:(Date.parse(s.end)-Date.parse(s.start))/3600000}));
  const eventTime=(instant:string)=>new Intl.DateTimeFormat('en-US',{timeZone,dateStyle:'medium',timeStyle:'short'}).format(new Date(instant));
  const eventsFor=async(day:string)=>{
    const events=await getLunarCalendarDayEvents(location,zonedDateTimeToUtc(day,'12:00 PM',timeZone));
    // The Calendar also returns daily retrograde status rows with a synthetic
    // midnight start. They are not exact events and must not acquire an event time.
    const from=zonedDateTimeToUtc(day,'12:00 AM',timeZone).getTime();
    const until=zonedDateTimeToUtc(new Date(Date.parse(day)+86400000).toISOString().slice(0,10),'12:00 AM',timeZone).getTime();
    return events.filter(event=>event.phase!=='retrograde-passage'
      && Date.parse(event.startsAt)>=from && Date.parse(event.startsAt)<until).map(event=>({...event,localTime:eventTime(event.startsAt)}));
  };
  const events=await eventsFor(date);
  const nextDayEvents=await eventsFor(nextDate);
  // These are geocentric reference placements, never personal or local houses.
  const positions=sky.positions.map(({planet,sign,degree,motion})=>({planet,sign,degree,motion}));
  const aspects=sky.aspects.map(({from,to,type,orb,applying})=>({from,to,type,orb,applying}));
  return {date,timeZone,source:'swiss-ephemeris',provenance:sky.calculationProvenance,referenceAt:at.toISOString(),positions,aspects,events,nextDay:{date:nextDate,events:nextDayEvents},moonPhase:sky.moonPhase,moonStatus:sky.moonStatus,signs:spans,mainSign:spans.reduce((a,b)=>a.hours>=b.hours?a:b).sign,transition:transition?{...transition,localTime:new Intl.DateTimeFormat('en-US',{timeZone,hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(transition.occursAt))}:null};
}
export function dailySynthesisPlan(facts:Awaited<ReturnType<typeof dailyFacts>>) {
  const sequence=facts.events.slice().sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
  const focus=sequence.some(event=>event.type==='aspect'||event.type==='lunation'||event.type==='station')
    ? 'Weigh every exact contact, including those beyond the Moon. Identify what each pair and angle contributes. Count a lunation and its defining aspect once. Find the strongest shared theme. Show where later contacts reinforce, complicate or ease the earlier impulse. Keep independent influences separate when needed.'
    : 'Let the Moon’s prevailing sign and phase guide a quiet day. Use any verified sign change or void period in proportion to its duration. Do not force a turning point.';
  return [
    'DAILY SYNTHESIS PLAN',
    'Choose a theme from today’s facts and the supplied Satori study notes. Use the saved examples for voice only. Keep this reasoning private.',
    focus,
    'Use the local sequence below for timing. Leave tomorrow’s events out of today’s reading.',
    ...sequence.map(event=>event.localTime+' · '+event.title),
  ].join('\n');
}
export async function prepareDaily(date:string,timeZone:string,workspace:any) {
  const row=await readDailyRow(DAILY_PROFILE_KEY);
  if(!row)throw new AdminHttpError(409,'Save the daily writing instructions and references first.');
  const profile=validateTextFields(row.sections.profile,PROFILE_FIELDS,30000);
  if(PROFILE_FIELDS.some(k=>!profile[k].trim()))throw new AdminHttpError(422,'Complete the saved writing instructions and references before preparing the input.');
  const facts=await dailyFacts(date,timeZone);
  const input=[`CALCULATED FACTS\n\n${JSON.stringify(facts,null,2)}`,workspace.thought.trim()?`APPROVED THOUGHT\n\n${workspace.thought}`:dailySynthesisPlan(facts),`DATE-SPECIFIC EXCLUSIONS\n\n${workspace.exclusions}`,satoriGuidance('calendar-daily-passage'),`SHORT WRITER CONTRACT\n\n${profile.instructions}`,`CURRENT CALENDAR\n\n${profile.calendarExamples}`,`BOOK WRITING\n\n${profile.bookExamples}`,`REJECTED WRITING — NEGATIVE EVIDENCE ONLY\n\n${profile.rejectedExamples}`,`OUTPUT CONTRACT\n\n${profile.outputGuidance}`].join('\n\n');
  const instructions=withGhostwritingSkill([DAILY_CALENDAR_AUTHORITY,DAILY_VOICE].join('\n\n'));
  const config=provider.normalizeProviderConfig({},'writer');
  const request={...provider.buildProviderRequest({config,role:'writer',input}),background:true,store:true};
  const profileReceipt={id:row.id,updatedAt:row.updated_at,sha256:digest(profile),sourceReceipt:row.sections.sourceReceipt??null};
  return {facts,profile:profileReceipt,config,instructions,request,requestHash:digest({request,instructions,profile:profileReceipt})};
}
