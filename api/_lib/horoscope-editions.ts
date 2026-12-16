import {validateHoroscopeWindow} from '../../src/shared/horoscopeWindow.mjs';
import {hasExactStudioOwnerApproval} from './studio-owner-publication.js';
import {weeklyEditorialIssue} from '../../src/astro-writing/weeklyBatchEditorial.mjs';
import {dailyEditorialIssue} from '../../src/astro-writing/dailyBatchEditorial.mjs';
import {createHash,createHmac, timingSafeEqual} from 'node:crypto';
import {AdminHttpError} from './admin-http.js';
import {zonedDateTimeToUtc} from '../../apps/web/src/services/timezones.js';
import {HOROSCOPE_PERIODS, HOROSCOPE_SIGNS, HOROSCOPE_EDITION_PREFIX, validateHoroscopeEdition, isHoroscopeEditionKey, horoscopeEditionBody, horoscopeCanonicalJson, canonicalHoroscopeTimeZone} from '../../apps/web/src/content/horoscopeEditions.mjs';
import {PLANETARY_HOROSCOPE_PREFIX,assertPlanetaryHoroscopeRow} from '../../src/shared/planetaryHoroscopes.js';
import {assertSignedPlanetaryEvent} from './planetary-horoscope-facts.js';
import {validatePlanetaryReading} from '../../src/astro-writing/planetaryHoroscopeValidation.mjs';

import {validateHoroscopeReading,horoscopeValidationVersion} from '../../src/astro-writing/horoscopeValidation.mjs';
import {horoscopePunctuationFindings,horoscopeVocabularyFindings} from '../../src/astro-writing/horoscopeEditorialConstraints.mjs';

function signature(brief: unknown) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new AdminHttpError(503, 'Horoscope storage is unavailable.');
  return createHmac('sha256', secret).update('horoscope-brief/v1\n' + horoscopeCanonicalJson(brief)).digest('hex');
}
const addDays = (date: string, days: number) => {const value = new Date(date + 'T12:00:00Z'); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0,10);};
export function horoscopeCivilWindow(period: string, date: string, timeZone: string) {
  const day = new Date(date + 'T12:00:00Z');
  if (!HOROSCOPE_PERIODS.includes(period as any) || !/^\d{4}-\d{2}-\d{2}$/u.test(date) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0,10) !== date
    || day.getUTCFullYear() < 2020 || day.getUTCFullYear() > 2100) throw new AdminHttpError(400, 'Choose a valid horoscope period and date.');
  try {new Intl.DateTimeFormat('en', {timeZone});} catch {throw new AdminHttpError(400, 'Choose a valid time zone.');}
  if (period === 'monthly') return {start:date.slice(0,7)+'-01',end:new Date(Date.UTC(day.getUTCFullYear(),day.getUTCMonth()+1,1)).toISOString().slice(0,10)};
  const start = period === 'weekly' ? addDays(date, -((day.getUTCDay() + 6) % 7)) : date;
  return {start, end:addDays(start, period === 'weekly' ? 7 : 1)};
}
export async function prepareHoroscopeBrief(url: URL) {
  const period = url.searchParams.get('period') ?? 'weekly', date = url.searchParams.get('date') ?? '', requestedZone = url.searchParams.get('timeZone') ?? 'America/New_York';
  let timeZone:string;
  try {timeZone=canonicalHoroscopeTimeZone(requestedZone);} catch {throw new AdminHttpError(400,'Choose a valid time zone.');}
  const civil = horoscopeCivilWindow(period,date,timeZone);
  const referenceDate = ['weekly','monthly'].includes(period) ? civil.start : date;
  const reference = zonedDateTimeToUtc(referenceDate,'12:00 PM',timeZone);
  const {getAstrodienstSky,getSkyPlacementTransitFacts,getHoroscopeCalendarRangeEvents,getHoroscopeRelationalContext} = await import('../../apps/web/src/services/ephemeris.js');
  // Shared sign forecasts use geocentric positions; these coordinates are not a natal chart.
  const location = {label:'Geocentric horoscope calculation',latitude:0,longitude:0,timeZone};
  const sky = await getAstrodienstSky(location,reference,{includeTransitWindows:false});
  if (sky.calculationProvenance?.actualEphemeris !== 'swiss') throw new AdminHttpError(503, 'Verified ephemeris facts are unavailable.');
  const sun = sky.positions.find(position => position.planet === 'Sun');
  if (!sun) throw new AdminHttpError(503, 'Calculated Sun placement is unavailable.');
  let startsAt = zonedDateTimeToUtc(civil.start,'12:00 AM',timeZone).toISOString(), endsAt = zonedDateTimeToUtc(civil.end,'12:00 AM',timeZone).toISOString();
  if (period === 'seasonal') {
    const transit = await getSkyPlacementTransitFacts({planet:'Sun',sign:sun.sign,referenceDate:reference,timeZone});
    startsAt = new Date(transit.transitStart).toISOString(); endsAt = new Date(transit.transitEnd).toISOString();
  }
  // Retain the single-overview contract for existing clients. Studio opts into the full edition.
  const audience = period==='monthly' && url.searchParams.get('monthlySigns')!=='true' ? 'collective' : 'rising';
  const window = validateHoroscopeWindow({period,audience,timeZone,startsAt,endsAt,...(period === 'seasonal' ? {seasonSign:sun.sign.toLowerCase()} : {})});
  const includeAspects = ['weekly','monthly','seasonal'].includes(period);
  const calculatedEvents = (await getHoroscopeCalendarRangeEvents(location,new Date(startsAt),new Date(endsAt),{includeAspects}))
    .filter(event => event.startsAt >= startsAt && event.startsAt < endsAt);
  const relationalContext = period==='seasonal' ? await getHoroscopeRelationalContext(new Date(startsAt),sun.sign,calculatedEvents) : undefined;
  const events = calculatedEvents
    .map(event => ({id:event.id,type:event.type,planet:event.planet ?? null,sign:event.sign ?? event.toSign ?? null,startsAt:event.startsAt,
      title:event.title,...(event.type==='aspect'?{planets:event.planets,aspect:event.aspect,toSign:event.toSign,fromMotion:event.fromMotion,toMotion:event.toMotion}:{}),fromSign:event.fromSign ?? null,direction:event.direction ?? null}));
  const positions = sky.positions.map(position => ({planet:position.planet,sign:position.sign,degree:position.degree,motion:position.motion}));
  const brief = {schema:'horoscope-brief/v1',window,referenceDate,calculatedAt:sky.generatedAt,provenance:sky.calculationProvenance,
    coverage:`Positions at the reference instant; calculated lunations, stations and planetary ingresses within the period. ${includeAspects?'Exact major aspects between the Sun and planets are included.':'Exact aspects are not included.'} ${relationalContext?relationalContext.coverage:'Lunar aspects and multi-planet configurations are not included.'} An event time describes the sky event, not a guaranteed personal event.`,positions,events,...(relationalContext?{relationalContext}:{}),
    signs:HOROSCOPE_SIGNS.map(sign => ({sign,houses:positions.map(position => ({planet:position.planet,house:((HOROSCOPE_SIGNS.indexOf(position.sign.toLowerCase())-HOROSCOPE_SIGNS.indexOf(sign)+12)%12)+1}))}))};
  return {ok:true,brief,signature:signature(brief)};
}
/** Read-only preflight and the final write use the same current-copy checks. */
export function horoscopePublicationIssues(row:Record<string,any>, ownerFinal = hasExactStudioOwnerApproval(row)) {
  if(String(row.content_key??'').startsWith(PLANETARY_HOROSCOPE_PREFIX)){
    const issues:{sign:string|null;category:string;detail:string}[]=[];
    if(row.source_snapshot?.planetaryGeneration?.active)issues.push({sign:null,category:'generation_active',detail:'Retrieve the saved writing request before publishing.'});
    try{
      const readings=assertPlanetaryHoroscopeRow(row,true);
      for(const p of readings.passages)for(const issue of validatePlanetaryReading(p,row.facts.planetaryEvent.event).violations)issues.push({sign:p.sign,category:issue.category,detail:issue.detail});
    }catch(error){issues.push({sign:null,category:'incomplete_reading',detail:(error as Error).message});}
    return issues;
  }
  const edition=validateHoroscopeEdition(row.sections?.horoscopeEdition);
  const generation=row.source_snapshot?.horoscopeGeneration;
  const issues:{sign:string|null;category:string;detail:string}[]=[];
  const batchIssue=weeklyEditorialIssue(row);
  if(batchIssue&&!ownerFinal)issues.push({sign:null,category:'weekly_batch_editorial',detail:batchIssue});
  const dailyIssue=dailyEditorialIssue(row);
  if(dailyIssue&&!ownerFinal)issues.push({sign:null,category:'daily_batch_editorial',detail:dailyIssue});
  if(generation?.active||generation?.batch?.status==='running')issues.push({sign:null,category:'generation_active',detail:'Pause generation and finish the saved request before publishing.'});
  for(const passage of edition.passages) {
    if(!passage.headline.trim()||!passage.body.trim()) {
      issues.push({sign:passage.sign,category:'incomplete_reading',detail:'Save a headline and complete reading before publishing.'});continue;
    }
    if(!ownerFinal&&generation?.candidateHolds?.[passage.sign])issues.push({sign:passage.sign,category:'prose_review',detail:'Edit or reject the saved candidate held for prose review.'});
    const lint=validateHoroscopeReading(passage,row.facts.horoscopeBrief.brief);
    const receipt=generation?.readings?.[passage.sign];
    const bodyHash=createHash('sha256').update(horoscopeCanonicalJson({headline:passage.headline,body:passage.body})).digest('hex');
    // Recompute current facts without mutating historical receipts. Other
    // recorded checks still apply only to the exact text they reviewed.
    const recorded=receipt?.bodyHash===bodyHash?receipt?.lint?.violations??[]:[];
    for(const issue of [...lint.violations,...recorded.filter((issue:any)=>issue.category!=='horoscope_fact_boundary'||receipt?.lint?.version===horoscopeValidationVersion)].filter(()=>!ownerFinal)) {
      if(!issues.some(existing=>existing.sign===passage.sign&&existing.detail===issue.detail))issues.push({sign:passage.sign,category:issue.category,detail:issue.detail});
    }
  }
  return issues;
}
/** An owner decision applies only to the exact approved copy, never to structural checks. */
export function hasHoroscopeValidationOverride(row:Record<string,any>) {
  return hasExactStudioOwnerApproval(row) && row.source_snapshot?.studioOwnerApproval?.horoscopeValidationOverride?.approved === true;
}
export function assertHoroscopeRow(row: Record<string,any>, {enforcePunctuation=false,previous=null}:{enforcePunctuation?:boolean;previous?:Record<string,any>|null}={}) {
  if (!String(row.content_key ?? '').startsWith(HOROSCOPE_EDITION_PREFIX)) return;
  try {
    if(row.content_key.startsWith(PLANETARY_HOROSCOPE_PREFIX)){
      assertPlanetaryHoroscopeRow(row);
      assertSignedPlanetaryEvent(row.facts?.planetaryEvent);
      if(row.status==='LIVE'&&(!hasExactStudioOwnerApproval(row)||row.source_snapshot?.planetaryGeneration?.active))throw new Error('Approve the complete saved readings after generation finishes before publishing.');
      if(row.status==='LIVE'){const issue=horoscopePublicationIssues(row)[0];if(issue)throw new Error(`${issue.sign??'Readings'}: ${issue.detail}`);}
      return;
    }
    const ownerFinal = hasExactStudioOwnerApproval(row);
    const edition = validateHoroscopeEdition(row.sections?.horoscopeEdition,row.status === 'LIVE');
    if (edition.window.period==='monthly' && edition.window.audience==='collective' && previous?.sections?.horoscopeEdition?.window?.audience==='rising') {
      throw new Error('Keep the twelve sign readings with this monthly overview.');
    }
    for(const passage of edition.passages){
      const held=row.source_snapshot?.horoscopeGeneration?.candidateHolds?.[passage.sign];
      if(!ownerFinal&&held&&row.status==='LIVE')throw new Error(`${passage.sign}: This generated reading is held for prose review. Edit or reject its saved candidate before continuing.`);
    }
    // Keep paid drafts editable and let the remaining signs finish. Publication
    // always checks current text, including imports with no generation receipt.
    if(row.status==='LIVE'&&!ownerFinal)for(const passage of edition.passages){
      const issue=horoscopeVocabularyFindings(passage,edition.window.period)[0];
      if(issue)throw new Error(`${passage.sign}: ${issue.detail} Edit this reading before publishing.`);
    }
    if(!ownerFinal&&(enforcePunctuation || row.status==='LIVE'))for(const passage of edition.passages) {
      const old=previous?.sections?.horoscopeEdition?.passages?.find((p:any)=>p.sign===passage.sign);
      if(row.status!=='LIVE'&&old?.headline===passage.headline&&old?.body===passage.body)continue;
      const issue=horoscopePunctuationFindings(passage)[0];
      if(issue)throw new Error(`${passage.sign}: ${issue.detail} Your text has not been replaced.`);
    }
    const packet = row.facts?.horoscopeBrief;
    const expected = signature(packet?.brief);
    if (typeof packet?.signature !== 'string' || !/^[a-f0-9]{64}$/u.test(packet.signature)
      || !timingSafeEqual(Buffer.from(expected),Buffer.from(packet.signature))) throw new Error('Prepare calculated dates and facts before saving this edition.');
    if (JSON.stringify(edition.window) !== JSON.stringify(validateHoroscopeWindow(packet.brief.window))
      || !isHoroscopeEditionKey(row.content_key,edition.window) || row.surface !== 'sky'
      || !(row.mode === 'article' || row.mode === 'studio-draft' && row.event_type === 'horoscope-edition-revision' && row.lane === 'reference' && row.status !== 'LIVE')
      || row.body !== horoscopeEditionBody(edition)) throw new Error('The edition must preserve its calculated dates, identity and complete passages.');
    if(row.status==='LIVE') {
      const issue=horoscopePublicationIssues(row).find(issue=>!hasHoroscopeValidationOverride(row)||issue.category!=='horoscope_fact_boundary');
      if(issue)throw new Error(`${issue.sign?issue.sign+': ':''}${issue.detail} Edit this reading before publishing.`);
    }
  } catch (error) {throw new AdminHttpError(422,(error as Error).message);}
}
