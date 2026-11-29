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

// A withdrawn farmer who is approved again already has a row.
export const upsertFarmerProfile = async (client, userId, { districtId, upazilaId, applicationId }) => {
  await client.query(
    `INSERT INTO farmer_profiles (user_id, district_id, upazila_id, application_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id) DO UPDATE
       SET district_id = excluded.district_id, upazila_id = excluded.upazila_id,
           application_id = excluded.application_id, verified_at = now()`,
    [userId, districtId, upazilaId, applicationId],
  );
};

export const upsertBuyerProfile = async (client, userId, profile) => {
  await client.query(
    `INSERT INTO buyer_profiles (user_id, business_name, business_type, contact_person,
                                 business_mobile, address_id, application_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id) DO UPDATE
       SET business_name = excluded.business_name, business_type = excluded.business_type,
           contact_person = excluded.contact_person, business_mobile = excluded.business_mobile,
           address_id = excluded.address_id, application_id = excluded.application_id,
           approved_at = now()`,
    [
      userId,
      profile.businessName,
      profile.businessType,
      profile.contactPerson,
      profile.businessMobile,
      profile.addressId,
      profile.applicationId,
    ],
  );
};
