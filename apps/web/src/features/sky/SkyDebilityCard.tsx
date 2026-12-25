import type { CmsGeneratedContentMap } from "../../content/cmsSurfaceOverrides";
import { useId, useState } from "react";
import { ChevronRight, CircleHelp } from "lucide-react";
import { ReadingDialog } from "../../components/ReadingDialog";
import { FormattedProse } from "../../components/FormattedProse";
import { skyDebilityDefinition, skyDignitySummary, skyPlanetTopics } from "../../content/skyDebilityCopy";
import { skyDebilityPlacementId } from "../../content/skyDebilityPhrases";
import { skyDebilityPlacementLinks, type SkyDebilityDisplayPosition } from "../../content/skyDebilityPresentation";
import { traditionalSkyDebilities } from "../../services/planetSignDignity.mjs";
import { PlacementGlyphIcon } from "../../components/charts/PlacementRows";
import { pointGlyph } from "../../components/charts/chartAssets";

export function SkyDebilityCard({ generatedContent, positions }: {
  generatedContent?: CmsGeneratedContentMap;
  positions: readonly SkyDebilityDisplayPosition[];
}) {
  const snapshot = traditionalSkyDebilities(positions);
  const [definitionOpen, setDefinitionOpen] = useState(false);
  const definitionId = useId();
  const definition = skyDebilityDefinition(generatedContent);
  // Count distinct planets before grouping. Mercury in Pisces belongs to both lists.
  if (snapshot.knownCount !== snapshot.traditionalCount || snapshot.count < 2) return null;
  const links = skyDebilityPlacementLinks(snapshot.planets.map(row => skyDebilityPlacementId(row.planet, row.sign)), positions);
  const placements = snapshot.planets.map((row, index) => ({ ...row, link: links[index] }));
  return (
    <section className="sky-today-ledger sky-debility-ledger" aria-label={skyDignitySummary.title}>
      <header className="sky-today-ledger__head">
        <h3>{skyDignitySummary.title}</h3>
      </header>
      {definition && <button type="button" className="sky-debility-explain" aria-label={skyDignitySummary.helpTitle}
        title={skyDignitySummary.helpTitle} aria-haspopup="dialog" onClick={() => setDefinitionOpen(true)}>
        <CircleHelp size={21} aria-hidden="true" />
      </button>}
      <div className="sky-today-ledger__copy">
        {skyDignitySummary.groups.map(({ condition, label }) => {
          const members = placements.filter(row => row.dignities.includes(condition));
          const headingId = `${definitionId}-${condition}`;
          return <section key={condition} className="sky-debility-group" aria-labelledby={headingId}>
            <h4 id={headingId}>{label}</h4>
            {members.length ? <ul className="sky-debility-cards" aria-labelledby={headingId}>
              {members.map(({ planet, sign, link }) => {
                const topicId = `${headingId}-${planet}`;
                return <li key={planet}>
                  <a className="sky-debility-card" href={link.href} aria-label={link.text} aria-describedby={topicId}>
                    <PlacementGlyphIcon className="sky-debility-card__glyph" fallback={pointGlyph(planet)} pointName={planet} signName={sign} />
                    <span className="sky-debility-card__copy">
                      <strong>{link.text}</strong>
                      <span id={topicId} className="sky-debility-card__topic">{skyPlanetTopics[planet]}</span>
                    </span>
                    <ChevronRight className="sky-debility-card__chevron" size={18} aria-hidden="true" />
                  </a>
                </li>;
              })}
            </ul> : <p className="sky-debility-empty">None on this date.</p>}
          </section>;
        })}
      </div>
      {definitionOpen && definition && <ReadingDialog onClose={() => setDefinitionOpen(false)} titleId={definitionId} title={skyDignitySummary.helpTitle} className="sky-dignity-dialog">
        {typeof definition === "string" ? <FormattedProse text={definition} /> : <>
          <p>{definition.introduction}</p>
          {definition.groups.map(({ condition, label, description }) => <div key={condition}>
            <h3>{label}</h3>
            <p>{description}</p>
          </div>)}
        </>}
      </ReadingDialog>}
    </section>
  );
}
