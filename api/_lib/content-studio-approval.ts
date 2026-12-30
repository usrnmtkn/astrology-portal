import { isPersonalTransitHeadlineKey } from "../../src/shared/personalTransitHeadlines.js";
import { createHash } from "node:crypto";
import { isDynamicNatalPlacementExactKey } from "../../apps/web/src/content/fallbackArchitectureV3/dashboardExtensions.js";
import { isNatalRetrogradeModifierKey } from '../../apps/web/src/content/natalRetrogradeModifier.js';

import collectiveSky from '../../packages/astro-knowledge/review/collective-sky-aspects-2026-12-29/manifest.json' with { type: 'json' };

const skyPassages = new Map(collectiveSky.contacts.flatMap(contact =>
  contact.targets.map(({ id }) => [id, contact.bodySha256] as const)
));

// Publication alone is not evidence of authorship. Match the exact owner source,
// including its transit identity and both reader mirrors, before signing the row.
function markCollectiveSkyAuthorship(record: Record<string, unknown>, contentKey: string) {
  if (record.render_policy !== 'content-studio-exact-sky-aspect-v1'
    || record.contentKey !== contentKey || record.review_status !== 'approved'
    || record.owner_approved !== true || record.Summary !== ''
    || typeof record.Body !== 'string' || record.Body !== record.body_you || record.Body !== record.body_they
    || collectiveSky.authorship !== 'owner_authored') return;
  const { BodyA: a, AspectType: angle, BodyB: b } = record;
  if (contentKey !== `sky.aspect.${a}.${angle}.${b}`) return;
  const id = a === 'north-node' || a === 'south-node' ? `${b}-${angle}-${a}` : `${a}-${angle}-${b}`;
  const provenance = record.studio_provenance as { transitId?: string } | undefined;
  if (provenance?.transitId !== id || skyPassages.get(id) !== createHash('sha256').update(record.Body).digest('hex')) return;
  record.owner_authored = true;
  record.body_you_authorship = 'owner_authored';
  record.body_they_authorship = 'owner_authored';
}

/** Called only after an authenticated owner publishes the exact package revision. */
export function approveStudioPackageWording(record: Record<string, unknown>, contentKey: string, approvedAt: string) {
  markCollectiveSkyAuthorship(record, contentKey);
  const boundary = record.content_boundary && typeof record.content_boundary === 'object' ? record.content_boundary : {};
  record.content_boundary = { ...boundary, ownerPublishedWording: true, ownerPublication: {
    action: 'content-studio-publish', approvedAt,
    recordPath: `/api/admin/generated-content?contentKey=${encodeURIComponent(contentKey)}`,
    payloadSha256: createHash('sha256').update(JSON.stringify(record)).digest('hex')
  } };
}

// Called only for the authenticated owner's explicit publication action.
// Plain saves and proposed revisions must never acquire an approval receipt.
export function approveNatalAspectStudioCopy(record: Record<string, unknown>, contentKey: string) {
  if (isDynamicNatalPlacementExactKey(contentKey) || isNatalRetrogradeModifierKey(contentKey)) {
    if (typeof record.body_they === "string" && record.body_they.trim()) {
      const payloadSha256 = createHash("sha256").update(record.body_they).digest("hex");
      record.body_they_review_status = "approved";
      record.body_they_approval = {
        approvalLevel: "exact_owner_approved",
        recordPath: `/api/admin/generated-content?contentKey=${encodeURIComponent(contentKey)}`,
        payloadSha256,
        approvedAt: new Date().toISOString(),
        action: "content-studio-publish"
      };
    }
    return;
  }
  if (
    !contentKey.startsWith("fallback-hook/natal-aspect-lived/")
    && !contentKey.startsWith("fallback-hook/synastry-pair/")
    && !contentKey.startsWith("authored/transit-aspect/")
    && !contentKey.startsWith("authored/transit-return/")
  ) return;
  const payload = { contentKey, headline: record.headline ?? null,
    ...(isPersonalTransitHeadlineKey(contentKey) && typeof record.headline_they === "string" ? { headline_they: record.headline_they } : {}),
    summary: record.summary ?? null, body: record.body ?? null, body_you: record.body_you ?? null, body_they: record.body_they ?? null, ...(contentKey.startsWith('fallback-hook/natal-aspect-lived/') ? { astroHint: record.astroHint ?? null } : {}), ...(record.alternate_copy_sha256 ? { alternate_copy_sha256: record.alternate_copy_sha256 } : {}) };
  record.approval = {
    approvalLevel: "exact_owner_approved",
    recordPath: `/api/admin/generated-content?contentKey=${encodeURIComponent(contentKey)}`,
    payloadSha256: createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
    approvedAt: new Date().toISOString(),
    action: "content-studio-publish"
  };
  const audienceFields = contentKey.startsWith("authored/transit-aspect/") ? ["body_you", "body_they"]
    : contentKey.startsWith("fallback-hook/natal-aspect-lived/") ? ["body_they"] : [];
  for (const field of audienceFields) {
    if (typeof record[field] !== "string") continue;
    record[`${field}_sha256`] = createHash("sha256").update(record[field] as string).digest("hex");
    record[`${field}_word_count`] = (record[field] as string).trim().split(/\s+/u).filter(Boolean).length;
    record[`${field}_review_status`] = "approved";
    record[`${field}_approval`] = { ...(record.approval as Record<string, unknown>), payloadSha256: record[`${field}_sha256`] };
  }
}
