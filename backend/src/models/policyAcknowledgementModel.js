// FR-22a, FR-28g, FR-31f: proof that a user saw these policy versions for this order. Append-only;
// seeing the same version again for the same order adds nothing.
export const insertPolicyAcknowledgements = async (client, userId, orderId, versions) => {
  const kinds = Object.keys(versions);
  await client.query(
    `INSERT INTO policy_acknowledgements (user_id, order_id, policy_kind, policy_version)
     SELECT $1, $2, k.kind, k.version
       FROM unnest($3::text[], $4::int[]) AS k(kind, version)
     ON CONFLICT (user_id, order_id, policy_kind, policy_version) DO NOTHING`,
    [userId, orderId, kinds, kinds.map((kind) => versions[kind])],
  );
};
