require 'yaml'
require 'date'

# Parse real YAML before inspecting expressions. This catches truncation at an
# unquoted hash, which a grep over the raw file cannot detect reliably.
def validate(value, location)
  case value
  when Hash
    value.each do |key, child|
      if key == 'if'
        raise "#{location}: non-string condition" unless child.is_a?(String)
        raise "#{location}: merge text cannot stand in for verified CI" if child.include?('head_commit.message') && child.include?('Merge PR')
        raise "#{location}: incomplete expression" unless child.scan('${{').size == child.scan('}}').size
        # GitHub expressions use single-quoted literals; doubled quotes escape.
        raise "#{location}: unterminated condition string" unless child.gsub("''", '').count("'").even?
      end
      validate(child, "#{location}.#{key}")
    end
  when Array
    value.each_with_index { |child, index| validate(child, "#{location}[#{index}]") }
  end
end

files = Dir['.github/workflows/*.{yml,yaml}'].sort
raise 'No workflows found' if files.empty?
files.each do |file|
  workflow = YAML.safe_load(File.read(file), permitted_classes: [Date, Time], aliases: true)
  raise "#{file}: expected workflow mapping" unless workflow.is_a?(Hash)
  validate(workflow, file)
  if file.end_with?('/content-studio-api.yml')
    jobs = workflow.fetch('jobs')
    matrix = jobs.fetch('content-studio-api-contracts')
    gate = jobs.fetch('content-studio-api')
    triggers = workflow['on'] || workflow[true]
    raise 'API coverage must stay unfiltered on every pull request' unless triggers.key?('pull_request') && triggers['pull_request'].nil?
    raise 'API selection must be required' unless jobs.fetch('scope').fetch('steps').any? { |step| step['run'] == 'node scripts/ci-affected-tests.mjs' }
    raise 'API shards must be controlled by selection' unless matrix.fetch('needs') == 'scope' && matrix.fetch('if') == "needs.scope.outputs.api_needed == 'true'"
    raise 'Selected API shards cannot ignore errors' if matrix.key?('continue-on-error')
    raise 'API matrix must execute the complete selected shard set' unless matrix.fetch('strategy').fetch('matrix').fetch('shard') == '${{ fromJSON(needs.scope.outputs.api_shards) }}'
    raise 'A failing API shard must not cancel peer evidence' unless matrix.fetch('strategy')['fail-fast'] == false
    raise 'API matrix must keep its existing bounded timeout' unless matrix.fetch('timeout-minutes') == 35
    raise 'Required API gate must depend on every contract shard' unless gate.fetch('needs') == ['scope', 'content-studio-api-contracts']
    raise 'Required API gate must inspect failed peers' unless gate.fetch('if') == '${{ !cancelled() }}'
    raise 'Required API gate must validate selection and matrix result' unless gate.fetch('steps').any? { |step| step['run'] == 'node scripts/check-affected-api-gate.mjs' && step.fetch('env', {})['API_SCOPE_RESULT'] == '${{ needs.scope.result }}' && step.fetch('env', {})['API_MATRIX_RESULT'] == '${{ needs.content-studio-api-contracts.result }}' }
    steps = matrix.fetch('steps')
    prep = steps.index { |step| step['run'] == 'npm run pretest:content-studio-api' && !step.key?('if') }
    runner = steps.index { |step| step['run'] == 'node scripts/run-content-studio-api-shard.mjs --shard ${{ matrix.shard }}' && !step.key?('if') }
    raise 'Every API shard must prepare knowledge before running' unless prep && runner && prep < runner
    raise 'Hour detail releases require native startup' unless steps.any? { |step| step['run'] == 'npm run test:production-health' && step['if'] == 'fromJSON(needs.scope.outputs.test_plan).hourDetailOnly == true' }
    raise 'Every API shard must test the exact PR head' unless matrix.fetch('steps').any? { |step| step['uses'] == 'actions/checkout@v6' && step.fetch('with', {})['ref'] == '${{ github.event.pull_request.head.sha || github.sha }}' }
    { 'node scripts/test-content-studio-publication-concurrency.mjs' => 'postgres', 'node scripts/test-weekly-checkpoint-postgres.mjs' => 'weeklyPostgres', 'npm run test:studio-variables' => 'variables' }.each do |command, flag|
      raise 'Selected database and variable contracts must remain required' unless matrix.fetch('steps').any? { |step| step['run'] == command && step['if'] == "matrix.shard == 1 && fromJSON(needs.scope.outputs.test_plan).#{flag}" && !step.key?('continue-on-error') }
    end
  end
  if file.end_with?('/visual-smoke.yml')
    jobs = workflow.fetch('jobs')
    gate = jobs.fetch('browser-release-gate')
    raise 'Browser gate must depend on every job, including matrices' unless gate.fetch('needs').sort == (jobs.keys - ['browser-release-gate']).sort
    raise 'Browser gate must inspect failures without blocking workflow cancellation' unless gate.fetch('if') == '${{ !cancelled() }}'
    admin = jobs.fetch('studio-admin-flows')
    reader = jobs.fetch('reader-surface-suites')
    overlays = jobs.fetch('reader-overlays')
    {admin => ['studio_admin_shards', 'studio-admin-flows'], reader => ['reader_surface_shards', 'reader-surfaces']}.each do |job, (key, config)|
      raise "Missing planner output #{key}" unless jobs.fetch('scope').fetch('outputs').fetch(key) == '${{ steps.scope.outputs.' + key + ' }}'
      command = "node scripts/balanced-browser-tests.mjs --config playwright.#{config}.config.ts " + '${{ matrix.shard }}/${{ strategy.job-total }}'
      raise "Every selected shard must run #{config}" unless job.fetch('steps').any? { |step| step['run'] == command && !step.key?('if') }
    end
    raise 'Studio admin deadline must remain bounded' unless admin.fetch('timeout-minutes') == 25
    scope = jobs.fetch('scope')
    preflight = jobs.fetch('build-preflight')
    raise 'Missing browser profiles' unless scope.dig('outputs','browser_profiles') == '${{ steps.profiles.outputs.browser_profiles }}' &&
      scope.fetch('steps').any? { |s| s['id'] == 'profiles' && s['run'] == 'node scripts/ci-browser-matrix.mjs --profiles' && !s.key?('if') }
    raise 'Missing browser matrix' unless preflight.dig('outputs','browser_matrix') == '${{ steps.work.outputs.browser_matrix }}' &&
      preflight.fetch('steps').any? { |s| s['id'] == 'work' && s['run'] == 'node scripts/ci-browser-matrix.mjs' && !s.key?('if') &&
        s.dig('env','CI_AFFECTED_TEST_PLAN') == '${{ needs.scope.outputs.test_plan }}' && s.dig('env','CI_BROWSER_PROFILES') == '${{ needs.scope.outputs.browser_profiles }}' }
    dimensions = {'sky-summary'=>'phase', 'studio-preview-suites'=>'include'}
    %w[client-facing-flows studio-admin-flows sky-placement-reader horoscope-reader reader-surface-suites reader-overlays design-handoff].each { |job| dimensions[job]='shard' }
    dimensions.each do |name, key|
      job = jobs.fetch(name)
      expected = "${{ fromJSON(needs.build-preflight.outputs.browser_matrix)['#{name}'] }}"
      raise "#{name}: unexpected matrix" unless job.dig('strategy','matrix') == {key=>expected}
      if key == 'shard'
        raise "#{name}: shard denominator must match the planned job count" unless job.dig('env','CI_SCHEDULED_SHARD') == 'true' &&
          job.fetch('steps').any? { |s| s.fetch('run','').include?('${{ matrix.shard }}/${{ strategy.job-total }}') && !s.key?('if') && !s.key?('continue-on-error') }
      end
    end
    raise 'Studio UI shard denominator must count only Studio UI jobs' unless jobs.fetch('studio-preview-suites').fetch('steps').any? { |s|
      s['if'] == "matrix.suite == 'studio-ui'" && s.dig('env','CI_SCHEDULED_SHARD') == 'true' && s.fetch('run','').include?('${{ matrix.shard }}/${{ matrix.total }}') }
    raise 'Reader job must allow the complete suite and cleanup within a bounded deadline' unless reader.fetch('timeout-minutes') == 40
    raise 'Overlay job budget must remain bounded' unless overlays.fetch('timeout-minutes') == 30
    overlay_command = 'tests/visual/overlay-viewport.spec.ts'
    raise 'Overlay checks must run independently of reader shards' if reader.fetch('steps').any? { |step| step.fetch('run', '').include?(overlay_command) }
    raise 'Overlay job must execute its full viewport suite' unless overlays.fetch('steps').any? { |step| step.fetch('run', '').include?(overlay_command) && step['run'].include?('--shard=${{ matrix.shard }}/${{ strategy.job-total }}') }
    guarded = preflight.fetch('steps').select { |step| step['if'] == 'fromJSON(needs.scope.outputs.test_plan).hourDetailOnly != true' }
    raise 'Keep all four standard build checks outside the detail-only path' unless guarded.size == 4 && guarded.all? { |step| step.fetch('run').start_with?('npm run build', 'npm run typecheck:server') }
    raise 'Hour detail releases must run the exact plan and budget' unless preflight.fetch('steps').any? { |step| step['if'] == 'fromJSON(needs.scope.outputs.test_plan).hourDetailOnly == true' && step['run'] == 'npm run build:knowledge && node scripts/ci-hour-detail-browser.mjs' && step.dig('env', 'CI_AFFECTED_TEST_PLAN') == '${{ needs.scope.outputs.test_plan }}' }
    raise 'Browser preflight must wait for source selection' unless preflight.fetch('needs') == 'scope'
    raise 'Browser preflight must keep both existing bundle guards' unless preflight.fetch('steps').any? { |step| step['run'] == 'npm run build && npm run qa:bundle' } && preflight.fetch('steps').any? { |step| step['run'] == 'npm run build:admin && node scripts/check-admin-bundle-budgets.mjs' }
    raise 'Browser preflight must verify native server startup' unless preflight.fetch('steps').any? { |step| step['run'] == 'npm run typecheck:server && npm run test:production-health' }
    raise 'Browser preflight must check the recorded authenticated reader budget profile' unless preflight.fetch('steps').any? { |step| step['run'] == 'npm run build:web && npm run qa:bundle' && step.fetch('env', {})['VITE_ENABLE_NATAL_ASPECT_PATTERNS'] == 'true' && step.fetch('env', {})['VITE_SUPABASE_PUBLISHABLE_KEY'] == '' }
    raise 'Browser preflight must use the qualified browser environment' unless preflight.fetch('steps').any? { |step| step['run'] == 'node scripts/ci-validate-playwright-image.mjs' } && preflight.fetch('container').fetch('image') == admin.fetch('container').fetch('image') && preflight.fetch('container').fetch('volumes').include?('/usr/share/fonts:/usr/share/fonts/runner:ro') && preflight.fetch('env')['PLAYWRIGHT_BROWSERS_PATH'] == '/ms-playwright'
    small = jobs.fetch('small-browser')
    raise 'Small browser plan output missing' unless preflight.dig('outputs','small_plan') == '${{ steps.work.outputs.small_plan }}'
    raise 'Small jobs require one prepared runner' unless small['needs'] == ['scope','build-preflight'] &&
      small['if'] == "needs.build-preflight.outputs.small_plan != ''" && !small.key?('strategy') &&
      small['container'] == preflight['container'] && small['steps'].count { |s| s['run'] == 'npm ci' } == 1 &&
      small.dig('env','CI_AFFECTED_TEST_PLAN') == '${{ needs.scope.outputs.test_plan }}' &&
      small.dig('outputs','receipt') == '${{ steps.browser.outputs.receipt }}' &&
      small['steps'].any? { |s| s['id'] == 'browser' && s['run'] == 'node scripts/ci-browser-matrix.mjs --run-small' &&
        !s.key?('if') && !s.key?('continue-on-error') && s.dig('env','CI_BROWSER_PROFILES') == '${{ needs.scope.outputs.browser_profiles }}' &&
        s.dig('env','CI_SMALL_BROWSER_PLAN') == '${{ needs.build-preflight.outputs.small_plan }}' }
    # Keep the non-Playwright contracts and their step environment in sync
    # even when several profiles run on a single machine.
    companion = lambda do |steps|
      steps.flat_map do |s|
        s.fetch('run','').split(/\n| && /).reject { |c| c.match?(/scripts\/(balanced-browser-tests|run-affected-playwright)\.mjs/) }
          .map { |c| [c.strip, s['env'], s['timeout-minutes']] }
      end
    end
    common = companion.call(small['steps'].reject { |s| s['if'] })
    (jobs.keys - ['scope','build-preflight','browser-release-gate','small-browser']).each do |name|
      job=jobs.fetch(name)
      raise "#{name}: browser fan-out bypasses the build preflight" unless job.fetch('needs') == ['scope','build-preflight']
      condition = "needs.scope.outputs.#{name.tr('-', '_')} == 'true'"
      reuse_key = {'studio-admin-flows'=>'studio_admin_shards','reader-surface-suites'=>'reader_surface_shards'}[name]
      condition += " && needs.scope.outputs.#{reuse_key} != '[]'" if reuse_key
      condition += " && needs.build-preflight.outputs.small_plan == ''"
      raise "#{name}: affected selector missing" unless job.fetch('if') == condition
      raise "#{name}: revision-bound plan missing" unless job.fetch('env', {})['CI_AFFECTED_TEST_PLAN'] == '${{ needs.scope.outputs.test_plan }}'
      raise "#{name}: browser command bypasses affected selection" if job.fetch('steps').any? { |step| step.fetch('run', '').include?('npx playwright test') }
      job.fetch('steps').each do |step|
        phase = step.fetch('if','')[/matrix.phase == '([\w-]+)'/,1]
        key = phase ? "commands.*.key, '#{phase}'" : "jobs, '#{name}'"
        matched = small['steps'].select { |s| s['if'] == "contains(fromJSON(needs.build-preflight.outputs.small_plan).#{key})" }
        checks = companion.call([step]).reject { |c| c.first == 'npm run build -w @tldr/astro-knowledge' }
        raise "#{name}: missing companion check on the shared runner" unless (checks - common - companion.call(matched)).empty?
      end
    end
    triggers = workflow['on'] || workflow[true] # YAML 1.1 parses on as true.
    raise 'Required browser gate must report on every pull request' unless triggers.key?('pull_request') && triggers['pull_request'].nil?
  end
end
puts "PASS #{files.length} workflow YAML documents and condition integrity"
