import { studioLazy as lazy } from "./studioLazy";
import { AdminSelect, AdminDisclosureSummary } from "./AdminNativeControls";
import { StudioButton, StudioInput, StudioTextarea } from "./StudioControls";
import { friendTransitCardHeadline, normalizeFriendTransitHeadline } from "../../../src/shared/personalTransitHeadlines";
import { personalTransitCardCopy } from "../../web/src/content/personalTransitCardCopy";
import { FormattedText } from "../../../src/shared/components/FormattedProse";
import { aspectTechnicalVerb } from "./bondEffectPageAssembly";
import { Fragment, Suspense, useEffect, useState } from "react";
import { renderTransitNatalPreview, transitNatalExactContentKey, type TransitNatalSelection, type TransitNatalReadingContext, type TransitPassageSource } from "./transitNatalSources";
import { subscribeToContentUpdates } from "../../web/src/services/contentUpdateSignal";
import { readStudioContentDocument, requestStudioJson } from "./generatedContentClient";
import { PageLoading } from "../../../src/shared/components/PageLoading";

import ContentLiveStatusBadge from "./ContentLiveStatus";
import { Stack, Text } from "./studio-ds/primitives";
import { containedDisclosure } from "./studio-ds/recipes";
import { transitNatalExactActionLabel, transitNatalLiveServingSource, transitSourceEditScope, transitExactPassageState, type TransitExactPassageState } from "./transitNatalEditorScope";

const exampleFriendName = "Alex";
const PersonalTransitAiWriter = lazy(() => import("./PersonalTransitAiWriter"));

export function TransitCardDraftPreview({ contentKey, headline, friendHeadline, body, friendBody, selectedAspect, onHeadline, onFriendHeadline }: {
  onHeadline: (value: string) => void; onFriendHeadline: (value: string) => void;
  contentKey: string; headline: string; friendHeadline: string; body: string; friendBody: string; selectedAspect: string;
}) {
  const [, family, moving, target, scope, sign, transitHouse, natalHouse] = contentKey.split("/");
  const isReturn = family === "transit-return";
  const moonAliases: Record<string, string> = { a: "ascendant", c: "chiron", j: "jupiter", m: "mercury", s: "sun" };
  const name = (key: string) => key.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  const shared = ["soft", "hard", "any"].includes(scope);
  const matchingAspect = scope === "any" || (scope === "hard" && ["square", "opposition"].includes(selectedAspect))
    || (scope === "soft" && ["trine", "sextile", "conjunction"].includes(selectedAspect));
  const aspectWord = isReturn ? "conjunct" : aspectTechnicalVerb(shared ? (matchingAspect && selectedAspect) || "{{aspectWord}}" : scope);
  const contact = { planet: name(moving), natal: name(isReturn ? moving : moving === "moon" ? moonAliases[target] ?? target : target), aspectWord, untilDate: "{{untilDate}}",
    sign: sign && transitHouse && natalHouse ? name(sign) : undefined };
  const { title, preview } = personalTransitCardCopy(contact, headline, body.replaceAll("{{aspectWord}}", aspectWord));
  const label = isReturn ? `${contact.planet} return` : `${contact.planet}${contact.sign ? " in " + contact.sign : ""} ${aspectWord} your natal ${contact.natal}`;
  const namedTitle = friendTransitCardHeadline(friendHeadline, exampleFriendName);
  const friendOpening = !isReturn && namedTitle && personalTransitCardCopy(contact, namedTitle,
    friendBody.replaceAll("{{aspectWord}}", aspectWord).replaceAll("{{Name}}", exampleFriendName), "their").preview;
  return <>
    <label className="admin-title-field">
      <span>You card headline</span>
      <StudioInput aria-label="You card headline" value={headline} onChange={event => onHeadline(event.target.value)} />
      <small className="admin-field-hint">Write the thought in the reader’s own words. The transit and dates appear separately.</small>
    </label>
    <label className="admin-title-field">
      <span>Friend card headline</span>
      <StudioInput aria-label="Friend card headline" value={friendHeadline} onChange={event => onFriendHeadline(normalizeFriendTransitHeadline(event.target.value))} />
      <small className="admin-field-hint">Say the same thing in third person. Use {"{{Name}}"} once. Leave blank to show the transit label.</small>
    </label>
    <section className="studio-surface studio-section" aria-label="You card draft preview">
      <Text size="meta" tone="secondary">You card preview · Draft</Text>
      {title && <Text size="meta" tone="secondary">{label}</Text>}
      <h3>{title || label}</h3>
      {preview ? <p><FormattedText text={preview} /></p> : <p className="admin-field-hint">Add the You passage to preview its opening.</p>}
      {shared && <p className="admin-field-hint">This wording is shared across matching aspects.</p>}
    </section>
    <section className="studio-surface studio-section" aria-label="Friend card draft preview">
      <Text size="meta" tone="secondary">Friend card preview · Draft · Example with {exampleFriendName}</Text>
      {namedTitle ? <h3>{namedTitle}</h3> : <p className="admin-field-hint">{friendHeadline.trim()
        ? "Include {{Name}} once and write the rest of the headline in third person."
        : "The Friend card will show the transit label."}</p>}
      {friendOpening && <p><FormattedText text={friendOpening} /></p>}
    </section>
  </>;
}

export function RetainedCopy({ you, friend }: { you: string; friend: string }) {
  return <>{[[you, "You"], [friend, "Friend"]].filter(([text]) => text).map(([text, audience]) =>
    <label className="admin-review-copy-editor studio-surface" key={audience}>
      <span>Retained alternate · {audience}</span>
      <StudioTextarea aria-label={`Retained alternate · ${audience}`} value={text} readOnly />
      <small className="admin-field-hint">Preserved from the published version. The primary wording is edited above.</small>
    </label>)}</>;
}

type Preview = ReturnType<typeof renderTransitNatalPreview> & { variantCount?: number };

export function TransitNatalExactSourceAction({
  contentKey, title, secret, disabled, onOpen, transiting, natal, aspect, sign = "", transitHouse = "", natalHouse = "", onUseYou, onUseFriend, onOpenNext
}: {
  contentKey: string;
  title: string;
  secret: string;
  disabled: boolean;
  onOpen: () => void;
  transiting: string;
  natal: string;
  aspect: string;
  sign?: string;
  transitHouse?: string;
  natalHouse?: string;
  onUseYou: (text: string) => void;
  onUseFriend: (text: string) => void;
  onOpenNext?: (next: { contentKey: string; transiting: string; natal: string; aspect: string; missingAudiences: Array<"you" | "friend"> }) => void;
}) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ key: string; passage?: TransitExactPassageState; error?: string }>({ key: "" });
  useEffect(() => subscribeToContentUpdates(() => setRevision(value => value + 1)), []);
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setState({ key: contentKey });
    void readStudioContentDocument(contentKey, secret, { signal: controller.signal })
      .then(payload => {
        const passage = transitExactPassageState(contentKey, payload);
        if (!cancelled) setState({ key: contentKey, passage });
      })
      .catch(error => { if (!cancelled) setState({ key: contentKey, error: error.message }); });
    return () => { cancelled = true; controller.abort(); };
  }, [contentKey, secret, revision]);
  if (state.key !== contentKey || !state.passage && !state.error) return <PageLoading compact message="Opening this transit…" />;
  if (state.error) return <p role="alert">{state.error} <StudioButton type="button" onClick={() => setRevision(value => value + 1)}>Retry this transit</StudioButton></p>;
  return <section className="admin-natal-source-group" aria-label="This transit write-up">
    <header>
      <Stack gap="sm">
        <Text size="meta" tone="secondary">{contentKey.split("/").length === 8 ? "Six-part situation write-up" : "Three-part aspect write-up"}</Text>
        <p className="admin-natal-source-key"><span>Source key</span><code>{contentKey}</code></p>
        <Text size="body" tone="secondary">{state.passage?.detail}</Text>
      </Stack>
      {state.passage?.row && <ContentLiveStatusBadge row={state.passage.row} />}
    </header>
    <StudioButton type="button" disabled={disabled} onClick={onOpen}>{transitNatalExactActionLabel(Boolean(state.passage?.exists), title, contentKey)}</StudioButton>
    <p className="admin-field-hint">{contentKey.split("/").length === 8
      ? "This opens the You and Friend fields for this six-part situation: planet, aspect, natal point, current sign, and both houses. Generate copies into those fields. Save keeps a draft on this key. Approve & publish makes it live. The three-part aspect write-up stays separate."
      : "This opens the You and Friend fields for the three-part aspect. Fill current sign and both houses in the finder to switch this destination to the six-part situation. Generate copies into those fields. Approve & publish makes the write-up live."}</p>
    <Suspense fallback={null}><PersonalTransitAiWriter
      defaultOpen
      transiting={transiting}
      natal={natal}
      aspect={aspect}
      sign={sign}
      transitHouse={transitHouse}
      natalHouse={natalHouse}
      contentKey={contentKey}
      youText=""
      friendText=""
      disabled={disabled}
      onUseYou={onUseYou}
      onUseFriend={onUseFriend}
      onOpenNext={onOpenNext}
    /></Suspense>
  </section>;
}

/** Shared sources require an explicit second action; selection is not ownership. */
function TransitSourceEditAction({ source, exactKey, headline, onOpenSource }: {
  source: TransitPassageSource; exactKey: string | null; headline: string;
  onOpenSource: (contentKey: string, label: string, field?: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const scope = transitSourceEditScope(exactKey, source.contentKey);
  const audience = source.field === "body_they" ? "Friend" : source.field === "body_you" ? "You" : "Text";
  if (scope.kind !== "shared") return <div data-transit-source-key={source.contentKey}>
    <p className="admin-field-hint">{scope.label}. {scope.explanation}</p>
    <StudioButton type="button" onClick={() => onOpenSource(source.contentKey, headline, source.field)}>
      {scope.kind === "exact-variant" ? "Edit selected variant" : "Edit selected source"} <code>{source.contentKey}</code> · {audience}
    </StudioButton>
  </div>;
  return <details className="admin-workspace-details" data-transit-source-key={source.contentKey}>
    <AdminDisclosureSummary>Shared source (advanced) · {audience}</AdminDisclosureSummary>
    <p><code>{source.contentKey}</code></p>
    <p>{scope.explanation}</p>
    <p>{exactKey ? "To change only this contact, use Edit or Write for the selected transit above. This shared source can affect other aspects." : "This contact has no independent write-up key. Open a shared source only to make an intentional shared change."}</p>
    {!confirming ? <StudioButton type="button" onClick={() => setConfirming(true)}>Edit shared source</StudioButton> : <div role="alert">
      <p>You are opening shared writing, not a separate passage for this aspect. Any later publication can change other readings that use this source.</p>
      <StudioButton type="button" onClick={() => {
        setConfirming(false);
        onOpenSource(source.contentKey, `Shared transit source: ${source.contentKey}`, source.field);
      }}>Continue to shared source</StudioButton>
      <StudioButton type="button" onClick={() => setConfirming(false)}>Cancel shared edit</StudioButton>
    </div>}
  </details>;
}

export default function TransitNatalReaderPreview({ selection, voice, secret, onOpenSource, onOpenExact, onServingPreview, onVariantCount }: {
  selection: TransitNatalSelection;
  voice: string;
  secret: string;
  onOpenSource: (contentKey: string, label: string, field?: string) => void;
  onOpenExact?: () => void;
  onVariantCount?: (count: number) => void;
  onServingPreview?: (source: { contentKey: string; field: string } | null) => void;
}) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ preview: Preview | null; error: string | null; loading: boolean }>({ preview: null, error: null, loading: true });
  useEffect(() => subscribeToContentUpdates(() => setRevision((value) => value + 1)), []);
  const { planet, sign, aspect, natalPoint, transitHouse, natalHouse, pass, variant, copyVersion, isRetrograde, window: timing } = selection;
  const exactKey = transitNatalExactContentKey(selection);
  const identity = JSON.stringify({ planet, sign, aspect, natalPoint, transitHouse: transitHouse || undefined, natalHouse: natalHouse || undefined,
    pass, variant, copyVersion, isRetrograde, window: timing, voice });
  const [loadedIdentity, setLoadedIdentity] = useState("");
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setState({ preview: null, error: null, loading: true });
    onServingPreview?.(null);
    onVariantCount?.(0);
    void (async () => {
      const result = await requestStudioJson("/api/admin/transit-natal-preview", secret, {
        method: "POST", readOnly: true, signal: controller.signal, body: identity
      });
      if (cancelled) return;
      const preview = result.rendered as Preview;
      if (!preview || typeof preview.body !== "string" || !Array.isArray(preview.paragraphs)
        || preview.paragraphs.map(part => part.text).join("\n\n") !== preview.body
        || preview.paragraphs.some(part => !Array.isArray(part.sources) || !part.sources.length
          || part.sources.some(source => typeof source.contentKey !== "string" || typeof source.field !== "string"))) {
        throw new Error("The reading's source links could not be verified. Reload the preview.");
      }
      onVariantCount?.(Number.isInteger(preview.variantCount) ? preview.variantCount! : 0);
      setLoadedIdentity(identity);
      setState({ preview, error: null, loading: false });
      onServingPreview?.(transitNatalLiveServingSource(preview, voice === "{{Name}}" ? "body_they" : "body_you"));
    })().catch((error) => {
      if (!cancelled) {
        onServingPreview?.(null);
        setState({ preview: null, error: error instanceof Error ? error.message : "Reader preview unavailable.", loading: false });
      }
    });
    return () => { cancelled = true; controller.abort(); };
  }, [identity, secret, revision, onServingPreview, onVariantCount]);

  const groups: { texts: string[]; sources: Preview["paragraphs"][number]["sources"] }[] = [];
  for (const paragraph of state.preview?.paragraphs ?? []) {
    const previous = groups.at(-1);
    if (previous && JSON.stringify(previous.sources) === JSON.stringify(paragraph.sources)) previous.texts.push(paragraph.text);
    else groups.push({ texts: [paragraph.text], sources: paragraph.sources });
  }
  // Keep the source template for edits. Only the rendered preview uses the example name.
  const namedHeadline = voice === "{{Name}}" && state.preview?.headlineSources?.some(source => source.field === "headline_they")
    ? friendTransitCardHeadline(state.preview.headline, exampleFriendName) : "";
  const incompleteContext = groups.some(group => group.texts.some(text => /\{\{(?:untilDate|window)\}\}/u.test(text)));

  return (
    <section className="admin-natal-source-group" aria-label="Effective transit to natal reader preview">
      <header>
        <Stack gap="sm">
          <Text size="meta" tone="secondary">Effective reader preview</Text>
          <h3>What you see</h3>
          <Text size="body" tone="secondary">This example uses the reader package and eligible published updates. Drafts are excluded. Use the reading preview options to match a particular transit's motion, repeat pass, variant, and timing.</Text>
        </Stack>
      </header>
      {state.loading || loadedIdentity !== identity && !state.error ? <PageLoading compact message="Loading reader preview…" /> : state.preview && loadedIdentity === identity ? (
        <article className="admin-natal-source-card">
          <div className="admin-natal-source-card-copy">
            {namedHeadline && <Text size="meta" tone="secondary">Friend card · Example with {exampleFriendName}</Text>}
            <div className="admin-natal-source-card-heading"><h4>{namedHeadline || state.preview.headline}</h4></div>
            {groups.some(group => group.sources.some(source => transitSourceEditScope(exactKey, source.contentKey).kind === "shared")) && <aside className="admin-field-hint">
              {exactKey ? (exactKey.split("/").length === 8
                ? "The published preview is still using shared fallback writing. Write this six-part situation to start a separate save. A saved draft does not replace published reader copy."
                : "This reading is available on the website through shared writing. Edit this copy opens the existing wording as a separate draft for this aspect. Save keeps a draft; Approve & publish makes your version live.") : "This preview includes shared fallback writing. There is no independent write-up key for this contact; shared source changes can affect other readings."}
            </aside>}
            {exactKey && onOpenExact && <StudioButton type="button" onClick={onOpenExact}>{exactKey.split("/").length === 8 ? "Write this six-part situation" : "Edit this copy"}</StudioButton>}
            {incompleteContext && <p role="status" className="admin-field-hint">This preview needs a timing label in Reading preview options. The app supplies calculated timing. The published source is available to edit below.</p>}
            {groups.map((group, index) => <Fragment key={index}>
              {!incompleteContext && group.texts.map((text, paragraphIndex) => <p key={paragraphIndex}>{text}</p>)}
              {group.sources.map(source => <TransitSourceEditAction
                key={`${identity}:${revision}:${source.contentKey}:${source.field}`}
                source={source} exactKey={exactKey} headline={state.preview!.headline} onOpenSource={onOpenSource}
              />)}
            </Fragment>)}
          </div>
        </article>
      ) : <div>
        <p role="alert">{state.error}</p>
        <StudioButton type="button" onClick={() => setRevision(value => value + 1)}>Retry reader preview</StudioButton>
      </div>}
    </section>
  );
}

export function TransitNatalPreviewOptions({ context, onChange, variantCount = 0 }: {
  context: TransitNatalReadingContext;
  variantCount?: number;
  onChange: (next: Partial<TransitNatalReadingContext>) => void;
}) {
  return (
        <details className={`${containedDisclosure} admin-workspace-details`}>
          <AdminDisclosureSummary>Reading preview options</AdminDisclosureSummary>
          <p className="admin-field-hint">These are example inputs. Match the calculated reading when comparing its exact passage.</p>
          <div className="admin-natal-placement-selectors admin-filter-form">
            <label><span>Writing version</span><AdminSelect aria-label="Transit writing version" value={context.copyVersion ?? "primary"} onChange={event => onChange({ copyVersion: event.target.value as "primary" | "alternate" })}>
              <option value="primary">Primary</option><option value="alternate">Retained alternate</option>
            </AdminSelect></label>
            <label><span>Copy variant</span><AdminSelect aria-label="Transit copy variant" value={context.variant ?? ""} onChange={event => onChange({ variant: event.target.value ? Number(event.target.value) : undefined })}>
              <option value="">Default</option>{Array.from({ length: Math.min(100, Math.max(4, variantCount, context.variant ?? 0)) }, (_, index) => index + 1).map(value => <option key={value} value={value}>{value}</option>)}
            </AdminSelect></label>
            <label><span>Repeat pass</span><StudioInput aria-label="Transit repeat pass" type="number" min="1" max="100" value={context.pass ?? ""} onChange={event => onChange({ pass: event.target.value ? Number(event.target.value) : undefined })} /></label>
            <label><span>Motion</span><AdminSelect aria-label="Transit preview motion" value={context.isRetrograde === undefined ? "" : String(context.isRetrograde)} onChange={event => onChange({ isRetrograde: event.target.value === "" ? undefined : event.target.value === "true" })}>
              <option value="">Unspecified</option><option value="false">Direct</option><option value="true">Retrograde</option>
            </AdminSelect></label>
            <label><span>Timing label</span><StudioInput aria-label="Transit preview timing" maxLength={160} value={context.window ?? ""} onChange={event => onChange({ window: event.target.value || undefined })} /></label>
          </div>
        </details>
  );
}
