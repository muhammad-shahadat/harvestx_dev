import { insertPolicyVersion, lockPolicyKind } from '../models/policyModel.js';
import { auditChange } from './auditService.js';

// FR-38a, FR-36h. The new version is current from now on; orders keep the version they were
// shown. Runs inside the caller's transaction.
export const publishPolicy = async (client, { kind, body_bn: bodyBn, body_en: bodyEn }, actor) => {
  await lockPolicyKind(client, kind);
  const policy = await insertPolicyVersion(client, {
    kind,
    bodyBn,
    bodyEn,
    createdBy: actor.actorId,
  });
  // The texts are in the row; the audit entry records which version was published.
  await auditChange(client, actor, {
    action: 'policy.publish',
    entityType: 'policy_document',
    entityId: policy.id,
    newValues: { kind: policy.kind, version: policy.version },
  });
  return policy;
};
