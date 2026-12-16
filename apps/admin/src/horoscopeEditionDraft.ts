import {isHoroscopeEditionKey,emptyHoroscopeEdition,horoscopeCanonicalJson,validateHoroscopeEdition,horoscopeEditionKey,horoscopeEditionBody,horoscopeSignLabel,type HoroscopeEdition} from '../../web/src/content/horoscopeEditions.mjs';

export function editionDraft(edition:HoroscopeEdition,brief:unknown,sourceSnapshot:unknown,saved?:any){
  return {...(saved?{id:saved.id,expectedUpdatedAt:saved.updated_at}:{contentKey:horoscopeEditionKey(edition.window),surface:'sky',mode:'article',eventType:'horoscope-edition',provider:'manual-admin',model:'manual',targetDate:null}),status:'DRAFT',lane:'serving',reviewState:null,headline:`${horoscopeSignLabel(edition.window.period)} horoscopes`,body:horoscopeEditionBody(edition),summary:'',sections:{horoscopeEdition:edition},facts:{horoscopeBrief:brief},sourceSnapshot};
}

/** Expand a saved overview only on explicit request. Reopen any private revision first. */
export async function openEditionDraft(params:URLSearchParams,rows:any[],saved:any,
  request:(query:string,body?:unknown)=>Promise<any>,current:()=>boolean){
  const same=(a:unknown,b:unknown)=>horoscopeCanonicalJson(a)===horoscopeCanonicalJson(b);
  const [facts,profiles]=await Promise.all([request('?'+params),request('?writingProfiles=true')]);
  if(!current())return;
  const edition=emptyHoroscopeEdition(facts.brief.window);
  const key=saved?.content_key??horoscopeEditionKey(edition.window);
  const matching=await request('?'+new URLSearchParams({horoscopeEditions:'true',contentKey:key}));
  if(!current())return;
  const existing=matching.rows?.[0]??rows.find(r=>{
    const window=r.sections?.horoscopeEdition?.window;
    return isHoroscopeEditionKey(r.content_key,edition.window)&&same(window,edition.window.period==='monthly'?{...edition.window,audience:window?.audience}:edition.window);
  });
  if(!saved&&existing)return existing;
  if(saved){
    const revision=matching.rows?.find((r:any)=>r.event_type==='horoscope-edition-revision'&&r.status==='DRAFT'&&r.id!==saved.id);
    if(revision)return revision;
    const old=validateHoroscopeEdition(saved.sections.horoscopeEdition);
    if(old.window.period!=='monthly'||old.window.audience!=='collective'||!same(edition.window,{...old.window,audience:'rising'}))throw new Error('Reopen the saved month.');
    edition.passages[0]=old.passages[0];
  }
  const prior=saved?.source_snapshot;
  const data=editionDraft(edition,{brief:facts.brief,signature:facts.signature},{
    horoscopeOutlines:prior?.horoscopeOutlines??{},studioWritingProfile:prior?.studioWritingProfile??profiles.profiles.find((p:any)=>p.profile.period===edition.window.period)??null,editorialImport:prior?.editorialImport??null
  },saved);
  const row=(await request('',data)).rows?.[0];
  if(!row?.id||!row.updated_at||row.status!=='DRAFT'||!isHoroscopeEditionKey(row.content_key,edition.window)
    ||!same(validateHoroscopeEdition(row.sections?.horoscopeEdition),edition)
    ||(saved?.status==='LIVE'&&(row.id===saved.id||row.source_snapshot?.targetRowId!==saved.id)))throw new Error('The edition could not be confirmed. Choose Continue to check for the saved edition before trying again.');
  return row;
}
