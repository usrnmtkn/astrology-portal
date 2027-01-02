# Independent validation and production deployment

Each change has one implementation and release owner. Start local work, push
the branch and open the pull request without reserving a slot. Other releases,
drafts, running tests and production deployments do not delay PR validation.
Do not set, clear or wait on repository variables to start tests. Use the
existing authorization for the requested release. Preserve editorial approval,
private evidence, explicit holds and review requirements.

GitHub runs affected checks for each PR. A new revision can supersede
unfinished checks for that same PR. Push checks on main use the commit SHA
and cannot cancel verification of a different merge. Nightly regression,
privacy and the astrology checks remain required in their existing scopes.

For a verified `hourDetailOnly` plan, follow the [hour text preflight](affected-ci.md#recurring-planetary-hour-text).
The only affected build is the fresh authenticated reader. The API job owns
server typechecking and native health. No other plan qualifies for this exception.

Otherwise a browser run first validates the pinned browser environment, native
server imports, and Web, authenticated reader startup and Studio build budgets.
Selected browser jobs start only after that preflight succeeds; their existing
checks remain intact.

## Production handoff

1. Finish the preflight below and push the frozen branch. Keep the PR in
   draft until ready. Do not combine unrelated work to obtain permission
   to run CI. Resolve the results of the selected tests on this head.
2. The last step of the required browser gate for PRs targeting main verifies
   the current base on GitHub, the latest Vercel Production deployment for
   that SHA, its reader recovery and report smoke runs, and public health.
   It checks main and the deployment again before passing. Only this step
   waits for the preceding rollout, for up to 15 minutes. No PR receives
   deployment credentials. A pending or failed check cannot authorize merge.
3. Confirm the expected head and latest main, successful exact-head checks, and
   approval scope. Run `node scripts/ci-release-queue.mjs submit <pr>
   <approved-head> <tested-main>` locally from a clean checked-out approved head,
   with gh signed in, after independent PR checks and Ready for review. This script
   holds one shared GitHub Actions queue position through production checks and
   performs the SHA-pinned squash merge with the local user's GitHub credentials.
   Explicit release authority is required. If main changes, integrate it, regenerate
   affected artifacts, recompute selection, and validate the updated head. Merge
   main into the PR branch to preserve [eligible browser
   results](affected-ci.md#browser-results-after-integrating-main). A rebase or
   conflict resolution runs fresh. Never bypass this rule. On failure, inspect the
   actual PR and production status before retrying. Do not use direct merges.
   The post-merge verification has a 30-minute limit and the overall job has a
   60-minute limit. Verification ends when production checks succeed or fail.
4. Let Vercel deploy the merge from main. Verify the production alias SHA,
   health, both deployment checks and the affected customer journeys.
   Follow this revision's main checks through completion. Preserve failures
   and investigate regressions even if another PR is already testing.
   Record the merge, deployment and acceptance results. No slot cleanup
   or cross-chat handoff is needed.

If the previous deployment is incomplete, let it finish. On a timeout or
failure, inspect that deployment and the two live verification runs. Recover
the failed deployment or retry the affected live job on the same revision
as appropriate, then retry the failed final gate if its inputs still match.
An earlier deployment, a preview or a dispatch cannot prove acceptance.
If a live incident requires rollback, follow owner-authorized recovery and
restore a verified current main before normal releases resume.

## Release size and turnaround

- Build the candidate on current main, resolve integration and fixture issues,
  run the affected preflight, then freeze once. Run the required exact-head
  gates and one main deployment for that candidate. Preserve explicit holds,
  unpublished drafts, protected prose and the normal production acceptance.
- For a simple ready fix, plan one affected validation cycle and one rollout.
  If the plan is expected to exceed 30 minutes, identify the mandatory gate,
  runner queue or dependency that requires it and give a source-based estimate.
  Remove unnecessary work before submission. This is a diagnosis threshold,
  never permission to skip a gate or invent a guaranteed completion time.
- Use affected checks and reuse passing evidence for unchanged relevant inputs
  where revision policy permits. Record the affected-plan or named gate that
  requires a complete suite. A status request, elapsed wait, or test-only commit
  does not itself require restarting successful work.
- Record the wait's deadline before yielding. If a job waits for a runner for
  ten minutes, or exceeds its configured execution deadline by five minutes,
  wake once for an authoritative status/log check and scoped recovery. Report
  the concrete blocker and next milestone once; continue without waiting for
  the human to request status. Keep one observer and remain quiet otherwise.
- Inspect a failed phase within five minutes. If a repair is not verified within
  twenty minutes, report its concrete blocker and revised estimate once, and
  separate it from other ready fixes. Batch known corrections before another
  CI-triggering push instead of submitting a sequence of partial repairs.
- Scan a clean frozen checkout with `npm run privacy:check` and scan its built
  public assets. Retain staged and history guards. Reserve Git-object `--ref`
  scans for historical-tree audits; spawning Git for every unchanged source file
  adds substantial delay without changing the bytes in a verified clean checkout.

## Mandatory preflight before CI submission

Owner direction, 2026-11-19, in
`thread:01a1efe7-84fd-7623-8559-23a770f86ad8`: catch integration, test-maintenance,
build and runner failures together before submitting another candidate to CI.
This applies to new and replacement candidates, including test-only changes.

Run `node scripts/ci-affected-tests.mjs --worktree` before expensive QA.
Record the counts and reasons, especially any shared or unclassified input.
Review ready changes with the release owner before freezing. Keep one owner
and obtain permission before contacting another chat. Record time spent in
local QA, the runner queue, CI and production verification separately.
After committing, with a clean checkout and current base, save the plan outside
the checkout using `PR_BASE_SHA="$(git rev-parse origin/main)" node scripts/ci-affected-tests.mjs --json`.
Recompute it if the candidate or base changes. The worktree estimate includes
untracked files and cannot issue evidence or write workflow outputs.

After the final base update, use the [affected test plan](affected-ci.md) to
identify the changed behavior, its consumers and the required runtime/build
profiles. Run cheap prerequisite and contract checks before builds and browser
journeys. Collect independent failures in one preflight and repair them as a
batch; a broken prerequisite must be repaired before dependent checks can run.
Keep the scope affected; this rule does not require a routine complete-suite run.

- **Server integration:** exercise affected handlers and their transitive imports
  in the deployed runtime mode. Server paths must load without browser-only
  authentication or browser globals. For native Node functions, verify the built
  module imports and startup as native modules; a bundled or TypeScript test can
  hide an invalid production import.
- **Test setup and maintenance:** run complete affected specs and helper consumers
  in every selected profile, including default/native variants. Check fixture IDs
  and schemas against their consumers, including True Node motion cases. Route
  reload tests to the intended API handlers, validate response type and payload,
  and wait for explicit article readiness before asserting rendered content.
  Inspect screenshots against the current approved UI and contact inventory;
  update an obsolete expectation only after verifying the intended behavior.
- **Generated evidence:** for knowledge or serving-source changes, run
  `npm run qa:release-evidence` before builds. It covers the hosted corpus guard,
  knowledge and phrase indexes, request/evidence contracts and the production
  Sky comparison. Regenerate the affected dependency chain, review its diff and
  verify it together before freezing; a current knowledge index alone does not
  prove its downstream comparison is current. Keep deterministic evidence
  construction separate from paid generation and editorial approval.
- **Shared Weekly inputs:** changes to the shared writer context, saved direction
  or model controls must run their affected API consumers, including
  `test-weekly-cross-week-editorial.mts`, `test-weekly-batch-editorial.mts` and
  `test-horoscope-durable-batch.mts`. Use the existing affected selector/catalog;
  checking only edited test files misses consumers of the changed request shape.
  Preserve exact historical text, frozen comparison snapshots, sign isolation,
  factual/publication guards and bounded mocked-provider call counts. The selector
  regression protects these consumers for the relevant shared Weekly inputs.
- **Consumer coverage inventory:** use the same affected plan for local evidence
  and hosted selection. `node scripts/ci-affected-tests.mjs --preflight-report
  receipts.json` accounts for every selected API command and browser spec. Record
  actual local, sanctioned-private or valid unchanged-input hosted provenance;
  a browser receipt covers the complete spec and its required profiles, not a
  grep subset. Preserve FAIL, NOT_RUN and PROTECTED_UNAVAILABLE distinctly.
  Missing consumers make the inventory INCOMPLETE; a scoped batch or build PASS
  cannot be reported as complete release preflight. Rendered harness imports
  and screenshot references retain their comparing specs in the existing selector.
- **Build budgets:** build every affected hosted profile, including ordinary Web,
  authentication startup and standalone Studio where applicable, with the pinned
  CI toolchain and locked dependencies. Run `npm run qa:release-builds` for the
  canonical hosted measurement profiles. Its regression checks parity with the
  shared CI preflight and prevents inherited browser-fixture keys or flags from
  substituting a smaller build. A browser flow's build is functional evidence;
  measure budgets through the canonical command. Even a two-byte
  excess in the applicable profile is a failure; a budget change needs its
  existing measured-cost approval rather than an automatic cap increase.
  Git tree equality alone does not establish identical budget inputs: the
  knowledge build's `generatedAt` changes dependency chunk hashes and imported
  filenames. A same-source, same-profile control reproduced a seven-byte gzip
  change with identical code after filename normalization. Preserve meaningful
  headroom in every profile and require the actual merge build to pass; do not
  treat an earlier near-limit measurement as proof for regenerated artifacts.
- **Runner and preview readiness:** validate the selected Playwright image and
  browser setup. For local checks, verify the actual launcher's Node architecture
  matches its native dependencies, including subprocesses launched by Python.
  Then start a fresh preview from this checkout's build. Verify the
  intended app and API are ready within the existing deadline before running
  dependent assertions. A listening port or an HTML response from an API URL is
  insufficient. Diagnose startup failures from their phase and logs before
  changing a timeout or submitting another head.
- **User journey:** complete the affected navigation, action and reload flow,
  including relevant loading/error/recovery states and complete article text.
  Apply the existing visual and content acceptance rules; preserve approved copy
  and assertions that protect it.

Before freezing, record the public candidate revision/tree, base, selected
checks/profiles, results and any justified non-applicable items. Keep private
inputs and raw QA evidence with the authorized worker. Preflight is complete only
when every selected check passes and no prerequisite or readiness gap remains.
Resolve all known preflight failures before the next CI-triggering push. After a
correction, rerun affected checks and their dependents, retaining valid evidence
for unchanged inputs. Freeze the corrected candidate once; every required hosted
gate must still pass on that exact head. Local preflight and the hosted build
preflight do not replace those gates or deployed production acceptance.

Reserve failed-job reruns for an
isolated failure after the planner and prerequisites completed, with unchanged
relevant inputs and repository policy permitting reuse. Preserve the first result.
Manual dispatch in these PR-validation workflows is limited to main. Candidate
validation uses pull-request runs; dispatch-only checks do not replace the
pull-request checks required by branch protection. Other manual publication and
calibration workflows retain their existing scopes and authorization rules.
The legacy Personal Transit source archive is now an explicit manual dispatch
on its original feature branch, rather than an automatic job on every push.

Run `node scripts/test-ci-release-admission.mjs` and
`ruby scripts/test-ci-workflow-syntax.rb` after changing validation or workflow
conditions. Neither scheduling nor cancellation waives an exact-head gate.
