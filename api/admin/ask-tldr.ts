import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getContentAdminPrincipal, requireContentAdmin } from "../_lib/admin-auth.js";
import { AdminHttpError, readAdminJsonBody, sendAdminJson as sendJson, sendAdminMethodNotAllowed } from "../_lib/admin-http.js";
import { loadLocalWebEnv } from "../_lib/local-env.js";
import internalAscendantAuthority from "../../config/ask-tldr/authorities/natal-ascendant-v1.json" with { type: "json" };
import calibrationAudit from "../../config/ask-tldr/studio-calibration.json" with { type: "json" };
import {
  prepareEvergreenAskTldrCalibration,
  prepareFreeTextAskTldrCalibration
} from "../_lib/ask-tldr-pipeline.js";
import {
  askTldrAnswerCalibrationScope,
  askTldrClassifierCalibrationScope,
  runAskTldrClassifierCalibration,
  runPreparedAskTldrAnswerCalibration,
  type AskTldrProviderCall
} from "../_lib/ask-tldr-provider.js";
import type {
  AskTldrAnswerModelConfig,
  AskTldrPillarDefinition,
  AskTldrPillarId,
  AskTldrQuestionDefinition,
  AskTldrTimeWindow
} from "../_lib/ask-tldr-model.js";
import type { AskTldrOwnerCorrection } from "../_lib/ask-tldr-voice-receipt.js";
import {
  createTldrAstroReportFactsClient,
  type ReportChartSubject
} from "../_lib/report-facts.js";
import {
  reportBillingWindow,
  requireReportBirthProfile
} from "../_lib/report-billing-window.js";
import { createSupabaseReportAdmin, type SupabaseReportAdmin } from "../_lib/supabase-report-admin.js";
import { callReportCalibrationModel, judgeModelTarget, writerModelTarget } from "../_lib/report-model-client.js";
import type { ReportDomain, ReportHorizon } from "../_lib/report-types.js";
import answerModelJson from "../../config/ask-tldr/answer-model-v1.json" with { type: "json" };
import manifestJson from "../../config/ask-tldr/manifest.json" with { type: "json" };
import selfJson from "../../config/ask-tldr/pillars/self.json" with { type: "json" };
import loveJson from "../../config/ask-tldr/pillars/love.json" with { type: "json" };
import careerJson from "../../config/ask-tldr/pillars/career.json" with { type: "json" };
import moneyJson from "../../config/ask-tldr/pillars/money.json" with { type: "json" };
import educationJson from "../../config/ask-tldr/pillars/education.json" with { type: "json" };
import homeFamilyJson from "../../config/ask-tldr/pillars/home_family.json" with { type: "json" };
import dailyLifeHealthJson from "../../config/ask-tldr/pillars/daily_life_health.json" with { type: "json" };
import socialJson from "../../config/ask-tldr/pillars/social.json" with { type: "json" };
import spiritualityJson from "../../config/ask-tldr/pillars/spirituality.json" with { type: "json" };

loadLocalWebEnv();

const answerModel = answerModelJson as unknown as AskTldrAnswerModelConfig;
const pillars = [
  selfJson,
  loveJson,
  careerJson,
  moneyJson,
  educationJson,
  homeFamilyJson,
  dailyLifeHealthJson,
  socialJson,
  spiritualityJson
] as unknown as AskTldrPillarDefinition[];
const pillarsById = new Map(pillars.map((pillar) => [pillar.id, pillar]));
const questionsById = new Map(pillars.flatMap((pillar) => pillar.questions.map((question) => [question.id, { pillar, question }] as const)));

const QUESTION_PREFIX = "ask-tldr/question/";
const PREVIEW_PREFIX = "ask-tldr/preview/";
const PREVIEW_HISTORY_LIMIT = 30;
const MAX_BODY_BYTES = 32_000;
const MAX_RUNTIME_OWNER_CORRECTIONS = 4;
const contentSelection = "id,content_key,surface,mode,status,headline,summary,body,sections,source_snapshot,review_state,reviewer_notes,provider,model,created_at,updated_at";

type GeneratedContentRow = {
  id: string;
  content_key: string;
  surface?: string | null;
  mode?: string | null;
  status?: string | null;
  headline?: string | null;
  summary?: string | null;
  body?: string | null;
  sections?: Record<string, unknown> | null;
  source_snapshot?: Record<string, unknown> | null;
  review_state?: string | null;
  reviewer_notes?: string | null;
  provider?: string | null;
  model?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

type ChartMode = "owner" | "test";
type TestChartInput = {
  name?: string;
  birthDate?: string;
  birthTime?: string;
  timeZone?: string;
  locationLabel?: string;
  latitude?: number | string;
  longitude?: number | string;
};
type ReadyChartContext = {
  ready: true;
  label: string;
  birthDate: string;
  subject: ReportChartSubject;
};
type ChartContext = ReadyChartContext | { ready: false; reason: string };

type AskTldrRequestBody = {
  action?: "save_question" | "reset_question" | "preview" | "review_preview" | "approve_feedback" | "revoke_feedback";
  questionId?: string;
  displayQuestion?: string;
  pillarId?: AskTldrPillarId;
  freeText?: string;
  previewId?: string;
  expectedUpdatedAt?: string | null;
  decision?: "approved" | "rejected";
  reviewerNotes?: string;
  chartMode?: ChartMode;
  testChart?: TestChartInput;
};

function words(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function contentStore(): SupabaseReportAdmin {
  return createSupabaseReportAdmin({
    supabaseUrl: process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY
  });
}

function chartOwnerId(principal: string | null) {
  return principal?.startsWith("user:") ? principal.slice("user:".length) : null;
}

async function askRows(store: SupabaseReportAdmin) {
  const scope = `generated_interpretations?select=${contentSelection}&surface=eq.ask_tldr&order=updated_at.desc`;
  const [overlays, previews] = await Promise.all([
    store.request<GeneratedContentRow[]>(`${scope}&mode=eq.question&status=eq.DRAFT&limit=54`),
    store.request<GeneratedContentRow[]>(`${scope}&mode=eq.preview&status=in.(DRAFT,REVIEWED,ARCHIVED)&limit=250`)
  ]);
  return [...overlays, ...previews];
}

function activeQuestionOverlays(rows: GeneratedContentRow[]) {
  const byQuestion = new Map<string, GeneratedContentRow>();
  for (const row of rows) {
    if (row.mode !== "question" || row.status === "ARCHIVED" || !row.content_key.startsWith(QUESTION_PREFIX)) continue;
    const questionId = row.content_key.slice(QUESTION_PREFIX.length);
    if (!byQuestion.has(questionId)) byQuestion.set(questionId, row);
  }
  return byQuestion;
}

function effectivePillars(rows: GeneratedContentRow[]) {
  const overlays = activeQuestionOverlays(rows);
  return pillars.map((pillar) => ({
    id: pillar.id,
    label: pillar.label,
    description: pillar.description ?? "",
    defaultEvidencePriority: pillar.defaultEvidencePriority ?? [],
    questions: pillar.questions.map((question) => {
      const overlay = overlays.get(question.id);
      const displayQuestion = words(overlay?.body) || question.displayQuestion;
      return {
        ...question,
        baseDisplayQuestion: question.displayQuestion,
        displayQuestion,
        edited: Boolean(overlay && displayQuestion !== question.displayQuestion),
        overlayId: overlay?.id ?? null,
        overlayUpdatedAt: overlay?.updated_at ?? null
      };
    })
  }));
}

function ownerFeedbackFromDiagnostics(diagnostics: Record<string, unknown>) {
  const feedback = record(diagnostics.ownerFeedback);
  if (!feedback) return null;
  return {
    status: words(feedback.status) || "",
    guidance: words(feedback.guidance),
    pillarId: words(feedback.pillarId) || null,
    approvedAt: words(feedback.approvedAt) || null,
    revokedAt: words(feedback.revokedAt) || null
  };
}

function previewHistory(rows: GeneratedContentRow[]) {
  return rows
    .filter((row) => row.mode === "preview" && row.content_key.startsWith(PREVIEW_PREFIX))
    .slice(0, PREVIEW_HISTORY_LIMIT)
    .map((row) => {
      const diagnostics = record(row.sections) ?? {};
      return {
        id: row.id,
        question: row.headline ?? "",
        answer: row.body ?? "",
        summary: row.summary ?? "",
        status: row.status ?? "DRAFT",
        reviewState: row.review_state ?? "needs_owner_review",
        reviewerNotes: row.reviewer_notes ?? "",
        provider: row.provider ?? null,
        model: row.model ?? null,
        createdAt: row.created_at ?? null,
        updatedAt: row.updated_at ?? null,
        pillarId: words(diagnostics.pillarId) || null,
        questionId: words(diagnostics.questionId) || null,
        source: words(diagnostics.source) || null,
        chartMode: words(diagnostics.chartMode) || "owner",
        chartLabel: words(diagnostics.chartLabel) || null,
        chartFingerprint: words(diagnostics.chartFingerprint) || null,
        ownerFeedback: ownerFeedbackFromDiagnostics(diagnostics),
        diagnostics
      };
    });
}

function approvedOwnerCorrections(rows: GeneratedContentRow[], pillarId: AskTldrPillarId): AskTldrOwnerCorrection[] {
  const corrections: AskTldrOwnerCorrection[] = [];
  for (const row of rows) {
    if (row.mode !== "preview" || !row.content_key.startsWith(PREVIEW_PREFIX)) continue;
    const diagnostics = record(row.sections) ?? {};
    const feedback = record(diagnostics.ownerFeedback);
    if (!feedback || words(feedback.status) !== "approved" || words(feedback.pillarId) !== pillarId) continue;
    const guidance = words(feedback.guidance);
    const before = words(row.body);
    if (!guidance || !before) continue;
    corrections.push({
      before,
      after: guidance,
      ownerReason: "Owner-approved future guidance from Ask TLDR Draft Review.",
      category: "owner_feedback",
      family: `ask-tldr:${pillarId}`,
      rule: "owner_approved_runtime_guidance",
      sourcePath: `content-studio:ask-tldr-preview/${row.id}`,
      relevanceScore: 100
    });
    if (corrections.length >= MAX_RUNTIME_OWNER_CORRECTIONS) break;
  }
  return corrections;
}

function chartName(data: unknown) {
  const root = record(data);
  const profile = record(root?.profile) ?? root;
  const charts = Array.isArray(profile?.charts) ? profile.charts : [];
  const first = record(charts[0]);
  return words(first?.name) || "Owner chart";
}

async function ownerChartContext(ownerId: string | null, store: SupabaseReportAdmin): Promise<ChartContext> {
  if (!ownerId) {
    return { ready: false, reason: "Sign in with your Content Studio account to use your chart, or choose Test chart." };
  }
  try {
    const profileRow = await store.selectOne<{ data?: unknown }>(
      "user_profiles",
      new URLSearchParams({ user_id: `eq.${ownerId}`, select: "data" })
    );
    const birth = requireReportBirthProfile(profileRow?.data, true);
    const location = birth.birthLocation;
    if (!location) throw new Error("Birth location is required for Ask TLDR owner preview.");
    const label = chartName(profileRow?.data);
    return {
      ready: true,
      label,
      birthDate: birth.birthDate,
      subject: {
        name: label,
        datetime: {
          date: birth.birthDate,
          time: birth.birthTime,
          timeKnown: Boolean(birth.birthTime && !birth.birthTimeUnknown),
          timeZone: location.timeZone ?? null
        },
        location,
        settings: { houseSystem: "whole_sign", zodiac: "tropical", aspectProfile: "standard" }
      }
    };
  } catch (error) {
    return {
      ready: false,
      reason: error instanceof Error ? error.message.replace(/^[A-Z_]+:\s*/u, "") : "Owner chart could not be loaded."
    };
  }
}

function numericCoordinate(value: unknown, label: string, min: number, max: number) {
  const parsed = typeof value === "number" ? value : words(value) ? Number(words(value)) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`${label} must be a number between ${min} and ${max}.`);
  }
  return parsed;
}

function validateTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
  } catch {
    throw new Error("Test chart time zone must be a valid IANA time zone, for example America/New_York.");
  }
}

function testChartContext(input: TestChartInput | undefined): ChartContext {
  try {
    if (!input) throw new Error("Enter the test chart birth data before generating a preview.");
    const birthDate = words(input.birthDate);
    const birthTime = words(input.birthTime);
    const timeZone = words(input.timeZone);
    const locationLabel = words(input.locationLabel);
    const label = words(input.name) || "Test chart";
    const day = new Date(`${birthDate}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(birthDate) || !Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== birthDate) {
      throw new Error("Test chart birth date must be a valid YYYY-MM-DD date.");
    }
    if (day.valueOf() > Date.now()) {
      throw new Error("Test chart birth date cannot be in the future.");
    }
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(birthTime)) {
      throw new Error("Test chart birth time must use 24-hour HH:MM format.");
    }
    if (!timeZone) throw new Error("Test chart time zone is required.");
    validateTimeZone(timeZone);
    if (!locationLabel) throw new Error("Test chart location label is required.");
    const latitude = numericCoordinate(input.latitude, "Latitude", -90, 90);
    const longitude = numericCoordinate(input.longitude, "Longitude", -180, 180);
    return {
      ready: true,
      label,
      birthDate,
      subject: {
        name: label,
        datetime: {
          date: birthDate,
          time: birthTime,
          timeKnown: true,
          timeZone
        },
        location: {
          label: locationLabel,
          latitude,
          longitude,
          timeZone
        },
        settings: { houseSystem: "whole_sign", zodiac: "tropical", aspectProfile: "standard" }
      }
    };
  } catch (error) {
    return { ready: false, reason: error instanceof Error ? error.message : "Test chart could not be validated." };
  }
}

function chartFingerprint(chart: ReadyChartContext) {
  return crypto.createHash("sha256").update(JSON.stringify(chart.subject)).digest("hex");
}

function reportDomainForPillar(pillarId: AskTldrPillarId): ReportDomain {
  if (pillarId === "career" || pillarId === "money" || pillarId === "education") return "work_money";
  if (pillarId === "love" || pillarId === "social") return "love_connection";
  if (pillarId === "daily_life_health") return "personal_health";
  return "general";
}

function reportHorizon(timeWindow: AskTldrTimeWindow): ReportHorizon {
  return timeWindow;
}

async function calculatedReportWindow(input: {
  chart: ReadyChartContext;
  pillarId: AskTldrPillarId;
  timeWindow: AskTldrTimeWindow;
  now: Date;
}) {
  const horizon = reportHorizon(input.timeWindow);
  const window = reportBillingWindow({
    horizon,
    purchasedAt: input.now.toISOString(),
    birthDate: input.chart.birthDate
  });
  return createTldrAstroReportFactsClient().reportWindow({
    natalSubject: input.chart.subject,
    location: input.chart.subject.location,
    reportDomain: reportDomainForPillar(input.pillarId),
    reportHorizon: horizon,
    start: window.start,
    end: window.end
  });
}

const callModel: AskTldrProviderCall = async ({ role, prompt, schemaName, schema }) => {
  const target = role === "judge" ? judgeModelTarget() : writerModelTarget();
  return callReportCalibrationModel({
    provider: target.provider,
    model: target.model,
    prompt,
    schemaName,
    schema,
    disableFallback: true
  });
};

function summarizeEvidence(prepared: ReturnType<typeof prepareEvergreenAskTldrCalibration>) {
  return prepared.questionBoundPacket.evidence.map((factor) => ({
    id: factor.id,
    role: factor.role,
    label: factor.label,
    kind: factor.kind,
    temporalState: factor.temporalState,
    exactAt: factor.exactAt ?? null,
    startsAt: factor.startsAt ?? null,
    endsAt: factor.endsAt ?? null,
    houses: factor.houses ?? [],
    angles: factor.angles ?? [],
    points: factor.points ?? [],
    score: "score" in factor ? factor.score : null,
    relevance: {
      status: factor.questionRelevance.status,
      matched: factor.questionRelevance.matched,
      canonicalIds: factor.questionRelevance.canonicalIds
    },
    meaningStatus: factor.governedMeaning.status,
    provenance: factor.provenance
  }));
}

async function savePreviewDraft(input: {
  store: SupabaseReportAdmin;
  pillarId: AskTldrPillarId;
  questionId: string | null;
  questionText: string;
  source: "evergreen" | "free_text";
  chartMode: ChartMode;
  chartLabel: string;
  chartFingerprint: string;
  prepared: ReturnType<typeof prepareEvergreenAskTldrCalibration>;
  result: Awaited<ReturnType<typeof runPreparedAskTldrAnswerCalibration>>;
  classifier: unknown;
}) {
  const writerCall = [...input.result.calls].reverse().find((call) => call.role === "writer");
  const previewKey = `${PREVIEW_PREFIX}${crypto.randomUUID()}`;
  const rows = await input.store.insert<GeneratedContentRow>("generated_interpretations", {
    content_key: previewKey,
    surface: "ask_tldr",
    mode: "preview",
    status: "DRAFT",
    headline: input.questionText,
    summary: input.result.status,
    body: input.result.writerOutput.answer,
    sections: {
      schema: "ask-tldr-owner-preview-draft.v1",
      ownerPreviewOnly: true,
      runtimeEnabled: false,
      pillarId: input.pillarId,
      questionId: input.questionId,
      source: input.source,
      chartMode: input.chartMode,
      chartLabel: input.chartLabel,
      chartFingerprint: input.chartFingerprint,
      plan: input.prepared.plan,
      evidence: summarizeEvidence(input.prepared),
      relevanceReceiptSha256: input.prepared.relevanceReceipt.receiptSha256,
      voiceReceiptSha256: input.prepared.voiceReceipt.receiptSha256,
      ownerCorrections: input.prepared.voiceReceipt.ownerCorrections,
      factLock: input.result.factLock,
      judge: input.result.judge,
      releasePacket: input.result.releasePacket,
      revision: input.result.revision,
      calls: input.result.calls,
      classifier: input.classifier
    },
    source_snapshot: {
      contentSystem: "ask-tldr-owner-preview",
      answerModelVersion: answerModel.version,
      taxonomyVersion: manifestJson.version,
      writerRequestSha256: input.prepared.writerRequest?.requestSha256 ?? null,
      chartMode: input.chartMode,
      chartLabel: input.chartLabel,
      chartFingerprint: input.chartFingerprint,
      ownerPreviewOnly: true,
      runtimeEnabled: false
    },
    review_state: "needs_owner_review",
    reviewer_notes: null,
    provider: writerCall?.provider ?? null,
    model: writerCall?.model ?? null
  });
  if (!rows[0]?.id) throw new AdminHttpError(502, "Ask TLDR preview persistence could not be confirmed.");
  return rows[0].id;
}

async function saveQuestionOverlay(store: SupabaseReportAdmin, questionId: string, displayQuestion: string, expected: string | null | undefined) {
  const found = questionsById.get(questionId);
  if (!found) throw new Error(`Unknown Ask TLDR question '${questionId}'.`);
  const normalized = displayQuestion.trim().replace(/\s+/gu, " ");
  if (normalized.length < 3 || normalized.length > 240) {
    throw new Error("Question wording must be between 3 and 240 characters.");
  }
  const contentKey = `${QUESTION_PREFIX}${questionId}`;
  const existing = await store.selectOne<GeneratedContentRow>(
    "generated_interpretations",
    new URLSearchParams({ content_key: `eq.${contentKey}`, surface: "eq.ask_tldr", mode: "eq.question", target_date: "is.null", select: "*" })
  );
  requireRevision(existing?.status === "ARCHIVED" ? null : existing?.updated_at ?? null, expected);
  const row = {
    content_key: contentKey,
    surface: "ask_tldr",
    mode: "question",
    status: "DRAFT",
    headline: found.pillar.label,
    summary: found.question.primaryIntent,
    body: normalized,
    sections: {
      schema: "ask-tldr-question-overlay.v1",
      immutableRouting: {
        primaryIntent: found.question.primaryIntent,
        secondaryIntents: found.question.secondaryIntents,
        questionTypes: found.question.questionTypes,
        defaultTimeWindow: found.question.defaultTimeWindow,
        evidenceFocus: found.question.evidenceFocus ?? []
      }
    },
    source_snapshot: {
      contentSystem: "ask-tldr-question-overlay",
      questionId,
      pillarId: found.pillar.id,
      baseDisplayQuestion: found.question.displayQuestion,
      taxonomyVersion: manifestJson.version,
      ownerPreviewOnly: true,
      runtimeEnabled: false
    },
    review_state: "owner_override",
    provider: "content-studio",
    model: null
  };
  if (existing?.id) return updateDraft(store, existing, "question", row);
  const inserted = await store.insert<GeneratedContentRow>("generated_interpretations", row, {
    onConflict: "content_key,target_date,mode", ignoreDuplicates: true
  });
  if (!inserted[0]) throw new AdminHttpError(409, "Question wording changed. Refresh before saving.");
  return inserted[0];
}

function requireRevision(actual: string | null, expected: string | null | undefined) {
  if (actual !== expected) throw new AdminHttpError(409, "This draft changed. Refresh before saving.");
}

async function updateDraft(store: SupabaseReportAdmin, row: GeneratedContentRow, mode: "preview" | "question", changes: Record<string, unknown>) {
  const params = new URLSearchParams({
    id: `eq.${row.id}`,
    surface: "eq.ask_tldr",
    mode: `eq.${mode}`,
    updated_at: row.updated_at ? `eq.${row.updated_at}` : "is.null"
  });
  const [updated] = await store.update<GeneratedContentRow>("generated_interpretations", params.toString(), changes);
  if (!updated) throw new AdminHttpError(409, "This draft changed. Refresh before saving.");
  return updated;
}

async function resetQuestionOverlay(store: SupabaseReportAdmin, questionId: string, expected: string | null | undefined) {
  if (!questionsById.has(questionId)) throw new AdminHttpError(404, "Ask TLDR question was not found.");
  const contentKey = `${QUESTION_PREFIX}${questionId}`;
  const row = await store.selectOne<GeneratedContentRow>("generated_interpretations", new URLSearchParams({
    content_key: `eq.${contentKey}`, surface: "eq.ask_tldr", mode: "eq.question", target_date: "is.null", status: "neq.ARCHIVED", select: "*"
  }));
  requireRevision(row?.updated_at ?? null, expected);
  if (!row) return 0;
  await updateDraft(store, row, "question", { status: "ARCHIVED", review_state: "reset_to_package" });
  return 1;
}

async function reviewPreview(store: SupabaseReportAdmin, previewId: string, decision: "approved" | "rejected", reviewerNotes: string, expected: string | null | undefined) {
  const existing = await store.selectOne<GeneratedContentRow>(
    "generated_interpretations",
    new URLSearchParams({ id: `eq.${previewId}`, surface: "eq.ask_tldr", mode: "eq.preview", select: "*" })
  );
  if (!existing?.content_key.startsWith(PREVIEW_PREFIX)) throw new AdminHttpError(404, "Ask TLDR preview draft was not found.");
  requireRevision(existing.updated_at ?? null, expected);
  return updateDraft(store, existing, "preview", {
    status: decision === "approved" ? "REVIEWED" : "ARCHIVED",
    review_state: decision,
    reviewer_notes: reviewerNotes.trim() || null
  });
}

async function updatePreviewFeedback(store: SupabaseReportAdmin, previewId: string, reviewerNotes: string, status: "approved" | "revoked", expected: string | null | undefined) {
  const existing = await store.selectOne<GeneratedContentRow>(
    "generated_interpretations",
    new URLSearchParams({ id: `eq.${previewId}`, surface: "eq.ask_tldr", mode: "eq.preview", select: "*" })
  );
  if (!existing?.content_key.startsWith(PREVIEW_PREFIX)) throw new AdminHttpError(404, "Ask TLDR preview draft was not found.");
  requireRevision(existing.updated_at ?? null, expected);
  const diagnostics = record(existing.sections) ?? {};
  const pillarId = words(diagnostics.pillarId);
  if (!pillarId || !pillarsById.has(pillarId as AskTldrPillarId)) throw new Error("Preview pillar could not be resolved for owner feedback.");
  const previous = record(diagnostics.ownerFeedback);
  const guidance = status === "approved" ? reviewerNotes.trim() : words(previous?.guidance);
  if (status === "approved" && (guidance.length < 12 || guidance.length > 1200)) {
    throw new Error("Write a reusable owner note between 12 and 1200 characters before using it in future answers.");
  }
  const now = new Date().toISOString();
  const ownerFeedback = {
    schema: "ask-tldr-owner-feedback.v1",
    status,
    guidance,
    pillarId,
    sourcePreviewId: existing.id,
    approvedAt: status === "approved" ? now : words(previous?.approvedAt) || null,
    revokedAt: status === "revoked" ? now : null
  };
  return updateDraft(store, existing, "preview", {
    sections: { ...diagnostics, ownerFeedback },
    reviewer_notes: reviewerNotes.trim() || existing.reviewer_notes || null
  });
}

async function previewAnswer(input: {
  body: AskTldrRequestBody;
  rows: GeneratedContentRow[];
  ownerId: string | null;
  store: SupabaseReportAdmin;
}) {
  const pillarId = input.body.pillarId;
  if (!pillarId || !pillarsById.has(pillarId)) throw new Error("Choose an Ask TLDR pillar first.");
  const pillar = pillarsById.get(pillarId)!;
  const overlays = activeQuestionOverlays(input.rows);
  const ownerCorrections = approvedOwnerCorrections(input.rows, pillarId);
  const now = new Date();
  const chartMode: ChartMode = input.body.chartMode === "test" ? "test" : "owner";
  const chart = chartMode === "test"
    ? testChartContext(input.body.testChart)
    : await ownerChartContext(input.ownerId, input.store);
  if (chart.ready === false) {
    return {
      ok: true as const,
      ownerPreviewOnly: true as const,
      runtimeEnabled: false as const,
      preview: null,
      preparation: { allowed: false, reason: chart.reason },
      chart: { ready: false, mode: chartMode, reason: chart.reason }
    };
  }

  const freeText = words(input.body.freeText);
  if (freeText.length > 1200) throw new AdminHttpError(400, "Keep the question under 1,200 characters.");
  let questionId: string | null = null;
  let questionText = "";
  let timeWindow: AskTldrTimeWindow;
  let classificationResult: Awaited<ReturnType<typeof runAskTldrClassifierCalibration>> | null = null;

  if (freeText) {
    questionText = freeText;
    const classifierScope = askTldrClassifierCalibrationScope({ pillarId, questionText });
    classificationResult = await runAskTldrClassifierCalibration({
      pillar,
      questionText,
      authorization: {
        authorized: true,
        purpose: "ask_tldr_calibration",
        scopeSha256: classifierScope,
        maxCalls: 1
      },
      callModel
    });
    timeWindow = classificationResult.classification.timeWindow ?? "4_months";
  } else {
    questionId = words(input.body.questionId);
    const source = pillar.questions.find((question) => question.id === questionId);
    if (!source) throw new Error("Choose an evergreen question from the selected pillar.");
    const overlay = overlays.get(source.id);
    questionText = words(overlay?.body) || source.displayQuestion;
    timeWindow = source.defaultTimeWindow;
  }

  const reportWindow = await calculatedReportWindow({ chart, pillarId, timeWindow, now });

  let prepared;
  if (freeText && classificationResult) {
    prepared = prepareFreeTextAskTldrCalibration({
      model: answerModel,
      pillar,
      questionText,
      classification: classificationResult.classification,
      reportWindow,
      now,
      ownerCorrections
    });
  } else {
    const sourceQuestion = pillar.questions.find((question) => question.id === questionId)!;
    const effectiveQuestion: AskTldrQuestionDefinition = { ...sourceQuestion, displayQuestion: questionText };
    const effectivePillar: AskTldrPillarDefinition = {
      ...pillar,
      questions: pillar.questions.map((question) => question.id === effectiveQuestion.id ? effectiveQuestion : question)
    };
    prepared = prepareEvergreenAskTldrCalibration({
      model: answerModel,
      pillar: effectivePillar,
      question: effectiveQuestion,
      reportWindow,
      now,
      ownerCorrections
    });
  }

  if (!prepared.preparationAllowed || !prepared.writerRequest) {
    return {
      ok: true as const,
      ownerPreviewOnly: true as const,
      runtimeEnabled: false as const,
      preview: null,
      preparation: {
        allowed: false,
        reason: prepared.preparationBlockReason,
        candidateCount: prepared.candidateCount,
        evidence: summarizeEvidence(prepared)
      },
      chart: { ready: true, mode: chartMode, label: chart.label }
    };
  }

  const scope = askTldrAnswerCalibrationScope(prepared);
  const result = await runPreparedAskTldrAnswerCalibration({
    prepared,
    authorization: {
      authorized: true,
      purpose: "ask_tldr_calibration",
      scopeSha256: scope,
      maxCalls: 4
    },
    callModel
  });
  const fingerprint = chartFingerprint(chart);
  const draftId = await savePreviewDraft({
    store: input.store,
    pillarId,
    questionId,
    questionText,
    source: freeText ? "free_text" : "evergreen",
    chartMode,
    chartLabel: chart.label,
    chartFingerprint: fingerprint,
    prepared,
    result,
    classifier: classificationResult
  }).catch(() => null);

  return {
    ok: true as const,
    ownerPreviewOnly: true as const,
    runtimeEnabled: false as const,
    chart: { ready: true, mode: chartMode, label: chart.label, fingerprint },
    preparation: {
      allowed: true,
      candidateCount: prepared.candidateCount,
      evidence: summarizeEvidence(prepared),
      relevanceReceiptSha256: prepared.relevanceReceipt.receiptSha256,
      voiceReceiptSha256: prepared.voiceReceipt.receiptSha256,
      approvedOwnerCorrections: ownerCorrections.length
    },
    preview: {
      draftId,
      source: freeText ? "free_text" : "evergreen",
      pillarId,
      questionId,
      questionText,
      answer: result.writerOutput.answer,
      factLock: result.factLock,
      judge: result.judge,
      releaseStatus: result.releasePacket?.releaseStatus ?? "blocked",
      blockers: result.releasePacket?.blockers ?? [],
      revision: result.revision,
      calls: result.calls,
      classifier: classificationResult
    }
  };
}

function calibrationTransportAvailable(ownerId: string | null) {
  return Boolean(ownerId && process.env.VERCEL_ENV !== "production"
    && process.env.ASK_TLDR_OWNER_CALIBRATION_ENABLED === "true" && process.env.OPENAI_API_KEY?.trim()
    && writerModelTarget().provider === "openai" && judgeModelTarget().provider === "openai");
}

async function getPayload(ownerId: string | null) {
  let store: SupabaseReportAdmin | null = null;
  let rows: GeneratedContentRow[] = [];
  let storageError: string | null = null;
  try {
    store = contentStore();
    rows = await askRows(store);
  } catch {
    storageError = "Ask TLDR draft storage is unavailable.";
  }
  const chart = store ? await ownerChartContext(ownerId, store) : {
    ready: false as const,
    reason: "Ask TLDR draft storage is unavailable, so the owner chart cannot be loaded here."
  };
  return {
    ok: true as const,
    ownerPreviewOnly: true as const,
    runtimeEnabled: false as const,
    governance: {
      taxonomyVersion: manifestJson.version,
      answerModelVersion: answerModel.version,
      status: answerModelJson.status,
      ownerApproved: answerModelJson.ownerApproved,
      promotionAuthorized: answerModelJson.promotionAuthorized,
      runtimeEnabled: answerModelJson.runtimeEnabled,
      pillarCount: manifestJson.pillarCount,
      questionCount: manifestJson.questionCount
    },
    modelTransport: {
      provider: "openai",
      ready: calibrationTransportAvailable(ownerId),
      label: calibrationTransportAvailable(ownerId) ? "Direct OpenAI" : "Preview generation disabled"
    },
    storage: { available: Boolean(store && !storageError), error: storageError },
    chart: chart.ready === true ? { ready: true, label: chart.label } : { ready: false, reason: chart.reason },
    pillars: effectivePillars(rows),
    history: previewHistory(rows)
  };
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!await requireContentAdmin(req, res)) return;
  const principal = await getContentAdminPrincipal(req);
  if (principal === "local-development") {
    sendJson(res, 401, { ok: false, error: "Sign in with a Content Studio credential." });
    return;
  }
  const ownerId = chartOwnerId(principal);
  try {
    if (req.method === "GET") {
      const view = new URL(req.url ?? "/", "https://studio.invalid").searchParams.get("view");
      sendJson(res, 200, view === "calibration" ? { audit: calibrationAudit, internalAscendantAuthority } : await getPayload(ownerId));
      return;
    }
    if (req.method !== "POST") {
      sendAdminMethodNotAllowed(res, ["GET", "POST"]);
      return;
    }
    const body = await readAdminJsonBody<AskTldrRequestBody>(req, MAX_BODY_BYTES);
    const store = contentStore();
    if (body.action === "save_question") {
      const questionId = words(body.questionId);
      const displayQuestion = words(body.displayQuestion);
      const row = await saveQuestionOverlay(store, questionId, displayQuestion, body.expectedUpdatedAt);
      sendJson(res, 200, { ok: true, ownerPreviewOnly: true, runtimeEnabled: false, row });
      return;
    }
    if (body.action === "reset_question") {
      const archived = await resetQuestionOverlay(store, words(body.questionId), body.expectedUpdatedAt);
      sendJson(res, 200, { ok: true, ownerPreviewOnly: true, runtimeEnabled: false, archived });
      return;
    }
    if (body.action === "review_preview") {
      const previewId = words(body.previewId);
      if (!previewId || (body.decision !== "approved" && body.decision !== "rejected")) {
        throw new Error("Preview id and approved/rejected decision are required.");
      }
      const row = await reviewPreview(store, previewId, body.decision, words(body.reviewerNotes), body.expectedUpdatedAt);
      sendJson(res, 200, { ok: true, ownerPreviewOnly: true, runtimeEnabled: false, row });
      return;
    }
    if (body.action === "approve_feedback" || body.action === "revoke_feedback") {
      const previewId = words(body.previewId);
      if (!previewId) throw new Error("Preview id is required for owner feedback.");
      const row = await updatePreviewFeedback(
        store,
        previewId,
        words(body.reviewerNotes),
        body.action === "approve_feedback" ? "approved" : "revoked",
        body.expectedUpdatedAt
      );
      sendJson(res, 200, { ok: true, ownerPreviewOnly: true, runtimeEnabled: false, row });
      return;
    }
    if (body.action === "preview") {
      if (!calibrationTransportAvailable(ownerId)) throw new AdminHttpError(403, "Owner preview generation is disabled for this session or deployment.");
      const rows = await askRows(store);
      sendJson(res, 200, await previewAnswer({ body, rows, ownerId, store }));
      return;
    }
    sendJson(res, 400, { ok: false, error: "Unknown Ask TLDR admin action." });
  } catch (error) {
    const status = error instanceof AdminHttpError ? error.statusCode : 400;
    sendJson(res, status, {
      ok: false,
      ownerPreviewOnly: true,
      runtimeEnabled: false,
      error: status < 500 && error instanceof Error ? error.message : "Ask TLDR Content Studio could not complete the request."
    });
  }
}