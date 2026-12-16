import {createHash} from 'node:crypto';

import {HOROSCOPE_SIGNS} from '../../apps/web/src/content/horoscopeEditions.mjs';

export const MONTHLY_EVIDENCE_MANIFEST='data/writing/monthly-horoscope-units.json';
const CORPUS_ROOT='packages/astro-knowledge/voice/tldr-astro/fixtures/sky-article-longform/owner-corpus/';
const sha=text=>createHash('sha256').update(text).digest('hex');

/**
 * Complete published overview, before the calendar and individual sign readings.
 * The three designated seasonal essays retain their separate primary roles.
 * Historical astrology remains voice evidence only, never current facts.
 */
export function loadMonthlyHoroscopeEvidence(read){
  const manifest=JSON.parse(read(MONTHLY_EVIDENCE_MANIFEST));
  const corpus=JSON.parse(read(`${CORPUS_ROOT}manifest.json`));
  if(manifest.schema!=='monthly-horoscope-units/v1'||manifest.sources?.length!==1)throw new Error('Monthly owner evidence is incomplete.');
  return manifest.sources.map(record=>{
    const source=Object.values(corpus.cohorts??{}).flat().find(entry=>entry.sourceSlug===record.slug);
    if(record.slug!=='monthly-overview-june-2025'||!source||record.file!==source.file||record.sha256!==source.sha256)throw new Error('Monthly owner source registration changed.');
    const sourcePath=`${CORPUS_ROOT}${source.file}`;
    const article=read(sourcePath),unit=record.overview;
    if(sha(article)!==record.sha256)throw new Error('Monthly owner source integrity failed.');
    if(!unit||!Number.isInteger(unit.start)||!Number.isInteger(unit.end)||unit.start<0||unit.end<=unit.start||unit.end>article.length)throw new Error('Monthly overview evidence is incomplete.');
    const text=article.slice(unit.start,unit.end);
    if(!text.trim()||sha(text)!==unit.sha256||text.split(/\s+/u).length!==unit.wordCount)throw new Error('The complete monthly owner passage changed.');
    const id=`owner-monthly-register:${record.slug}`;
    return {id,sourceId:id,contentKey:id,text,sourcePath,sourceRecordSha256:unit.sha256,sourceSha256:unit.sha256,sourceArticleSha256:record.sha256,wordCount:unit.wordCount,
      family:'sky-article-reference',surface:'sky-article-reference',register:'second_person',planet:'sun',sign:null,
      horoscopeAudienceSign:'overview',horoscopePeriod:'monthly',structuralFunction:'complete same-format monthly overview',
      authorityClass:'owner_authored_final',ownerAuthored:true,ownerApproved:true,useAsPositiveVoiceEvidence:true,
      factUseAuthorized:false,canonical:false,useAsSceneEvidence:false,
      provenance:{manifest:MONTHLY_EVIDENCE_MANIFEST,sourceSlug:source.sourceSlug,start:unit.start,end:unit.end,role:'complete monthly overview register only; historical astrology is not current fact'}};
  });
}

/** Use only complete, existing owner-authorized paragraphs from the verified
 * Monthly article. A missing or rejected paragraph disqualifies the whole unit. */
export function monthlySignExamples(read, overview, voiceEntries) {
  const article=read(overview.sourcePath);
  if(sha(article)!==overview.sourceArticleSha256)throw new Error('Monthly source changed.');
  const headings=[...article.matchAll(/^#### (\w+) & \1 Rising[ \t]*$/gmu)];
  if(headings.length!==12 || headings.some((h,i)=>h[1].toLowerCase()!==HOROSCOPE_SIGNS[i]))throw new Error('The monthly sign sections changed.');
  const eligible=new Map(voiceEntries.filter(e=>e.sourcePath===overview.sourcePath && e.authorityClass==='owner_authored_final'
    && e.ownerAuthored===true && e.ownerApproved===true && e.useAsPositiveVoiceEvidence===true).map(e=>[e.text,e.sourceId]));
  return headings.flatMap((heading,index)=>{
    const sign=HOROSCOPE_SIGNS[index], raw=article.slice(heading.index+heading[0].length,headings[index+1]?.index);
    const text=raw.trim(), start=heading.index+heading[0].length+raw.indexOf(text);
    const sources=text.split(/\n\n+/u).map(para=>eligible.get(para.trim()));
    if(!text||sources.some(id=>!id))return [];
    const id=overview.id+':'+sign;
    return [{...overview,id,sourceId:id,contentKey:id,text,wordCount:text.split(/\s+/u).length,
      sourceRecordSha256:sha(text),sourceSha256:sha(text),horoscopeAudienceSign:sign,
      structuralFunction:'complete same-format monthly sign reading',
      provenance:{...overview.provenance,start,end:start+text.length,sourceIds:sources,role:'complete monthly sign register only. Historical astrology is not current fact.'}}];
  });
}
