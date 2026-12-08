import {
  ArrowLeft,
  Check,
  CircleAlert,
  Eye,
  MessageCircleQuestion,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  X
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdminAccessGate } from "./AdminStudioPrimitives";
import { adminCredentialHeaders, adminSecretStorageKey, normalizeAdminSecret } from "./adminSecret";
import { loadOwnerSessionAccessToken, watchOwnerSessionAccessToken } from "./ownerSession";
import { studioShellAttributes } from "./studioTheme";

type AskQuestion = {
  id: string;
  displayQuestion: string;
  baseDisplayQuestion: string;
  primaryIntent: string;
  secondaryIntents: string[];
  questionTypes: string[];
  defaultTimeWindow: "1_month" | "4_months" | "12_months";
  evidenceFocus?: string[];
  edited: boolean;
  overlayUpdatedAt: string | null;
};

type AskPillar = {
  id: string;
  label: string;
  description: string;
  questions: AskQuestion[];
};

type ChartMode = "owner" | "test";
type TestChartDraft = {
  name: string;
  birthDate: string;
  birthTime: string;
  timeZone: string;
  locationLabel: string;
  latitude: string;
  longitude: string;
};

type OwnerFeedbackState = {
  status: string;
  guidance: string;
  pillarId: string | null;
  approvedAt: string | null;
  revokedAt: string | null;
} | null;

type AskHistory = {
  id: string;
  question: string;
  answer: string;
  status: string;
  reviewState: string;
  reviewerNotes: string;
  model: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  pillarId: string | null;
  questionId: string | null;
  source: string | null;
  chartMode: string;
  chartLabel: string | null;
  chartFingerprint: string | null;
  ownerFeedback: OwnerFeedbackState;
  diagnostics: Record<string, unknown>;
};

type AskPayload = {
  ok: true;
  ownerPreviewOnly: true;
  runtimeEnabled: false;
  governance: {
    status: string;
    promotionAuthorized: boolean;
    runtimeEnabled: boolean;
    pillarCount: number;
    questionCount: number;
  };
  modelTransport: { provider: string; ready: boolean; label: string };
  storage: { available: boolean; error: string | null };
  chart: { ready: true; label: string } | { ready: false; reason: string };
  pillars: AskPillar[];
  history: AskHistory[];
};

type EvidenceItem = {
  id: string;
  role: "primary" | "supporting";
  label: string;
  kind: string;
  temporalState: string;
  exactAt: string | null;
  relevance: {
    status: string;
    matched: { houses: number[]; angles: string[]; points: string[] };
  };
};

type PreviewResponse = {
  ok: true;
  ownerPreviewOnly: true;
  runtimeEnabled: false;
  chart: { ready: true; mode: ChartMode; label: string; fingerprint?: string } | { ready: false; mode: ChartMode; reason: string };
  preparation: {
    allowed: boolean;
    reason?: string | null;
    evidence?: EvidenceItem[];
    relevanceReceiptSha256?: string;
    voiceReceiptSha256?: string;
    approvedOwnerCorrections?: number;
  };
  preview: null | {
    draftId: string | null;
    questionText: string;
    answer: string;
    factLock: { passed?: boolean };
    judge: Record<string, unknown> | null;
    releaseStatus: string;
    blockers: string[];
    revision: { attempted?: boolean; reason?: string; trigger?: string } | null;
    calls: Array<{ role: string; stage?: string; provider: string | null; model: string | null }>;
    classifier: unknown;
  };
};

type ApiError = { error?: string };
type View = "preview" | "questions" | "calibration" | "drafts";
type Calibration = {
  audit: {
    totalQuestions: number;
    counts: Record<string, number>;
    rows: Array<{ questionId: string; question: string; status: string; blockReason?: string | null }>;
  };
  internalAscendantAuthority: { meaning: string; boundaries: string[]; approvedOn: string };
};

const emptyTestChart: TestChartDraft = {
  name: "Test chart",
  birthDate: "",
  birthTime: "",
  timeZone: "",
  locationLabel: "",
  latitude: "",
  longitude: ""
};

function formatDate(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString();
}

function compactHash(value?: string | null) {
  return value ? `${value.slice(0, 10)}…${value.slice(-6)}` : "";
}

function finiteCoordinate(value: string, min: number, max: number) {
  const number = Number(value);
  return value.trim() !== "" && Number.isFinite(number) && number >= min && number <= max;
}

function revisionKey(row: AskHistory) {
  const questionKey = row.questionId || row.question.trim().toLowerCase();
  const chartKey = row.chartFingerprint || `${row.chartMode}:${row.chartLabel ?? ""}`;
  return `${questionKey}::${chartKey}`;
}

export default function AskTldrStudio() {
  const lastLoad = useRef(0);
  const [payload, setPayload] = useState<AskPayload | null>(null);
  const [credential, setCredential] = useState("");
  const [emergencySecret, setEmergencySecret] = useState(() => normalizeAdminSecret(window.localStorage.getItem(adminSecretStorageKey) ?? ""));
  const [bootstrapping, setBootstrapping] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("preview");
  const [pillarId, setPillarId] = useState("career");
  const [questionId, setQuestionId] = useState("career.recognition");
  const [useFreeText, setUseFreeText] = useState(false);
  const [freeText, setFreeText] = useState("");
  const [chartMode, setChartMode] = useState<ChartMode>("owner");
  const [testChart, setTestChart] = useState<TestChartDraft>(emptyTestChart);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [calibration, setCalibration] = useState<Calibration | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [questionSearch, setQuestionSearch] = useState("");
  const [questionDrafts, setQuestionDrafts] = useState<Record<string, string>>({});
  const [savingQuestionId, setSavingQuestionId] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState("");

  async function request<T>(nextCredential: string, init?: RequestInit, calibrationView = false): Promise<T> {
    const normalized = normalizeAdminSecret(nextCredential);
    if (!normalized) throw new Error("Owner access is required.");
    const headers = new Headers(init?.headers);
    for (const [key, value] of Object.entries(adminCredentialHeaders(normalized))) headers.set(key, value);
    if (init?.body) headers.set("content-type", "application/json");
    const response = await fetch(calibrationView ? "/api/admin/ask-tldr?view=calibration" : "/api/admin/ask-tldr", { ...init, headers });
    const body = await response.json().catch(() => null) as T | ApiError | null;
    if (!response.ok || body === null) {
      const apiError = body as ApiError | null;
      throw new Error(apiError?.error || `Ask TLDR request failed (${response.status}).`);
    }
    return body as T;
  }

  async function showCalibration() {
    setView("calibration");
    if (calibration || calibrating) return;
    setCalibrating(true);
    setError("");
    try {
      setCalibration(await request<Calibration>(credential, undefined, true));
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Calibration could not load.");
    } finally {
      setCalibrating(false);
    }
  }

  function hydrate(next: AskPayload) {
    setQuestionDrafts(Object.fromEntries(next.pillars.flatMap((pillar) => pillar.questions.map((question) => [question.id, question.displayQuestion]))));
    setReviewNotes(Object.fromEntries(next.history.map((row) => [row.id, row.reviewerNotes])));
  }

  async function loadStudio(nextCredential: string) {
    const normalized = normalizeAdminSecret(nextCredential);
    if (!normalized) return;
    const load = ++lastLoad.current;
    setLoading(true);
    setError("");
    try {
      const next = await request<AskPayload>(normalized);
      if (load !== lastLoad.current) return;
      setCredential(normalized);
      setPayload(next);
      hydrate(next);
      const activePillar = next.pillars.find((pillar) => pillar.id === pillarId) ?? next.pillars[0];
      if (activePillar && !activePillar.questions.some((question) => question.id === questionId)) {
        setPillarId(activePillar.id);
        setQuestionId(activePillar.questions[0]?.id ?? "");
      }
    } catch (nextError) {
      if (load !== lastLoad.current) return;
      setPayload(null);
      setError(nextError instanceof Error ? nextError.message : "Ask TLDR Studio could not be loaded.");
    } finally {
      if (load === lastLoad.current) setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const saved = normalizeAdminSecret(window.localStorage.getItem(adminSecretStorageKey) ?? "");
    void loadOwnerSessionAccessToken().then((token) => {
      if (cancelled) return;
      const nextCredential = token || saved;
      if (nextCredential) void loadStudio(nextCredential);
      setBootstrapping(false);
    });
    const stopWatching = watchOwnerSessionAccessToken((token) => {
      if (cancelled) return;
      if (token || saved) void loadStudio(token || saved);
      else {
        lastLoad.current++;
        setPayload(null);
        setCalibration(null);
        setCredential("");
        setPreview(null);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
      lastLoad.current++;
      stopWatching();
    };
  }, []);

  const selectedPillar = payload?.pillars.find((pillar) => pillar.id === pillarId) ?? null;
  const selectedQuestion = selectedPillar?.questions.find((question) => question.id === questionId) ?? null;
  const chartReason = payload && !payload.chart.ready ? payload.chart.reason : "";
  const testChartReady = Boolean(
    testChart.birthDate
    && testChart.birthTime
    && testChart.timeZone.trim()
    && testChart.locationLabel.trim()
    && finiteCoordinate(testChart.latitude, -90, 90)
    && finiteCoordinate(testChart.longitude, -180, 180)
  );
  const selectedChartReady = chartMode === "test" ? testChartReady : Boolean(payload?.chart.ready);
  const visibleQuestions = useMemo(() => {
    if (!payload) return [] as Array<{ pillar: AskPillar; question: AskQuestion }>;
    const term = questionSearch.trim().toLowerCase();
    return payload.pillars.flatMap((pillar) => pillar.questions.map((question) => ({ pillar, question }))).filter(({ pillar, question }) => (
      !term
      || pillar.label.toLowerCase().includes(term)
      || question.displayQuestion.toLowerCase().includes(term)
      || question.primaryIntent.toLowerCase().includes(term)
      || question.id.toLowerCase().includes(term)
    ));
  }, [payload, questionSearch]);

  function changePillar(nextPillarId: string) {
    setPillarId(nextPillarId);
    const next = payload?.pillars.find((pillar) => pillar.id === nextPillarId);
    setQuestionId(next?.questions[0]?.id ?? "");
    setPreview(null);
  }

  function changeChartMode(nextMode: ChartMode) {
    setChartMode(nextMode);
    setPreview(null);
    setError("");
  }

  function updateTestChart(key: keyof TestChartDraft, value: string) {
    setTestChart((current) => ({ ...current, [key]: value }));
    setPreview(null);
  }

  function submitEmergencyAccess() {
    const normalized = normalizeAdminSecret(emergencySecret);
    if (!normalized) return;
    window.localStorage.setItem(adminSecretStorageKey, normalized);
    void loadStudio(normalized);
  }

  async function generatePreview() {
    if (!credential || !selectedPillar) return;
    if (useFreeText && !freeText.trim()) {
      setError("Type a question before generating a free-text preview.");
      return;
    }
    if (!useFreeText && !selectedQuestion) return;
    if (!selectedChartReady) {
      setError(chartMode === "test" ? "Complete the test chart birth time, time zone, location, latitude, and longitude first." : chartReason || "Your owner chart is not available.");
      return;
    }
    if (!payload?.modelTransport.ready) {
      setError("Preview generation is disabled for this session or deployment.");
      return;
    }
    setGenerating(true);
    setError("");
    setPreview(null);
    try {
      const next = await request<PreviewResponse>(credential, {
        method: "POST",
        body: JSON.stringify({
          action: "preview",
          pillarId: selectedPillar.id,
          questionId: useFreeText ? undefined : selectedQuestion?.id,
          freeText: useFreeText ? freeText.trim() : undefined,
          chartMode,
          testChart: chartMode === "test" ? {
            ...testChart,
            latitude: Number(testChart.latitude),
            longitude: Number(testChart.longitude)
          } : undefined
        })
      });
      setPreview(next);
      if (next.preview?.draftId) await loadStudio(credential);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Ask TLDR preview could not be generated.");
    } finally {
      setGenerating(false);
    }
  }

  async function saveQuestion(question: AskQuestion) {
    const displayQuestion = questionDrafts[question.id]?.trim() ?? "";
    if (!credential || !displayQuestion) return;
    setSavingQuestionId(question.id);
    try {
      await request(credential, { method: "POST", body: JSON.stringify({ action: "save_question", questionId: question.id, displayQuestion, expectedUpdatedAt: question.overlayUpdatedAt }) });
      await loadStudio(credential);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Question wording could not be saved.");
    } finally {
      setSavingQuestionId("");
    }
  }

  async function resetQuestion(question: AskQuestion) {
    if (!credential) return;
    setSavingQuestionId(question.id);
    try {
      await request(credential, { method: "POST", body: JSON.stringify({ action: "reset_question", questionId: question.id, expectedUpdatedAt: question.overlayUpdatedAt }) });
      await loadStudio(credential);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Question wording could not be reset.");
    } finally {
      setSavingQuestionId("");
    }
  }

  async function reviewDraft(row: AskHistory, decision: "approved" | "rejected") {
    if (!credential) return;
    setReviewingId(row.id);
    try {
      await request(credential, {
        method: "POST",
        body: JSON.stringify({ action: "review_preview", previewId: row.id, expectedUpdatedAt: row.updatedAt, decision, reviewerNotes: reviewNotes[row.id] ?? "" })
      });
      await loadStudio(credential);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Preview review could not be saved.");
    } finally {
      setReviewingId("");
    }
  }

  async function setFutureFeedback(row: AskHistory, action: "approve_feedback" | "revoke_feedback") {
    if (!credential) return;
    const note = reviewNotes[row.id]?.trim() ?? "";
    if (action === "approve_feedback" && note.length < 12) {
      setError("Write the reusable lesson in Owner notes before using it in future answers.");
      return;
    }
    setReviewingId(row.id);
    setError("");
    try {
      await request(credential, {
        method: "POST",
        body: JSON.stringify({ action, previewId: row.id, expectedUpdatedAt: row.updatedAt, reviewerNotes: note })
      });
      await loadStudio(credential);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Owner feedback could not be updated.");
    } finally {
      setReviewingId("");
    }
  }

  if (!payload && (bootstrapping || loading)) {
    return <main className="admin-dashboard studio-standalone" {...studioShellAttributes()}><section className="admin-main studio-stack ask-tldr-workspace"><h1>Loading Ask TLDR…</h1></section></main>;
  }

  if (!payload) {
    return (
      <main className="admin-dashboard studio-standalone" {...studioShellAttributes()}>
        <section className="admin-main studio-stack ask-tldr-workspace">
          <a href="/admin/content"><ArrowLeft size={15} aria-hidden="true" /> Content Studio</a>
          <h1>Ask TLDR</h1>
          <AdminAccessGate disabled={!normalizeAdminSecret(emergencySecret)} onChange={setEmergencySecret} onSubmit={submitEmergencyAccess} value={emergencySecret} />
          {error && <p role="alert">{error}</p>}
        </section>
      </main>
    );
  }

  return (
    <main className="admin-dashboard studio-standalone" {...studioShellAttributes()}>
      <section className="admin-main studio-stack ask-tldr-workspace">
        <header className="studio-inline" data-justify="between" data-align="start">
          <div>
            <a href="/admin/content"><ArrowLeft size={15} aria-hidden="true" /> Content Studio</a>
            <h1>Ask TLDR</h1>
            <p>Edit governed question wording, preview answers against your chart or a test chart, and review saved calibration drafts.</p>
          </div>
          <button type="button" className="admin-create-button admin-secondary-button" onClick={() => void loadStudio(credential)} disabled={loading}>
            <RefreshCw size={16} aria-hidden="true" /> {loading ? "Refreshing…" : "Refresh"}
          </button>
        </header>

        <section className="studio-surface studio-inline" data-gap="md">
          <strong><Sparkles size={16} aria-hidden="true" /> Owner preview only</strong>
          <span>Runtime: <strong>{payload.governance.runtimeEnabled ? "ON" : "OFF"}</strong></span>
          <span>{payload.governance.questionCount} questions · {payload.governance.pillarCount} pillars</span>
          <span>Owner chart: <strong>{payload.chart.ready ? payload.chart.label : "not available"}</strong></span>
          <span>Model: <strong>{payload.modelTransport.label}</strong></span>
        </section>

        {!payload.storage.available && <p role="alert" className="studio-surface">Draft storage unavailable: {payload.storage.error}</p>}
        {!payload.modelTransport.ready && <p role="alert" className="studio-surface"><CircleAlert size={17} aria-hidden="true" /> Preview generation is disabled for this session or deployment.</p>}
        {chartMode === "owner" && !payload.chart.ready && <p role="alert" className="studio-surface"><CircleAlert size={17} aria-hidden="true" /> {chartReason}</p>}
        {error && <p role="alert" className="studio-surface">{error}</p>}

        <nav className="studio-inline" aria-label="Ask TLDR Studio sections">
          <button type="button" className={view === "preview" ? "admin-create-button" : "admin-create-button admin-secondary-button"} aria-pressed={view === "preview"} onClick={() => setView("preview")}><Eye size={16} aria-hidden="true" /> Preview</button>
          <button type="button" className={view === "questions" ? "admin-create-button" : "admin-create-button admin-secondary-button"} aria-pressed={view === "questions"} onClick={() => setView("questions")}><MessageCircleQuestion size={16} aria-hidden="true" /> Questions ({payload.governance.questionCount})</button>
          <button type="button" className={view === "calibration" ? "admin-create-button" : "admin-create-button admin-secondary-button"} aria-pressed={view === "calibration"} onClick={() => void showCalibration()}>Calibration</button>
          <button type="button" className={view === "drafts" ? "admin-create-button" : "admin-create-button admin-secondary-button"} aria-pressed={view === "drafts"} onClick={() => setView("drafts")}><Save size={16} aria-hidden="true" /> Draft review ({payload.history.length})</button>
        </nav>

        {view === "preview" && (
          <div className="ask-tldr-columns">
            <section className="studio-surface">
              <h2>Ask a question</h2>
              <p className="admin-eyebrow">Chart</p>
              <div className="studio-inline">
                <button type="button" className={chartMode === "owner" ? "admin-create-button" : "admin-create-button admin-secondary-button"} onClick={() => changeChartMode("owner")}>My chart</button>
                <button type="button" className={chartMode === "test" ? "admin-create-button" : "admin-create-button admin-secondary-button"} onClick={() => changeChartMode("test")}>Test chart</button>
              </div>
              {chartMode === "owner" ? (
                <p className="studio-text" data-tone="secondary">{payload.chart.ready ? `Using ${payload.chart.label}.` : chartReason}</p>
              ) : (
                <div className="studio-surface studio-stack">
                  <div className="ask-tldr-fields">
                    <label className="studio-stack ask-tldr-field-wide" data-gap="sm">Chart name
                      <input value={testChart.name} onChange={(event) => updateTestChart("name", event.target.value)} placeholder="Test chart" />
                    </label>
                    <label className="studio-stack" data-gap="sm">Birth date
                      <input type="date" value={testChart.birthDate} onChange={(event) => updateTestChart("birthDate", event.target.value)} />
                    </label>
                    <label className="studio-stack" data-gap="sm">Birth time
                      <input type="time" value={testChart.birthTime} onChange={(event) => updateTestChart("birthTime", event.target.value)} />
                    </label>
                    <label className="studio-stack ask-tldr-field-wide" data-gap="sm">Time zone
                      <input value={testChart.timeZone} onChange={(event) => updateTestChart("timeZone", event.target.value)} placeholder="America/New_York" />
                    </label>
                    <label className="studio-stack ask-tldr-field-wide" data-gap="sm">Location
                      <input value={testChart.locationLabel} onChange={(event) => updateTestChart("locationLabel", event.target.value)} placeholder="New York, NY" />
                    </label>
                    <label className="studio-stack" data-gap="sm">Latitude
                      <input type="number" step="any" value={testChart.latitude} onChange={(event) => updateTestChart("latitude", event.target.value)} placeholder="40.7128" />
                    </label>
                    <label className="studio-stack" data-gap="sm">Longitude
                      <input type="number" step="any" value={testChart.longitude} onChange={(event) => updateTestChart("longitude", event.target.value)} placeholder="-74.0060" />
                    </label>
                  </div>
                  <p className="studio-text" data-tone="secondary">Birth data is sent only to the calculation service for this preview. Draft Review stores the chart label and a fingerprint, not the birth data.</p>
                </div>
              )}

              <label className="studio-stack" data-gap="sm">Pillar
                <select value={pillarId} onChange={(event) => changePillar(event.target.value)}>{payload.pillars.map((pillar) => <option key={pillar.id} value={pillar.id}>{pillar.label}</option>)}</select>
              </label>
              <div className="studio-inline">
                <button type="button" className={!useFreeText ? "admin-create-button" : "admin-create-button admin-secondary-button"} onClick={() => setUseFreeText(false)}>Evergreen</button>
                <button type="button" className={useFreeText ? "admin-create-button" : "admin-create-button admin-secondary-button"} onClick={() => setUseFreeText(true)}>Free text</button>
              </div>
              {useFreeText ? (
                <label className="studio-stack" data-gap="sm">Your question
                  <textarea rows={5} maxLength={1200} value={freeText} onChange={(event) => setFreeText(event.target.value)} placeholder={`Ask something about ${selectedPillar?.label ?? "this area of life"}…`} />
                </label>
              ) : (
                <label className="studio-stack" data-gap="sm">Question
                  <select value={questionId} onChange={(event) => setQuestionId(event.target.value)}>{selectedPillar?.questions.map((question) => <option key={question.id} value={question.id}>{question.displayQuestion}</option>)}</select>
                </label>
              )}
              <p className="studio-text" data-tone="secondary">{selectedPillar?.description}</p>
              <button type="button" className="admin-create-button" onClick={() => void generatePreview()} disabled={generating || !selectedChartReady || !payload.storage.available || !payload.modelTransport.ready || (useFreeText ? !freeText.trim() : !selectedQuestion)}>
                <Sparkles size={16} aria-hidden="true" /> {generating ? "Generating governed preview…" : "Generate owner preview"}
              </button>
              <p className="studio-text" data-tone="secondary">Evergreen: 2 calls when the first draft passes; up to 4 after one judge-requested rewrite. Free text adds one classifier call, for a maximum of 5. Public runtime remains disabled.</p>
            </section>

            <section className="studio-surface" aria-live="polite">
              {!preview && <p className="studio-text" data-tone="secondary">{generating ? "Calculating, writing, and checking…" : "Your reader-facing answer will appear here and save to Draft review."}</p>}
              {preview && !preview.preview && <><h2>Generation stopped safely</h2><p>{preview.preparation.reason ?? "The governed evidence was not sufficient for this question."}</p></>}
              {preview?.preview && (
                <>
                  <p className="admin-eyebrow">Reader-facing preview · {preview.chart.ready ? preview.chart.label : chartMode}</p>
                  <h2>{preview.preview.questionText}</h2>
                  <div className="studio-text ask-tldr-prose" data-size="body">{preview.preview.answer}</div>
                  {preview.preview.revision?.attempted && <p><strong>Rewritten once after the first judge block.</strong> The answer above is the corrected draft and the displayed judge result is the final re-judge.</p>}
                  <p>Fact lock: <strong>{preview.preview.factLock.passed ? "passed" : "blocked"}</strong> · Judge: <strong>{preview.preview.releaseStatus}</strong></p>
                  {preview.preview.blockers.length > 0 && <p role="alert">Release blockers: {preview.preview.blockers.join(", ")}</p>}
                  <details>
                    <summary>Why this answer / evidence inspector</summary>
                    {(preview.preparation.evidence ?? []).map((factor) => (
                      <div key={factor.id} className="studio-surface studio-stack">
                        <strong>{factor.role === "primary" ? "Primary" : "Supporting"}: {factor.label}</strong>
                        <p className="studio-text" data-tone="secondary">{factor.kind} · {factor.temporalState}{factor.exactAt ? ` · exact ${factor.exactAt}` : ""}</p>
                        <p>Matched: {[
                          ...factor.relevance.matched.houses.map((house) => `${house}H`),
                          ...factor.relevance.matched.angles,
                          ...factor.relevance.matched.points
                        ].join(", ") || "governed bridge"}</p>
                      </div>
                    ))}
                    <small className="studio-text" data-tone="secondary">Relevance {compactHash(preview.preparation.relevanceReceiptSha256)} · voice {compactHash(preview.preparation.voiceReceiptSha256)} · approved owner feedback used: {preview.preparation.approvedOwnerCorrections ?? 0}</small>
                  </details>
                  <details><summary>Model calls, revision, and judge detail</summary><pre className="ask-tldr-prose">{JSON.stringify({ calls: preview.preview.calls, revision: preview.preview.revision, judge: preview.preview.judge, classifier: preview.preview.classifier }, null, 2)}</pre></details>
                </>
              )}
            </section>
          </div>
        )}

        {view === "questions" && (
          <section>
            <div className="admin-search-input-shell studio-inline" data-align="center"><Search size={17} aria-hidden="true" /><input aria-label="Search questions" value={questionSearch} onChange={(event) => setQuestionSearch(event.target.value)} placeholder="Search question, pillar, intent, or ID" /></div>
            <div className="studio-stack" data-gap="md">
              {visibleQuestions.map(({ pillar, question }) => {
                const draft = questionDrafts[question.id] ?? question.displayQuestion;
                const changed = draft.trim() !== question.displayQuestion;
                return (
                  <article key={question.id} className="studio-surface">
                    <p className="admin-eyebrow">{pillar.label} · {question.id}</p>
                    <label className="studio-stack" data-gap="sm">Reader-facing question
                      <input value={draft} onChange={(event) => setQuestionDrafts((current) => ({ ...current, [question.id]: event.target.value }))} />
                    </label>
                    {question.edited && <p className="studio-text" data-tone="secondary">Package wording: {question.baseDisplayQuestion}</p>}
                    <div className="studio-inline">
                      <button type="button" className="admin-create-button" disabled={!changed || savingQuestionId === question.id || !payload.storage.available} onClick={() => void saveQuestion(question)}><Save size={15} aria-hidden="true" /> Save wording</button>
                      {question.edited && <button type="button" className="admin-create-button admin-secondary-button" disabled={savingQuestionId === question.id} onClick={() => void resetQuestion(question)}><RotateCcw size={15} aria-hidden="true" /> Reset to package</button>}
                    </div>
                    <details className="admin-workspace-details"><summary>Advanced routing (read-only)</summary><p>Intent: {question.primaryIntent} · Types: {question.questionTypes.join(", ")} · Window: {question.defaultTimeWindow}</p><p>Secondary intents: {question.secondaryIntents.join(", ")}</p><p>Evidence focus: {question.evidenceFocus?.join(" · ") || "pillar defaults"}</p></details>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {view === "calibration" && (
          <section className="studio-surface" aria-label="Answer calibration">
            <h2>Answer calibration</h2>
            <p>Readiness is measured on a fixed synthetic chart.</p>
            {calibrating && <p role="status">Loading calibration…</p>}
            {!calibrating && !calibration && <button type="button" className="admin-create-button" onClick={() => void showCalibration()}>Retry calibration</button>}
            {calibration && <>
              <p>{calibration.audit.counts.primary_question_ready ?? 0} of {calibration.audit.totalQuestions} questions have enough governed evidence in this fixture.</p>
              <details className="admin-workspace-details"><summary>Internal natal Ascendant authority</summary>
                <p>{calibration.internalAscendantAuthority.meaning}</p>
                <ul>{calibration.internalAscendantAuthority.boundaries.map(boundary => <li key={boundary}>{boundary}</li>)}</ul>
              </details>
              <ul className="studio-stack" data-gap="sm">{calibration.audit.rows.map(row =>
                <li key={row.questionId}><strong>{row.question}</strong> · {row.status.replaceAll("_", " ")}</li>
              )}</ul>
            </>}
          </section>
        )}

        {view === "drafts" && (
          <section className="studio-stack" data-gap="md">
            {payload.history.length === 0 && <div className="studio-surface"><h2>No Ask TLDR drafts yet.</h2><p className="studio-text" data-tone="secondary">Generate an owner preview and it will appear here automatically.</p></div>}
            {payload.history.map((row, index) => {
              const previous = payload.history.slice(index + 1).find((candidate) => revisionKey(candidate) === revisionKey(row));
              const pillarLabel = payload.pillars.find((pillar) => pillar.id === row.pillarId)?.label ?? row.pillarId ?? "this pillar";
              const feedbackActive = row.ownerFeedback?.status === "approved";
              const note = reviewNotes[row.id] ?? "";
              return (
                <article key={row.id} className="studio-surface">
                  <p className="admin-eyebrow">{row.reviewState.replaceAll("_", " ")} · {formatDate(row.createdAt)} · {row.chartMode === "test" ? "test chart" : "owner chart"}{row.chartLabel ? ` · ${row.chartLabel}` : ""}</p>
                  <h2>{row.question}</h2>
                  <div className="studio-text ask-tldr-prose" data-size="body">{row.answer}</div>
                  {previous && (
                    <details className="admin-workspace-details">
                      <summary>Compare with previous revision</summary>
                      <div className="ask-tldr-columns">
                        <div className="studio-surface"><strong>Current · {formatDate(row.createdAt)}</strong><p className="studio-text ask-tldr-prose" data-size="body">{row.answer}</p></div>
                        <div className="studio-surface"><strong>Previous · {formatDate(previous.createdAt)}</strong><p className="studio-text ask-tldr-prose" data-size="body">{previous.answer}</p></div>
                      </div>
                    </details>
                  )}
                  <label className="studio-stack" data-gap="sm">Owner notes<textarea rows={3} value={note} onChange={(event) => setReviewNotes((current) => ({ ...current, [row.id]: event.target.value }))} placeholder="What was right, wrong, missing, too generic, or off-voice?" /></label>
                  <div className="studio-inline">
                    <button type="button" className="admin-create-button" disabled={reviewingId === row.id} onClick={() => void reviewDraft(row, "approved")}><Check size={15} aria-hidden="true" /> Approve preview</button>
                    <button type="button" className="admin-create-button admin-secondary-button" disabled={reviewingId === row.id} onClick={() => void reviewDraft(row, "rejected")}><X size={15} aria-hidden="true" /> Reject preview</button>
                    {feedbackActive ? (
                      <button type="button" className="admin-create-button admin-secondary-button" disabled={reviewingId === row.id} onClick={() => void setFutureFeedback(row, "revoke_feedback")}><RotateCcw size={15} aria-hidden="true" /> Stop using note in future {pillarLabel} answers</button>
                    ) : (
                      <button type="button" className="admin-create-button admin-secondary-button" disabled={reviewingId === row.id || note.trim().length < 12} onClick={() => void setFutureFeedback(row, "approve_feedback")}><Sparkles size={15} aria-hidden="true" /> Use note in future {pillarLabel} answers</button>
                    )}
                  </div>
                  {feedbackActive && <p className="studio-text" data-tone="secondary"><strong>Future guidance active for {pillarLabel}:</strong> {row.ownerFeedback?.guidance}</p>}
                  {!feedbackActive && <p className="studio-text" data-tone="secondary">Rejecting a preview does not teach future answers by itself. Only the separate future-guidance button promotes your note into the governed writer/judge evidence for this pillar.</p>}
                  <details className="admin-workspace-details"><summary>Evidence, judge, revision, and release packet</summary><pre className="ask-tldr-prose">{JSON.stringify(row.diagnostics, null, 2)}</pre></details>
                </article>
              );
            })}
          </section>
        )}
      </section>
    </main>
  );
}