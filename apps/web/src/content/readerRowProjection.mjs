// The public transport contract. New authoring fields are private by default.
// This module only projects already-authorized rows; admission happens on the
// server before projection. Never trim or reconstruct an approved passage here.
import { resolveStudioVariableRecord } from './studioCustomVariables.mjs';
import { projectHoroscopeContext } from './horoscopeContext.mjs';
const strings = names => Object.fromEntries(names.split(/\s+/u).filter(Boolean).map(name => [name, 'string']));
const numbers = names => Object.fromEntries(names.split(/\s+/u).filter(Boolean).map(name => [name, 'number']));
const booleans = names => Object.fromEntries(names.split(/\s+/u).filter(Boolean).map(name => [name, 'boolean']));
const approval = { ...strings('approvalLevel recordPath payloadSha256 approvedAt taskId semanticAuthoritySha256'),
  action: value => value === 'content-studio-publish' ? value : undefined };
const reference = strings('contentKey field sha256');
const source = { ...strings('kind text'), reference };
const ingressSourceNames = `aspectChallengeSentence aspectManifestationSentence1 aspectManifestationSentence2 aspectMechanismSentence aspectResponseSentence astronomySummary challengeSentence closingLine deeperMeaningSentence dignitySentence durationSentence experienceBody experienceCreative experienceGeneral experienceHome experienceMoney experienceRecognition experienceRelationships experienceTime experienceWork historicalCallback introClosingSentence introManifestationSentence manifestationSentence1 manifestationSentence2 manifestationSentence3 openingHook placementCollectiveShadow placementCollectiveTheme placementCorrection placementDignityExpression placementDignityMeaning placementDignityMechanism placementMeaningSentence placementOpportunity placementPractice placementPressure placementShadow placementThesis planetCollectiveExpression planetDescriptor planetFunction planetFunctionSentence planetLore planetProductive planetRole planetShadow planetSignMechanismSentence practiceClosingLine reflectionQuestion responseSentence returnMeaning signCoreDrive signDescriptor signFunctionSentence signGift signMethod signShadow signValues stakesSentence timingFinalPass timingFirstPass timingLongCycle timingReturn timingSinglePass`;
const section = { ...strings('id role heading title body text'), ...booleans('enabled'),
  ingredients: [{ ...strings('id role text body'), ...booleans('enabled') }] };
const phrases = [strings('id role text joinBefore')];
const evergreenSection = { ...strings('id source motion role depth label body'), phrases,
  paragraphs: [{ ...strings('id job'), phrases }], items: [{ ...strings('id action'), phrases }] };
const lunarBlock = value => {
  const prose = ['para', 'heading', 'exact', 'intent', 'section', 'cycle', 'notice', 'prompt', 'tarot'];
  const base = strings('type title label text');
  if (prose.includes(value?.type)) return project(value, { ...base, ...(value.type === 'cycle' ? strings('link') : {}) });
  if (['bullets', 'callin'].includes(value?.type)) return project(value, { ...base, items: ['string'] });
  if (value?.type === 'ritual') return project(value, { ...base, steps: ['string'], notes: ['string'] });
  if (value?.type === 'times') return project(value, { ...strings('type'), items: [strings('city time')] });
  if (value?.type === 'bysign') return project(value, { ...base, items: [strings('sign house text')] });
  return undefined;
};
const packageRecord = {
  ...strings(`contentKey content_role review_status body body_you body_they headline summary
    body_you_alternate body_they_alternate alternate_headline alternate_copy_sha256
    Body Headline Summary BodyA BodyB SignA SignB AspectType CalendarSourceKind ExactIngressCopy
    RetrogradeBodyA RetrogradeBodyB RetrogradeBodyBoth
    Copy Template OverlayBody NewMoonArticle FullMoonArticle EventArticle FallbackArticle ModifierArticle NodeAxisArticle Article LilithArticle
    grammar_frame surface planet sign fromSign toSign oppositeSign axis nodeAxisPole precedence serving_precedence
    render_policy runtime_family runtime_key distribution_lane governance source_package
    studio_content_type studio_version_status source_baseline_sha256
    exact_text_sha256 body_you_sha256 body_they_sha256 body_you_review_status body_they_review_status
    body_you_authorship body_they_authorship body_you_sourceMechanism body_they_sourceMechanism
    sourceMechanism directionality_mode authoring_name_variable body_they_name_variable
    placementArticle placementArticleDirect placementArticleRetrograde tldrWhat tldrTakeaway TLDR_What TLDR_Takeaway
    energy intention ritual focus strategy completion mainEvent weekStart weekEnd weeklyHeadline weeklyOverview
    title tagline preview_note core_theme sign_jurisdiction lived_experience rulership_twist history_echo closing_charge
    reader_content_type content_type`),
  ...numbers('word_count body_you_word_count body_they_word_count variant'),
  ...booleans('owner_approved owner_authored reader_only serving_enabled studio_owner_wording promotion_authorized'),
  // Public runtime integrity only; original imports, private notes and omission text stay private.
  protected_content: { body_sha256: value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value) ? value : undefined,
    ...numbers('char_count word_count') },
  studio_lunation_revision: strings('schema contentKey approvedAt baselineBodySha256 previousBodySha256 bodySha256'),
  blocks: [lunarBlock], lunarJournal: { blocks: [lunarBlock] },
  approval, body_you_approval: approval, body_they_approval: approval,
  content_boundary: { ...booleans('mixedOwnerApproved ownerPublishedWording'), ownerPublication: strings('action payloadSha256 approvedAt recordPath') },
  article_sections: [section], rising_horoscopes: [{ ...strings('body risingSign contentKey'), ...numbers('house') }],
  source_keys: ['string'],
  requiredSlots: ['string'], optionalSlots: ['string'], mainShifts: ['string'],
  component_hashes: strings('bodySha256 bridgeSha256 introSha256 renderedHouseSectionSha256 renderedSignSectionSha256'),
  fallback: { ...strings('hook lived turn'), sections: [evergreenSection] },
  ingress: value => {
    const declared = new Set(ingressSourceNames.split(' '));
    // User-defined source names are public only when an approved reader module
    // actually references them. Each value still passes the explicit shape.
    for (const module of Array.isArray(value?.modules) ? value.modules : []) {
      if (typeof module?.template !== 'string') continue;
      for (const match of module.template.matchAll(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/gu)) declared.add(match[1]);
    }
    return project(value, { ...booleans('enabled'), ...numbers('version'),
      modules: [{ ...strings('id label duration motion timing template'), ...booleans('enabled required') }],
      sources: Object.fromEntries([...declared].map(name => [name, source])) });
  },
  _studioVariables: [{ ...strings('id name value updatedAt'), overrides: [strings('scope planet sign value')] }]
};
const metadata = {
  ...strings(`content_role contentRole review_status reviewStatus contentType content_type contentSystem
    distributionState distribution_state packageVersion package_version packagePartition package_partition
    packageContentHash package_content_hash packagePartitionContentHash package_partition_content_hash
    packageKeyManifestHash package_key_manifest_hash packagePartitionKeyManifestHash package_partition_key_manifest_hash
    record_file recordFile file sourceFile sourceType canonicalKey renderer pairSource pairKey`),
  ...numbers('packageKeyCount package_key_count packagePartitionKeyCount package_partition_key_count'),
  ...booleans('servingFloor emergencyFloor owner_approved serving_enabled contentStudioExactAspect'), allowedSlots: ['string'],
  exactSkyAspectIdentity: strings('a b aspect'),
  cardFacts: strings('a b aspect signA signB'),
  skyAspectVoiceLint: numbers('score fails'),
  studioWritingCheck: strings('reviewPolicy contentKey bodyHash'),
  studioOwnerApproval: strings('action contentKey bodyHash copyHash'),
  studioPairSourceRevision: strings('bodyHash id'),
  calendarAspectPublication: strings('schema action contentKey sourceBaselineSha256 copySha256 approvedAt'),
  ownerApproval: { ...booleans('approved'), ...strings('action contentKey templateKey templateHash fixedProseHash compiledHash activeStart activeEnd') }
};
const edition = {
  ...strings('schema format scope body compiledHash compiledMarkdown contentKey fixedProseHash headline planet sign templateHash templateKey tldr transitEndInstant transitStartInstant validFrom validTo'),
  ...numbers('entryYear'), articleSections: [section],
  housePassages: [{ ...strings('body contentKey risingSign'), ...numbers('house') }],
  writeupHoroscopes: [strings('sign body')],
  aspectPassages: [strings('aspect body contentKey natalPoint')]
};
const relationshipVariant = value => typeof value === 'string' ? value
  : project(value, strings('body summary copy experience advice astro'));
const sections = {
  articlePublication: strings('publishAt timeZone'),
  byRelationshipType: Object.fromEntries(['romantic', 'friendship', 'family', 'coworkers', 'creative', 'exes', 'complicated']
    .map(type => [type, relationshipVariant])),
  horoscopeEdition: { ...strings('schema'), window: strings('period audience timeZone startsAt endsAt seasonSign'), passages: [strings('sign headline body')] },
  ...strings(`RetrogradeBodyA RetrogradeBodyB RetrogradeBodyBoth body body_you body_they text tagline energy intention ritual
    experience guidance note expanded_narrative natal_sign_story collective_shift house_integration
    home_scene meaning advice reading collective_reading intro kind hubTitle do dont gift shadow integration`),
  pull_quote: strings('text'), marie_advice: strings('text'),
  topic: strings('you friend natal sky'), tagline: strings('natal text'),
  need: strings('phrase natal sky'), style: strings('phrase style short summary'),
  slots: strings('planet sign phase'),
  sections: [section], blocks: [{ ...section, ...numbers('level'), ...booleans('group'), ...strings('style'),
    list: [{ ...booleans('ordered'), items: ['string'] }] }],
  lunarJournal: { blocks: [lunarBlock] },
  calendarOverview: strings('weeklyOverview weeklyIntegration monthlyOverview monthlyIntegration seasonOverview lunarOverview transitOverview seasonOpening planetaryHighlights newMoonOverview fullMoonOverview lunationConnection'),
  packageRecord, skyArticleEdition: edition,
  seasonFallback: strings('schema body sign entry exit seasonStart seasonEnd'),
  articleHoroscopes: { ...strings('schema heading introduction'), passages: [{ ...strings('risingSign heading body'), ...numbers('house') }] },
  planetaryHoroscopes: {...strings('schema'),passages:[{...strings('sign headline body'),...numbers('house')}]}
};
const rowContract = {
  ...strings('id content_key surface mode status lane review_state event_type target_date headline summary body block_type provider model updated_at published_at judge_gate'),
  ...numbers('judge_score'),
  source_snapshot: metadata,
  facts: { ...metadata, ...strings('slug'), related: [strings('label content_key slug')],
    lunationHoroscopes: {event:strings('id startsAt sign phase title eclipseType timeZone')},
    planetaryEvent:{event:strings('schema planet sign startsAt endsAt referenceInstant timeZone')} },
  sections
};

function project(value, contract) {
  if (value === null) return null;
  if (typeof contract === 'function') return contract(value);
  if (typeof contract === 'string') return typeof value === contract ? value : undefined;
  if (Array.isArray(contract)) return Array.isArray(value)
    ? value.map(item => project(item, contract[0])).filter(item => item !== undefined) : undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const output = {};
  for (const [key, shape] of Object.entries(contract)) {
    if (!Object.hasOwn(value, key)) continue;
    const selected = project(value[key], shape);
    if (selected !== undefined) output[key] = selected;
  }
  return output;
}

export { READER_ROW_SCHEMA } from './readerRowSchema.mjs';
export function projectReaderRow(row, options = {}) {
  const result = project(row, rowContract);
  if (!result || !result.id || !result.content_key || !result.updated_at) return null;
  // Legacy generic article sections also use an array, or a single body string.
  if (Array.isArray(row.sections)) result.sections = project(row.sections, [section]);
  else if (typeof row.sections === 'string') result.sections = row.sections;
  // Astro 101 renders the saved intro/blocks/body, never its import descriptor.
  if (row.surface === 'education' && row.content_key.startsWith('education/astro-101/') && result.sections && typeof result.sections === 'object') {
    delete result.sections.packageRecord;
  }
  const rawRecord = row.sections?.packageRecord;
  const publicRecord = result.sections?.packageRecord;
  if (/^authored\/transit-(?:aspect|return)\//u.test(row.content_key) && row.status === 'LIVE' && row.lane === 'serving'
    && !row.review_state && publicRecord?.review_status === 'approved' && typeof rawRecord?.headline_they === 'string') {
    publicRecord.headline_they = rawRecord.headline_they;
  }
  if (row.content_key.startsWith('fallback-hook/natal-aspect-lived/') && publicRecord && typeof rawRecord?.astroHint === 'string') {
    publicRecord.astroHint = rawRecord.astroHint;
  }
  if (row.content_key.startsWith('natal.aspect.') && result.sections && typeof row.sections?.astroHint === 'string') {
    result.sections.astroHint = row.sections.astroHint;
  }
  if (publicRecord) {
    // A stored/client flag is never approval proof. Only the server verifies
    // the exact complete copy before requesting this derived transport field.
    delete publicRecord.studio_owner_wording;
    if (options?.ownerApprovalVerified !== true && publicRecord.content_boundary) {
      delete publicRecord.content_boundary.ownerPublishedWording;
      delete publicRecord.content_boundary.ownerPublication;
    }
    if (options?.ownerApprovalVerified === true && row.status === 'LIVE' && row.lane === 'serving'
      && !row.review_state && publicRecord.review_status === 'approved'
      && /^fallback-hook\/daily-(?:headline|body)\//u.test(row.content_key)) publicRecord.studio_owner_wording = true;
  }
  if (rawRecord?.ingress?.sources && publicRecord?.ingress) {
    const referenced = new Set();
    const visit = value => {
      if (typeof value === 'string') for (const match of value.matchAll(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/gu)) referenced.add(match[1]);
      else if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) if (key !== 'sources') visit(item);
    };
    visit(publicRecord);
    const sources = { ...publicRecord.ingress.sources };
    for (const name of referenced) {
      const selected = project(rawRecord.ingress.sources[name], source);
      if (selected !== undefined) sources[name] = selected;
    }
    publicRecord.ingress.sources = sources;
  }
  if (/^article\/(?:manual|guide)\/[^/]+$/u.test(row.content_key) && row.sections?.standaloneArticle?._studioVariables?.length) {
    const resolved = resolveStudioVariableRecord({ headline: result.headline, summary: result.summary, body: result.body, _studioVariables: row.sections.standaloneArticle._studioVariables });
    for (const field of ['headline', 'summary', 'body']) if (typeof resolved[field] === 'string') result[field] = resolved[field];
  }
  if (row.content_key.startsWith('horoscope/')) {
    const context = projectHoroscopeContext(row);
    if (context) result.facts = {...result.facts,horoscopeContext:context};
  }
  return result;
}
