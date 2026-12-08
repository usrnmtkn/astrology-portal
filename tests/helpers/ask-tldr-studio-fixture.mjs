import assert from "node:assert/strict";
import fs from "node:fs";
import { Readable } from "node:stream";
import { prepareEvergreenAskTldrCalibration } from "../../api/_lib/ask-tldr-pipeline.ts";
import { ASK_TLDR_JUDGE_CATEGORIES } from "../../api/_lib/ask-tldr-judge.ts";
import { withWritingRunStore } from "../../src/astro-writing/writingRunArchive.cjs";
import { writingRunArchiveFixture } from "./writing-run-archive.mjs";

const read = name => JSON.parse(fs.readFileSync(new URL(`../../${name}`, import.meta.url), "utf8"));
const model = read("config/ask-tldr/answer-model-v1.json");
const pillar = read("config/ask-tldr/pillars/career.json");
const reportWindow = read("scripts/fixtures/synthetic-report-frozen-facts.json");
const question = pillar.questions.find(item => item.id === "career.recognition");
const fixtureDate = "2026-09-05T12:00:00.000Z";
const owner = "11111111-1111-4111-8111-111111111111";
const environment = {
  NODE_ENV: "production", VERCEL_ENV: "preview", ASK_TLDR_OWNER_CALIBRATION_ENABLED: "true",
  CONTENT_GENERATION_SECRET: "synthetic-studio-emergency", CONTENT_ADMIN_EMAILS: "owner@example.test",
  VITE_SUPABASE_URL: "https://ask-studio.supabase.test", SUPABASE_SERVICE_ROLE_KEY: "synthetic-service",
  VITE_SUPABASE_PUBLISHABLE_KEY: "synthetic-public", OPENAI_API_KEY: "synthetic-model",
  REPORT_WRITER_PROVIDER: "openai", REPORT_JUDGE_PROVIDER: "openai", TLDRASTRO_API_URL: "https://calculation.test"
};

export const askOwnerToken = "synthetic.ask.owner";
export const askPreviewInput = {
  action: "preview", chartMode: "test", pillarId: "career", questionId: question.id,
  testChart: { name: "Synthetic chart", birthDate: "1990-01-02", birthTime: "11:31", timeZone: "America/New_York", locationLabel: "Synthetic town", latitude: 38.051, longitude: -72.051 }
};

export function createAskTldrStudioFixture() {
  const prepared = prepareEvergreenAskTldrCalibration({ model, pillar, question, reportWindow, now: new Date(fixtureDate) });
  assert.ok(prepared.writerRequest, prepared.preparationBlockReason);
  const primaryEvidenceId = prepared.writerRequest.primaryEvidenceId;
  const archive = writingRunArchiveFixture();
  const rows = [];
  const calls = [];
  let sequence = 0;
  let judgeCalls = 0;
  const state = { production: false, blockInitial: true, rows, calls };
  const timestamp = () => new Date(Date.parse(fixtureDate) + ++sequence * 1000).toISOString();
  const response = (value, status = 200) => Response.json(value, { status });

  function storage(url, method, body) {
    const matches = rows.filter(row => [...url.searchParams].every(([key, value]) => {
      if (value === "is.null") return row[key] == null;
      if (value.startsWith("eq.")) return String(row[key]) === value.slice(3);
      if (value.startsWith("neq.")) return String(row[key]) !== value.slice(4);
      if (value.startsWith("in.(")) return value.slice(4, -1).split(",").includes(row[key]);
      return true;
    }));
    if (method === "GET") return response(matches.slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, Number(url.searchParams.get("limit") ?? 250)));
    if (method === "POST") {
      assert.equal(body.surface, "ask_tldr");
      assert.equal(body.status, "DRAFT");
      if (rows.some(row => row.content_key === body.content_key && row.mode === body.mode)) return response([]);
      const updated_at = timestamp();
      const row = { ...body, id: `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`, created_at: updated_at, updated_at };
      rows.push(row);
      return response([row], 201);
    }
    assert.equal(method, "PATCH");
    assert.notEqual(body.status, "LIVE");
    assert.equal(url.searchParams.get("surface"), "eq.ask_tldr");
    assert.ok(url.searchParams.has("updated_at"));
    for (const row of matches) Object.assign(row, body, { updated_at: timestamp() });
    return response(matches);
  }

  async function fetchFixture(input, init) {
    const url = new URL(input);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(init.body) : null;
    calls.push({ origin: url.origin, path: url.pathname, method });
    if (url.href === `${environment.VITE_SUPABASE_URL}/auth/v1/user`) {
      return response({ id: owner, email: headers.get("authorization") === `Bearer ${askOwnerToken}` ? "owner@example.test" : "reader@example.test", user_metadata: { role: "admin" } });
    }
    if (url.origin === environment.VITE_SUPABASE_URL && url.pathname === "/rest/v1/generated_interpretations") {
      assert.equal(headers.get("apikey"), environment.SUPABASE_SERVICE_ROLE_KEY);
      return storage(url, method, body);
    }
    if (url.origin === environment.VITE_SUPABASE_URL && url.pathname === "/rest/v1/user_profiles") {
      assert.equal(url.searchParams.get("user_id"), `eq.${owner}`);
      return response([{ data: { charts: [{ name: "Synthetic owner chart", birthDate: "1990-01-02", birthTime: "11:31", birthLocation: { label: "Synthetic town", latitude: 38.051, longitude: -72.051, timeZone: "America/New_York" } }] } }]);
    }
    if (url.href === "https://calculation.test/timing/report-window") {
      assert.ok(body.natalSubject.datetime.date);
      return response(reportWindow);
    }
    if (url.href === "https://api.openai.com/v1/responses") {
      assert.equal(headers.get("authorization"), "Bearer synthetic-model");
      assert.doesNotMatch(body.input, /1990-01-02|38\.051|-72\.051|11:31/u);
      const schema = body.text.format.name;
      const scores = Object.fromEntries(ASK_TLDR_JUDGE_CATEGORIES.map(key => [key, 4]));
      const rhetoric = { checks: ["CORRECTIO", "TRICOLON", "PURPLE_PROSE"].map(label => ({ label, outcome: "pass", reason: "Synthetic calibration fixture." })), findings: [] };
      let value;
      if (schema.includes("writer")) {
        const revised = body.input.includes("CORRECTIVE REVISION PASS");
        value = {
          answer: `${revised ? "Ask for the credit attached to work people already know is yours. Name the role or decision that credit should change." : "Recognition is more available when others can see the work clearly. Put one result in front of the person who can act on it."}\n\nJupiter opposing your Midheaven around September 18 can bring more attention to your public role. Show a specific result and ask for the title or authority that goes with it.`,
          evidenceIdsUsed: [primaryEvidenceId], primaryEvidenceId, whyNowEvidenceId: primaryEvidenceId, decisionOutcomeClaimed: false
        };
      } else if (schema.includes("judge")) {
        const ownerPassageIds = body.text.format.schema.properties.findings.items.properties.ownerPassageIds.items.enum;
        assert.ok(ownerPassageIds?.length);
        const blocked = state.blockInitial && judgeCalls++ === 0;
        value = {
          scores: blocked ? { ...scores, owner_voice: 3 } : scores, rhetoric,
          timingApplicability: { applicable: true, reason: "Synthetic answer refers to an upcoming transit." },
          findings: blocked ? [{ category: "owner_voice", location: "opening", finding: "Name a specific choice.", evidenceIds: [], ownerPassageIds: [ownerPassageIds[0]] }] : []
        };
      } else {
        value = { route: "in_pillar", primaryIntent: "recognition", secondaryIntents: ["credit", "workload"], questionTypes: ["current_state", "guidance"], timeWindow: "1_month", confidence: "high", reason: "Synthetic recognition request." };
      }
      return response({ id: `fixture-response-${calls.length}`, output_text: JSON.stringify(value) });
    }
    throw Error(`Unexpected network origin or route: ${url.origin}${url.pathname}`);
  }

  async function invoke({ method = "GET", token = askOwnerToken, url = "/api/admin/ask-tldr", body, headers = {} } = {}) {
    const previous = Object.fromEntries(Object.keys(environment).map(name => [name, process.env[name]]));
    const originalFetch = globalThis.fetch;
    const OriginalDate = globalThis.Date;
    try {
      Object.assign(process.env, environment, { VERCEL_ENV: state.production ? "production" : "preview" });
      globalThis.fetch = fetchFixture;
      globalThis.Date = class extends OriginalDate {
        constructor(...args) { super(...(args.length ? args : [fixtureDate])); }
        static now() { return OriginalDate.parse(fixtureDate); }
      };
      const { default: handler } = await import("../../api/admin/ask-tldr.ts");
      const req = Readable.from([]);
      Object.assign(req, { method, url, body, headers: { ...headers, ...(token ? { "x-content-admin-session": token } : {}) } });
      const res = { statusCode: 200, headers: {}, payload: null, setHeader(name, value) { this.headers[name] = value; }, end(value) { this.payload = JSON.parse(value); } };
      await withWritingRunStore(archive.store, () => handler(req, res));
      return { status: res.statusCode, body: res.payload, headers: res.headers };
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.Date = OriginalDate;
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }
  return { state, invoke };
}
