import { LunationTransitSection } from "../../components/LunationTransitSection";
import type { WeeklyHoroscopeAssembly } from "../../services/weeklyHoroscope";
import type { ReactNode } from "react";
import { FormattedProse } from "../../components/FormattedProse";
import { CardReadMore } from "../../components/CardReadMore";
import { ReportGenerationBeam } from "../../components/reports/ReportGenerationBeam";
import { useEffect, useState } from "react";
import type { NatalAspectPatternActivationTimingWindow } from "../../services/natalAspectPatterns";
import { loadUserGeneratedInterpretation } from "../../services/userGeneratedContent";
import { FriendProfileForecast } from "./FriendProfileForecast";
import { personalTransitCardCopy, type TransitCardContact } from "../../content/personalTransitCardCopy";
import { friendTransitCardHeadline, isPersonalTransitHeadlineKey } from "../../../../../src/shared/personalTransitHeadlines";
import { transitV3AuthoredCardForContentKey } from "../../content/fallbackArchitectureV3Runtime";
import { PersonalTransitIcon } from "../../components/PersonalTransitCard";
import { ChevronRight } from "lucide-react";
import { pointGlyph } from "../../components/charts/chartAssets";
import { NatalAspectPatternActivationsSection } from "../you/NatalAspectPatternsSection";
import type {
  FriendPersonalTransitView,
  FriendTransitsBrief
} from "./friendTransitsBrief";
import { PageLoading } from "../../components/PageLoading";
import { AspectBadge } from "../../components/charts/AspectBadge";

const queuedReadingPollMs = 5_000;

type CardContactLookup = (id: string) => TransitCardContact | undefined;

function FriendPersonalTransitCard({
  cardContactFor,
  friendName,
  onOpen,
  transit,
  shortTerm
}: {
  onOpen: (id: string) => void;
  cardContactFor?: CardContactLookup;
  friendName: string;
  transit: FriendPersonalTransitView;
  shortTerm: boolean;
}) {
  const section = transit.readerSections?.[0];
  const source = section?.sourceKeys.find(isPersonalTransitHeadlineKey);
  const headline = friendTransitCardHeadline(transitV3AuthoredCardForContentKey(source)?.headline_they, friendName);
  const contact = headline ? cardContactFor?.(transit.id) : undefined;
  // The shared return passage can address the reader directly. Use the named heading on its own.
  const sharedReturn = headline && source?.startsWith("authored/transit-return/");
  const opening = contact && section && !sharedReturn && personalTransitCardCopy(contact, headline, section.body, "their").preview;
  const timing = shortTerm ? transit.timingLabel : transit.rangeLabel;
  return (
    <button
      aria-label={`Open full entry for ${headline || transit.title}`}
      className="updates-aspect-row friend-transit-row reading-story-card personal-transit-card"
      onClick={() => onOpen(transit.id)}
      type="button"
    >
      <PersonalTransitIcon aspect={transit.evidence.aspect} planet={transit.evidence.transitPlanet} />
      <span className="updates-aspect-row__content">
        {headline && <span className="updates-aspect-row__meta-line">{transit.title}</span>}
        <h3 className="updates-aspect-row__title">{headline || transit.title}</h3>
        {!sharedReturn && <FormattedProse className={opening ? "updates-aspect-row__description personal-transit-card__opening"
          : "updates-aspect-row__description transit-card-preview reading-story-card__preview"} text={opening || transit.summary} />}
        <span className="updates-aspect-row__meta-line" aria-label={transit.timingLabel}>
          <span>{timing} · {transit.orb}</span>
        </span>
        {contact?.untilDate && shortTerm && !timing.includes(contact.untilDate) &&
          <span className="updates-aspect-row__meta-line">Until {contact.untilDate}</span>}
        <CardReadMore appearance="icon" />
      </span>

    </button>
  );
}

export type FriendTransitReadingView = {
  id?: string;
  headline: string | null;
  summary: string | null;
  body: string;
  status?: string;
};

type PersistedFriendTransitReadingIdentity = {
  subjectId: string;
  targetDate: string;
  contentKey: string;
};

function persistedFriendTransitReadingIdentity(subjectId: string, targetDate: string): PersistedFriendTransitReadingIdentity | null {
  if (!subjectId || !/^\d{4}-\d{2}-\d{2}$/u.test(targetDate)) {
    return null;
  }

  return {
    subjectId,
    targetDate,
    contentKey: `friend-transit-reading/${subjectId}/${targetDate}`
  };
}

export function FriendTransitsTab({
  brief,
  cardContactFor,
  isLoading = false,
  onGenerateReading,
  onOpenBondTransit,
  onOpenHouseTransit,
  onOpenPersonalTransit,
  reading,
  readingStatus = "idle",
  readingAvailable = false,
  readingSubjectId = "",
  readingTargetDate = "",
  patternTimingOverrides,
  lunationAssembly,
  lunationCard
}: {
  brief: FriendTransitsBrief;
  cardContactFor?: CardContactLookup;
  lunationAssembly?: WeeklyHoroscopeAssembly | null;
  lunationCard?: ReactNode;
  isLoading?: boolean;
  onGenerateReading?: () => void;
  onOpenBondTransit: (id: string) => void;
  onOpenHouseTransit: (id: string) => void;
  onOpenPersonalTransit: (id: string) => void;
  reading?: FriendTransitReadingView | null;
  readingStatus?: "idle" | "loading" | "ready" | "locked";
  readingAvailable?: boolean;
  readingSubjectId?: string;
  readingTargetDate?: string;
  patternTimingOverrides: Record<string, NatalAspectPatternActivationTimingWindow>;
}) {
  const {
    friendName,
    primaryThemes,
    relationshipActivations,
    houseContext,
    daily,
    longerCycles,
    activePatterns,
    hasAnyTransit
  } = brief;
  const [shortExpanded, setShortExpanded] = useState(false);
  const [longExpanded, setLongExpanded] = useState(false);
  const persistedIdentity = persistedFriendTransitReadingIdentity(readingSubjectId, readingTargetDate);
  const persistedIdentityKey = persistedIdentity
    ? `${persistedIdentity.subjectId}|${persistedIdentity.targetDate}`
    : "";
  const [persistedReading, setPersistedReading] = useState<FriendTransitReadingView | null>(null);
  const [persistedReadingStatus, setPersistedReadingStatus] = useState<"idle" | "loading" | "ready" | "locked">("idle");
  const readingQueued = readingStatus === "ready" && Boolean(reading) && !reading?.body.trim() && reading?.status !== "ERROR";

  useEffect(() => {
    const shouldHydrate = readingStatus === "idle";
    const shouldPollQueued = readingQueued;
    if (!readingAvailable || !persistedIdentity || (!shouldHydrate && !shouldPollQueued)) {
      setPersistedReading(null);
      setPersistedReadingStatus("idle");
      return undefined;
    }

    let cancelled = false;
    let pollTimer: number | undefined;
    setPersistedReading(null);
    setPersistedReadingStatus("loading");

    const load = async () => {
      try {
        const savedReading = await loadUserGeneratedInterpretation({
          subjectType: "friend_transit_reading",
          subjectId: persistedIdentity.subjectId,
          contentKey: persistedIdentity.contentKey,
          targetDate: persistedIdentity.targetDate
        });
        if (cancelled) return;

        if (savedReading?.status === "ERROR") {
          setPersistedReading(null);
          setPersistedReadingStatus("locked");
          return;
        }
        if (savedReading?.body.trim()) {
          setPersistedReading(savedReading);
          setPersistedReadingStatus("ready");
          return;
        }
        if (savedReading || shouldPollQueued) {
          setPersistedReading(savedReading);
          setPersistedReadingStatus("loading");
          pollTimer = window.setTimeout(() => { void load(); }, queuedReadingPollMs);
          return;
        }
        setPersistedReadingStatus("idle");
      } catch {
        if (!cancelled) {
          setPersistedReadingStatus(shouldPollQueued ? "loading" : "idle");
          if (shouldPollQueued) {
            pollTimer = window.setTimeout(() => { void load(); }, queuedReadingPollMs);
          }
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
      if (pollTimer !== undefined) window.clearTimeout(pollTimer);
    };
  }, [persistedIdentityKey, readingAvailable, readingQueued, readingStatus]);

  const directReadingReady = Boolean(reading?.body.trim());
  const effectiveReading = persistedReading?.body.trim()
    ? persistedReading
    : directReadingReady
      ? reading ?? null
      : persistedReading ?? reading ?? null;
  const effectiveReadingStatus = persistedReadingStatus === "locked"
    ? "locked"
    : persistedReadingStatus === "ready"
      ? "ready"
      : readingQueued || persistedReadingStatus === "loading"
        ? "loading"
        : readingStatus === "idle" && persistedReadingStatus !== "idle"
          ? persistedReadingStatus
          : readingStatus;

  return (
    <div className="friend-tab-pane friend-compat-stage friend-transits-stage friend-transits-stage--full" aria-label={`${friendName} transits`}>
      <div className="friend-profile-copy-column">
        {isLoading ? (
          <PageLoading message="Calculating transits for the selected date…" />
        ) : null}
        {!isLoading && readingAvailable ? (
          <article className="friends-logic-card friend-transit-reading" aria-label={`What's going on with ${friendName} right now?`} data-report-generating={effectiveReadingStatus === "loading" || undefined}>
            <div className="friend-transit-reading__topline">
              <span>Right now</span>
              <span className="friend-transit-reading__premium">Paid reading</span>
            </div>
            <h3>{`What's going on with ${friendName} right now?`}</h3>
            {effectiveReadingStatus === "ready" && effectiveReading ? (
              <>
                <p>Your reading is ready in Reports.</p>
                <button
                  className="friend-transit-reading__cta"
                  onClick={() => window.location.assign(effectiveReading.id
                    ? `/reports/generated/${encodeURIComponent(effectiveReading.id)}`
                    : "/reports/")}
                  type="button"
                >View report</button>
              </>
            ) : effectiveReadingStatus === "loading" ? (
              <PageLoading compact message={`Preparing ${friendName}'s reading. You can leave this page and come back later.`} />
            ) : effectiveReadingStatus === "locked" ? (
              <>
                <p>This reading is unavailable right now. You can try generating it again.</p>
                <button className="friend-transit-reading__cta" onClick={onGenerateReading} type="button">Try again</button>
              </>
            ) : (
              <>
                <p>A concise, personalized synthesis of the strongest themes active for {friendName} right now.</p>
                <button className="friend-transit-reading__cta" onClick={onGenerateReading} type="button">Generate reading</button>
              </>
            )}
            {effectiveReadingStatus === "loading" ? <ReportGenerationBeam /> : null}
          </article>
        ) : null}
        {!isLoading && daily ? <div className="friend-profile-intro">
          {daily.forecast ? <FriendProfileForecast eyebrow={`Today for ${friendName} · ${brief.dateLabel}`} headline={daily.forecast.headline} body={daily.forecast.body} ariaLabel={`Daily forecast for ${friendName}`} /> : null}
          {daily.doItems.length > 0 || daily.dontItems.length > 0 ? <section className="friend-transit-guidance" aria-label={`${friendName}'s do and don't`}>
            <div className="daily-dodont friend-transit-dodont">
              <div><span className="friend-profile-eyebrow">Do</span><ul>{daily.doItems.map(item => <li key={item}>{item}</li>)}</ul></div>
              <div><span className="friend-profile-eyebrow">Don&apos;t</span><ul>{daily.dontItems.map(item => <li key={item}>{item}</li>)}</ul></div>
            </div>
          </section> : null}
        </div> : null}
        {!isLoading && primaryThemes.length > 0 ? (
          <section className="friend-transit-group" aria-label="Short-term themes">
            <div className="friend-profile-section-heading"><h2>Short-term transits</h2>{primaryThemes.length > 3 ? <button type="button" className="friend-profile-see-all" aria-expanded={shortExpanded} onClick={() => setShortExpanded(!shortExpanded)}>{shortExpanded ? "Show less" : `See all ${primaryThemes.length}`}<ChevronRight size={16} aria-hidden="true" /></button> : null}</div>
            <div className="updates-aspect-list friend-transit-list">
              {(shortExpanded ? primaryThemes : primaryThemes.slice(0, 3)).map((transit) => (
                <FriendPersonalTransitCard
                  key={transit.id}
                  friendName={friendName}
                  cardContactFor={cardContactFor}
                  onOpen={onOpenPersonalTransit}
                  transit={transit}
                  shortTerm
                />
              ))}
            </div>
          </section>
        ) : null}
        {!isLoading && longerCycles.length > 0 ? (
          <section className="friend-transit-group" aria-label="Long-term themes">
            <div className="friend-profile-section-heading"><h2>Long-term transits</h2>{longerCycles.length > 3 ? <button type="button" className="friend-profile-see-all" aria-expanded={longExpanded} onClick={() => setLongExpanded(!longExpanded)}>{longExpanded ? "Show less" : `See all ${longerCycles.length}`}<ChevronRight size={16} aria-hidden="true" /></button> : null}</div>
            <div className="updates-aspect-list friend-transit-list">
              {(longExpanded ? longerCycles : longerCycles.slice(0, 3)).map((transit) => (
                <FriendPersonalTransitCard
                  key={transit.id}
                  friendName={friendName}
                  cardContactFor={cardContactFor}
                  onOpen={onOpenPersonalTransit}
                  transit={transit}
                  shortTerm={false}
                />
              ))}
            </div>
          </section>
        ) : null}
        {!isLoading && relationshipActivations.length > 0 && (
          <section className="friend-transit-group" aria-label="Between you two">
            <span className="eyebrow section-label friend-section-label">Between you two</span>
            <div className="updates-aspect-list friend-transit-list">
              {relationshipActivations.map((card) => (
                <button
                  aria-label={card.detailAvailable ? `Open full entry for ${card.headline}` : card.headline}
                  className="updates-aspect-row friend-transit-row reading-story-card"
                  key={card.id}
                  disabled={!card.detailAvailable}
                  onClick={() => onOpenBondTransit(card.id)}
                  type="button"
                >
                  {card.aspect ? <AspectBadge aspect={card.aspect} /> : null}
                  <span className="updates-aspect-row__content">
                    <h3 className="updates-aspect-row__title">{card.headline}</h3>
                    <div className={card.detailAvailable ? "reading-story-card__preview" : undefined}>
                    <p className="updates-aspect-row__description">{card.effectBody}</p>
                    {card.activationBody.split("\n\n").filter(Boolean).map((paragraph) => (
                      <p className="updates-aspect-row__description friend-bond-transit-activation" key={paragraph}>
                        {paragraph}
                      </p>
                    ))}
                    </div>
                    {card.detailAvailable ? <CardReadMore appearance="icon" /> : null}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
        {!isLoading ? <LunationTransitSection assembly={lunationAssembly}>{lunationCard}</LunationTransitSection> : null}
        {!isLoading && houseContext.length > 0 && (
          <section className="friend-transit-group" aria-label="House transits">
            <span className="eyebrow section-label friend-section-label">Where it lands</span>
            <div className="updates-aspect-list friend-transit-list">
              {houseContext.map((card) => (
                <button
                  aria-label={`Open full entry for ${card.title}`}
                  className="updates-aspect-row updates-aspect-row--house reading-story-card"
                  key={card.id}
                  onClick={() => onOpenHouseTransit(card.id)}
                  type="button"
                >
                  <span className="updates-aspect-row__glyphs" aria-hidden="true">
                    <span className="planet-glyph">{pointGlyph(card.transitPlanet)}</span>
                  </span>
                  <span className="updates-aspect-row__content">
                    <span className="updates-aspect-row__title">{card.title}</span>
                    <span className="updates-aspect-row__meta-line">
                      {card.timingRange ? <span>{card.timingRange}</span> : null}
                    </span>
                    {card.rowSummary ? (
                      <span className="updates-aspect-row__description transit-card-preview reading-story-card__preview">{card.rowSummary}</span>
                    ) : null}
                    <CardReadMore appearance="icon" />
                  </span>
                  <span className="updates-aspect-row__meta" aria-label={card.houseLabel}>
                    <span className="updates-aspect-row__dot" aria-hidden="true" />
                    <span className="updates-aspect-row__orb">{card.houseLabel}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
        {!isLoading ? (
          <NatalAspectPatternActivationsSection
            items={activePatterns}
            timingOverrides={patternTimingOverrides}
          />
        ) : null}
        {!isLoading && !hasAnyTransit && (
          <article className="friends-logic-card">
            <span>Transits</span>
            <h3>No prioritized transits are active.</h3>
            <p>The sky is still moving, but no prioritized personalized transit is active for {friendName} in this window.</p>
          </article>
        )}
      </div>
    </div>
  );
}
