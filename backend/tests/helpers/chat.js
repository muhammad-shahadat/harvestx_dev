import { query } from './auth.js';
import { as, createBuyerProfile } from './data.js';
import { createAccount } from './staff.js';

// An approved buyer: account, address and buyer profile (FR-4d).
export const createBuyer = async (cleanup, upazila, { status } = {}) => {
  const user = await createAccount({ cleanup, role: 'buyer', status });
  const [address] = await query(
    `INSERT INTO addresses (user_id, district_id, upazila_id, address_line)
     VALUES ($1, $2, $3, 'test_road') RETURNING id`,
    [user.id, upazila.district_id, upazila.id],
  );
  cleanup.track('addresses', 'id', address.id);
  await createBuyerProfile(cleanup, user.id, address.id);
  return user;
};

// Written directly, so a chat test does not depend on the demand board endpoints.
export const createOffer = async (buyer, farmer, ids, upazila, { listingId = null } = {}) => {
  const [demand] = await query(
    `INSERT INTO demand_requests (buyer_id, crop_id, quantity, unit_id, district_id, required_by,
                                  notes)
     VALUES ($1, $2, '500', $3, $4, '2027-02-01', 'test_demand') RETURNING id`,
    [buyer.id, ids.crop_id, ids.unit_id, upazila.district_id],
  );
  const [offer] = await query(
    `INSERT INTO demand_offers (demand_id, farmer_id, quantity, unit_id, price_per_unit,
                                available_on, listing_id, note)
     VALUES ($1, $2, '200', $3, '42.50', '2027-01-20', $4, 'test_offer') RETURNING id, status`,
    [demand.id, farmer.id, ids.unit_id, listingId],
  );
  return { demandId: demand.id, offerId: offer.id };
};

export const startChat = async (buyer, target) => {
  const res = await as(buyer, 'post', '/conversations').send(target);
  if (res.status !== 201 && res.status !== 200) {
    throw new Error(`Chat was not started: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.payload;
};

export const sendText = (user, conversationId, body) =>
  as(user, 'post', `/conversations/${conversationId}/messages`).send({ body });

// Run before removeListings and cleanup.run(): these rows point at the users, listings and
// profiles those remove. Audit entries are append-only and stay; they hold no foreign key to
// these rows.
export const removeChats = async (userIds) => {
  const mine = 'SELECT id FROM conversations WHERE buyer_id = ANY($1::uuid[]) OR farmer_id = ANY($1::uuid[])';
  await query(
    `DELETE FROM reports
      WHERE reporter_id = ANY($1::uuid[])
         OR target_user_id = ANY($1::uuid[])
         OR target_listing_id IN (SELECT id FROM listings WHERE farmer_id = ANY($1::uuid[]))
         OR target_demand_id IN (SELECT id FROM demand_requests WHERE buyer_id = ANY($1::uuid[]))
         OR target_offer_id IN (SELECT id FROM demand_offers WHERE farmer_id = ANY($1::uuid[]))
         OR target_message_id IN (SELECT id FROM messages WHERE conversation_id IN (${mine}))`,
    [userIds],
  );
  await query('DELETE FROM masking_events WHERE user_id = ANY($1::uuid[])', [userIds]);
  await query('DELETE FROM notifications WHERE user_id = ANY($1::uuid[])', [userIds]);
  await query(`DELETE FROM support_requests WHERE conversation_id IN (${mine})`, [userIds]);
  await query(`DELETE FROM messages WHERE conversation_id IN (${mine})`, [userIds]);
  await query(
    'DELETE FROM conversations WHERE buyer_id = ANY($1::uuid[]) OR farmer_id = ANY($1::uuid[])',
    [userIds],
  );
  await query(
    'DELETE FROM user_blocks WHERE blocker_id = ANY($1::uuid[]) OR blocked_id = ANY($1::uuid[])',
    [userIds],
  );
  await query(
    `DELETE FROM demand_offers
      WHERE farmer_id = ANY($1::uuid[])
         OR demand_id IN (SELECT id FROM demand_requests WHERE buyer_id = ANY($1::uuid[]))`,
    [userIds],
  );
  await query('DELETE FROM demand_requests WHERE buyer_id = ANY($1::uuid[])', [userIds]);
};
