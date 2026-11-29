export const findFarmerProfile = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT district_id, upazila_id, verified_at
       FROM farmer_profiles
      WHERE user_id = $1`,
    [userId],
  );
  return rows[0] ?? null;
};

export const findBuyerProfile = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT business_name, business_type, contact_person, business_mobile, address_id,
            approved_at
       FROM buyer_profiles
      WHERE user_id = $1`,
    [userId],
  );
  return rows[0] ?? null;
};

export const findLatestApplication = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT id, kind, status, decision_reason, submitted_at, decided_at
       FROM role_applications
      WHERE user_id = $1
      ORDER BY submitted_at DESC, id DESC
      LIMIT 1`,
    [userId],
  );
  return rows[0] ?? null;
};
