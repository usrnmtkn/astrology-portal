# Affected API and browser checks

The owner requested affected tests on 2026-11-12 to avoid routine complete-suite
reruns. The existing `content-studio-api`, `browser-release-gate` and
`project-privacy` requirements remain in place. Privacy workflows, ruleset,
permissions and bypass settings are unchanged.

## Selection

Use `node scripts/ci-affected-tests.mjs --worktree` for a local estimate before
running expensive checks. Use the frozen revision for release evidence.

Display wording across the reader and Content Studio gets a focused plan.
The selector parses the previous and current versions of each file. It accepts
visible JSX text, accessibility and display attributes, named label and prose
fields, label dictionaries, and wording around unchanged template variables.
This includes shared components and supported JSON copy. The plan combines
the affected screens' browser journeys, direct test dependencies, the reader
copy check and build checks. For example, changing a Friends button and a
Settings heading together keeps checks for both screens. A wording change
that reaches a shared content registry keeps its status, native runtime and
Studio CRUD contracts. Loading that registry in a test fixture alone does
not select journeys for unrelated content. Direct imports and rendering
harnesses still select their complete files.

Links, variable names, catalog keys, control values, imports and executable
code must stay the same. A missing base, a parse error or an unrecognized
edit uses normal selection for that file. Server code, generated content,
protected Calendar readings and timing rules keep their existing checks.
Missing required journeys force full coverage. The seven Sky labels keep
their dedicated checks, and scheduled full regressions are unchanged.

Calendar has a narrow path for changes to literal phase paragraphs and planetary
hour previews, activities, rituals and contact guidance. It compares parsed
TypeScript with the base and requires the same keys and executable structure.
A new phase table must match the complete eight-phase literal schema. Changed
timing, aspect matching, phase keys or unverified reading structures select the
full catalog. Only local card value edits in lunar-calendar.css and
calendar-planetary-hours.css qualify for the style shortcut. Other CSS follows
normal surface selection. Each file adds its own consumers to the union.
Direct imports, fixtures, pinned Calendar journeys, alignment and both visual
themes remain covered. A missing pinned contract forces full coverage.

Sky dignity has a separate workflow that exercises all combinations, Studio
drafts, rendering and the production page. The affected plan keeps the reader
copy and Studio contracts, direct consumers and the Sky overview, loading,
dated navigation, mobile and desktop journeys. Changes to the shared CMS keys
qualify only when the other keys, helpers and imports are unchanged. A change
to the shared catalog or the dignity calculation retains full selection.

When only the seven Sky planet topic strings change, the selector keeps the
dignity layout and visibility tests, direct consumers, API contracts and build
checks. The dedicated Sky workflow still checks the exact labels, accessibility
and deployed page. Any change to the surrounding code or planet keys keeps the
broader selection. Each additional file contributes its own checks.

Nightly runs on main select every API command and database contract at 06:43 UTC
and every browser profile at 07:17 UTC. Separate concurrency groups keep those
runs independent from PR and push checks. The Studio and reader matrices use
up to eight and three workers respectively, with the full split retained for
independently shardable files. Horoscope reader journeys use four workers.
Changes to browser workflow topology exercise the whole browser catalog.

Both API and browser workflows always report their aggregate checks. Each first
checks out its tested revision, installs its own locked dependencies and verifies
the selector/runner contracts. The plan records the exact head, base, changed
paths, selected API commands, database contracts, browser specs and browser jobs.

PR selection uses the merge base with the PR base. Main pushes use their before
and after commits. Renames are represented as removal plus addition. A manual
dispatch uses the previous commit when no explicit base is supplied. Invalid or
unavailable revision evidence fails selection. It cannot authorize a skipped gate.

API selection follows imports, re-exports, literal worker/fixture paths, nested
npm test scripts and referenced publication migrations. The complete API npm
script remains the command catalog; existing source-only preview API contracts
are also eligible. Selection runs at command granularity. A changed test-only
browser file does not select API tests. Shared styling selects browser surfaces
without selecting API commands. Publication/concurrency, weekly database
and variable contracts are included when their dependencies change.

Browser selection runs at spec granularity. Changed specs select their existing
workflow destinations; dependent helpers select their consumers. Studio source
changes select Studio surfaces, with explicit Natal source ownership for its
previews. Shared or unclassified runtime dependencies conservatively select the
complete affected catalog and record the reason. Dependency and build changes
can therefore affect many tests; that is distinct from running every suite for
a test-only edit. Unchanged runtime code in a CI-policy-only PR needs only the
selector/runner and workflow contracts, plus the ordinary privacy gate.

Web presentation files (`.tsx`, `.jsx`, and CSS) use the browser journeys for
their UI surfaces. The selector associates hash/path routes with the sources
composed on Friends, You, Sky, Calendar, Horoscopes, Account, Settings, Learn,
Auth, and Reports. This also covers components passed into route wrappers by
`App.tsx`. Surface CSS stays with that surface; shared styles, global App UI,
and unmapped components keep broad browser coverage. An App helper import in
a journey with an explicit route does not select unrelated App views. Journeys
without route evidence retain conservative App dependencies.

CSS selects no API commands. Other UI changes retain API commands that actually
import or render them, rather than expanding to the whole API catalog. Type-only
imports/exports and path metadata do not execute modules. Text and fixture reads
depend on the referenced bytes without following that file's imports; executable
imports, re-exports, Vite SSR modules, worker URLs, and CSS imports remain
transitive. Unknown runtime changes and shared data/dependency changes retain
the full fallback. Complete selected browser specs still run; this does not
filter individual cases or weaken the required gates.

Indexed writing modules and assertion helpers select their actual API and browser
consumers. Node subprocess entries, including `fork(path.resolve(...))`, retain
the entry module's transitive imports; reading a source file as text does not
execute its imports. An unmapped writing module still selects the full fallback.

The shared Calendar passage renderer, Moon cycle and fallback helpers, and
lunation and transition phrase bindings use an explicit source list. Their
selection follows imports across the API, Studio and reader, and also retains
Calendar and lunation journeys, Studio previews, and audited browser navigation
that reaches these surfaces dynamically. Publication concurrency, variable
checks and canonical builds remain in this scope. A missing source or registered
contract restores the broad selection. Other Calendar modules use the existing
fallback until their consumers are mapped.

Use `node scripts/ci-affected-tests.mjs --json` with `PR_BASE_SHA` (or
`AFFECTED_BASE_SHA`) and `HEAD_SHA` to inspect a committed candidate's plan.
The normal CI invocation writes the same plan to job outputs and logs counts.
Local affected execution uses this plan as `CI_AFFECTED_TEST_PLAN`; runners verify
its head against the checkout and reject unknown commands or malformed paths.
Selected API commands retain their knowledge prerequisite. Browser jobs retain
their existing fresh builds/previews, timeouts, assertions and worker limits.

## Recurring planetary hour text

A change confined to existing schedule or ritual string values in the
planetary hour table qualifies for `hourDetailOnly`. Its only allowed companion
is `tests/helpers/calendar-hour-readings.mts` with the final edition checksum,
optional word count and edition note updated. The hour contract recalculates
the actual checksum and word count and must pass. The selector compares the
parsed table and all surrounding code with the base revision. A changed test
assertion, preview, contact, additional file or unexpected consumer keeps
ordinary coverage. Timing, ephemeris, unverified table changes and scheduled
runs retain full regression.

For a clean committed plan with this flag, prepare knowledge once, run the
selected API contract, server typecheck, native health and deployment checks.
Pass the same plan as `CI_AFFECTED_TEST_PLAN` to
`node scripts/ci-hour-detail-browser.mjs`. This is the local and hosted build
preflight for this case. It builds one fresh authenticated reader, runs both
complete hour specs in that preview, and enforces its bundle budget. Do not
also start the unrelated Studio and public Web builds. Record receipts for
the API command and both whole specs. The API checks include weekday rulers,
both DST transitions, missing solar events, real contact times and the exact
copy served. Annual event publications and two-year subscription exports stay
in their own suites. Main, PR and nightly gates remain independent.

## Browser results after integrating main

The browser workflow can carry forward whole passing browser files for a
Calendar presentation PR after a clean merge of main. The update must have the
previous PR head and the new main as its two parents. The complete PR patch
must have identical file modes and blob IDs on both bases. The checkout tree
must match the PR head. The workflow limits incoming changes to QA documentation,
the isolated Learn block renderer and its spec, or classified Calendar
presentation edits. For a presentation or lesson change it computes the
incoming selection and reruns every overlapping file. Unknown inputs run fresh.

The selector checks the previous Visual smoke run through the read-only Actions
API. It requires a single successful first attempt within 24 hours, the same
repository, PR, previous head, previous base, full browser selection and matrix,
plus every successful shard, preflight and aggregate gate. A missing marker,
rerun or lookup failure means fresh execution. The gate rechecks the evidence
before accepting any reuse. A run that reused results cannot supply another
marker. The scope log records the run ID and reused files. All selected jobs
still succeed on this revision, including fresh builds, budgets and non-browser
checks. Main, scheduled runs, local plans, API, privacy and production checks
never consume this browser evidence.

## Visual acceptance before hosted CI

For a layout or styling change, first reproduce the reported problem in a fresh
local build and add an affected browser regression that fails for that problem.
Check rendered geometry inside the changed components as well as their outer
containers: card surfaces, child widths and ordering, spacing, overflow and
overlap. A matching wrapper width or computed font does not establish that its
contents are laid out correctly.

Inspect the actual screenshots against the owner's approved reference and the
shared design-system contract before starting hosted CI. Review the affected
desktop and mobile layouts in both themes, including populated and applicable
empty/loading/error states, long text and content below the fold. Generating or
uploading screenshots is not evidence that someone inspected them. An existing
broken screenshot must not become an accepted baseline merely to pass a test.

Record the candidate revision, reference, inspected cases, discrepancies and
remaining gaps separately from automated check results. Keep private screenshots
and operational details local. Reuse unchanged passing evidence within its
recorded scope, then freeze the candidate and run the existing affected gates;
this visual review does not add a CI job or expand the complete-suite selection.

Before calling a UI change live and accepted, verify its main deployment and
repeat the affected rendered checks there with synthetic or intercepted data.
Inspect the deployed screenshots too. Required CI success and visual acceptance
are separate evidence; neither can be reported as the other. See the
[Friends regression record](friend-profile-layout-repair-2026-11-18.md) for the
failure this review step addresses.

## Execution and merge proof

API matrix jobs run only the planned nonempty shards and selected native database
contracts. The required API gate verifies that selection succeeded and every
planned shard passed. A skipped matrix is accepted only for a validated empty
API plan. It cannot conceal a missing, failed, cancelled or skipped selected shard.

Browser jobs run only when the plan assigns them affected specs. The runner
discovers actual Playwright identities, verifies the complete selected test list
before sharding, and preserves each command's config, project, grep and shard
arguments. Balanced suites keep their original grouping and prove the complete
selected union without duplicates. Empty shard/suite selections are reported
explicitly; they do not start a preview. Selected tests still propagate failure.
The aggregate rejects a selected job that is missing, failed, cancelled or skipped.

The unchanged browser-coverage audit retains every registered suite's workflow
destination. `test-ci-workflow-syntax.rb` checks selection and gate wiring as well
as valid YAML. `test-ci-affected-tests.mjs` exercises real child API execution,
actual Playwright selection/sharding and failure propagation with neutral fixtures
and no application browser, protected input or live service. Earlier test-list
path failures were retained locally; exact-list verification caught the empty
selection before it could become release evidence.

An affected gate proves the recorded selection on its tested revision. Record
that scope in the PR and preserve earlier failures. The complete
`npm run test:content-studio-api` remains available for an explicitly requested
manual audit. A passing focused run is not described as a complete-suite pass.
