import {useMinimumLoading} from "../../hooks/useMinimumLoading";
import {isDisplayRetrograde,skyPointDisplayName} from "../../services/astrologyDisplay";
import type {PlanetPosition} from '../../types';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {FormattedProse} from '../../components/FormattedProse';
import {PageLoading,PageLoadState} from '../../components/PageLoading';
import {pointGlyph,zodiacAssetHref,zodiacSignIconFiles} from '../../components/charts/chartAssets';
import {horoscopeSignLabel} from '../../content/horoscopeEditions.mjs';
import {planetarySlug,planetaryHoroscopeReading,planetaryHoroscopeWindow,usePlanetaryHoroscopeSources} from './usePlanetaryHoroscopeSources';

export default function PlanetaryHoroscope({position,generatedAt,sign,timeZone,previous,next,onBack,onPlanet}:{position:PlanetPosition;generatedAt:string;sign:string;timeZone:string;previous?:PlanetPosition;next?:PlanetPosition;onBack:()=>void;onPlanet:(position:PlanetPosition)=>void}) {
  const {ready,error,refresh,rows,dated}=usePlanetaryHoroscopeSources(`article:${planetarySlug(position.planet)}/${planetarySlug(position.sign)}`,{positions:[position],generatedAt,timeZone});
  const holding=useMinimumLoading(!ready);
  const reading=ready?planetaryHoroscopeReading(position,sign,generatedAt,rows,dated,timeZone):null;
  const body=reading?.body??'';
  const rx=isDisplayRetrograde(position);
  const window=reading?reading.window:planetaryHoroscopeWindow(position,generatedAt);
  const dateFormat=new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',year:'numeric',timeZone});
  const dateLine=window?dateFormat.formatRange(window.start,window.end):null;
  const signName=horoscopeSignLabel(sign);
  return <>
    <button className="sky-detail-back floating-back-button" type="button" aria-label="Back" aria-description="All planets" onClick={onBack}>
      <ChevronLeft size={18} aria-hidden="true" />
      <span>Back</span>
    </button>
    <article className="learn-sheet horoscope-reading" aria-label={`${skyPointDisplayName(position.planet)} in ${position.sign} horoscope`}>
      <header className="horoscope-reading-header">
        <span className="horoscope-planet-card__glyph" aria-hidden="true">{pointGlyph(position.planet)}</span>
        <h2 className="horoscope-reading-date">{skyPointDisplayName(position.planet)}{rx?' Rx':''} in {position.sign}</h2>
        {dateLine&&<p className="horoscope-date">{dateLine}</p>}
        {rx&&<span className="horoscope-reading-sign">℞ Retrograde</span>}
        <div className="horoscope-controls" aria-label="Reading signs"><span className="horoscope-reading-sign"><img src={zodiacAssetHref(zodiacSignIconFiles[signName])!} alt=""/>{signName}</span><span className="horoscope-reading-sign"><span aria-hidden="true">↑</span>{signName} Rising</span></div>
      </header>
      <PageLoadState scope="page" what="This planetary horoscope" failed={Boolean(error)} pending={holding} onRetry={refresh}>{holding?<PageLoading message="Loading planetary horoscope…"/>:body?<>{reading?.headline&&<h3 className="horoscope-passage-title">{reading.headline}</h3>}<div className="horoscope-prose"><FormattedProse text={body}/></div></>:<p role="status">No planetary horoscope is published for this placement and rising sign yet.</p>}</PageLoadState>
    </article>
    {!error&&<nav className="horoscope-edition-nav" aria-label="Planetary horoscopes">{[previous,next].map((entry,index)=>{
      const Icon=index?ChevronRight:ChevronLeft;
      return <button type="button" key={index} disabled={!entry} className={index?'horoscope-edition-next':undefined} onClick={()=>entry&&onPlanet(entry)}><span className="horoscope-edition-arrow"><Icon aria-hidden="true"/></span><span className="horoscope-edition-label"><small>{index?'Next':'Previous'}</small><span>{entry?`${skyPointDisplayName(entry.planet)}${isDisplayRetrograde(entry)?' Rx':''} in ${entry.sign}`:''}</span></span></button>;
    })}</nav>}
  </>;
}
