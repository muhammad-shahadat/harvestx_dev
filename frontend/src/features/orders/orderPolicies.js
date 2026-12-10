/** The three policy kinds an order is under, in the order they are shown. */
export const POLICY_KINDS = ['cancellation', 'adjustment', 'settlement'];

/** The versions to send when accepting, one integer per kind; null when the order has no text for a kind. */
export function policyVersionsBody(policies) {
  if (!policies || POLICY_KINDS.some((kind) => !policies[kind])) return null;
  return Object.fromEntries(POLICY_KINDS.map((kind) => [kind, policies[kind].version]));
}
