import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

// Independent PRs use the normal pull_request event. Manual runs remain main-only.
export const releaseAdmissionCondition = "github.event_name == 'pull_request' || (github.ref_type == 'branch' && github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'))";

export function releaseAdmitted({eventName, ref, refType, prNumber}) {
  if(refType === 'branch' && ref === 'refs/heads/main') return ['push','schedule','workflow_dispatch'].includes(eventName);
  return eventName === 'pull_request' && Number.isSafeInteger(prNumber) && prNumber > 0;
}

export function requireReleaseAdmission(context) {
  if(!releaseAdmitted(context)) {
    throw new Error('Unsupported validation event. Use a pull request or the main branch.');
  }
}

if(import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  requireReleaseAdmission({
    eventName: process.env.GITHUB_EVENT_NAME,
    ref: process.env.GITHUB_REF,
    refType: process.env.GITHUB_REF_TYPE,
    prNumber: event.number,
  });
  console.log('PASS validation event');
}
