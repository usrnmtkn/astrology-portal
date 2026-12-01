import type {LocationInput} from '../types';
import {getInitialSkySelection} from './skySelection';
import {isInitialSkyReaderHash} from './initialSkyRoute.mjs';
import {rememberStudioReturnPath} from './studioAuthReturn';
import {ASTROLOGY_CALCULATION_CONTRACT} from './astrologyFacts';
import {withRequestDeadline} from './requestDeadline';

type Transport={day:string;location:LocationInput;at:string;live:boolean;key:string;startedAt:number;request:Promise<unknown>};
type PrimedWindow=Window & {__tldrInitialSkyTransport?:Transport};
const sourceBundleCacheKey = "tldrastro:initialSkySourceBundle/v1";
const sourceBundleTagPattern = /^[a-f0-9]{64}$/u;

export function retainInitialSkySourceBundle(tag: unknown, publications: unknown[], sources: unknown[]) {
  if (typeof tag !== "string" || !sourceBundleTagPattern.test(tag)) return;
  const retain = () => {
    try { sessionStorage.setItem(sourceBundleCacheKey, tag + JSON.stringify([publications, sources])); }
    catch { /* An unavailable cache cannot affect reader readiness. */ }
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(retain);
  else setTimeout(retain, 0);
}

async function fetchInitialSkyReader(key: string, signal: AbortSignal) {
  let cached: string | null = null;
  // Only another fully verified response may keep this proof for a later load.
  try {
    cached = sessionStorage.getItem(sourceBundleCacheKey);
    if (cached) sessionStorage.removeItem(sourceBundleCacheKey);
  } catch { cached = null; }
  const tag = cached?.slice(0, 64);
  const response = await fetch("/api/sky-reader?" + key, {
    signal,
    priority: "high",
    headers: tag && sourceBundleTagPattern.test(tag) ? { "x-sky-reader-bundle": tag } : {}
  });
  if (!response.ok) throw new Error("Initial Sky transport unavailable.");
  const payload = await response.json();
  const reader = payload?.initialReader;
  if (reader?.reuseSourceBundle === true && cached && reader.sourceBundleTag === tag) {
    try {
      const [publications, sources] = JSON.parse(cached.slice(64));
      Object.assign(reader, { publications, sources });
    } catch { /* The existing content loader handles unverifiable reader data. */ }
  }
  return payload;
}

export function matchingInitialSkyTransport(day:string,location:LocationInput,live:boolean) {
  if(typeof window==='undefined')return null;
  const value=(window as PrimedWindow).__tldrInitialSkyTransport;
  return value&&value.day===day&&value.live===live&&value.location.latitude===location.latitude
    &&value.location.longitude===location.longitude&&value.location.timeZone===location.timeZone
    &&performance.now()-value.startedAt<8_000?value:null;
}
export function takeInitialSkyTransport(key:string){
  if(typeof window==='undefined')return null;
  const value=(window as PrimedWindow).__tldrInitialSkyTransport;
  if(!value||value.key!==key||performance.now()-value.startedAt>=8_000)return null;
  delete (window as PrimedWindow).__tldrInitialSkyTransport;
  return value;
}
/** Run from the small inline head entry. Selection and deadlines are the same
 * existing helpers; the normal API client still validates every fact and source
 * before App can adopt a result. No writer or private account request starts.
 */
export function primeInitialSkyTransport(){
  if(typeof window==='undefined')return;
  const url=new URL(window.location.href);
  if(url.pathname!=='/'||!isInitialSkyReaderHash(url.hash)||url.searchParams.get('auth')==='login'
    ||url.searchParams.has('code')||url.hash&&!/^#\/?sky\/?$/u.test(url.hash)||rememberStudioReturnPath())return;
  if((window as PrimedWindow).__tldrInitialSkyTransport)return;
  const {day,location,live,date}=getInitialSkySelection();
  const at=date.toISOString();
  const key=new URLSearchParams({at,lat:String(location.latitude),lon:String(location.longitude),
    timeZone:location.timeZone||'UTC',version:ASTROLOGY_CALCULATION_CONTRACT.calculationVersion,detail:'placements'}).toString();
  const startedAt=performance.now();
  const request=withRequestDeadline(signal=>fetchInitialSkyReader(key,signal),{timeoutMs:8_000,cancelOnNavigation:true});
  const transport={day,location,at,live,key,startedAt,request};
  (window as PrimedWindow).__tldrInitialSkyTransport=transport;
  void request.catch(error=>{
    if(error?.name==='AbortError'&&(window as PrimedWindow).__tldrInitialSkyTransport===transport)
      delete (window as PrimedWindow).__tldrInitialSkyTransport;
  });
  window.dispatchEvent(new Event('tldr:sky-bootstrap-started'));
}
