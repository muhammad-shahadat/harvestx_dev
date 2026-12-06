import { query } from './auth.js';
import { as } from './data.js';

// A calendar day in Dhaka, `offset` days from today, as the API takes it.
export const dhakaDay = async (offset) => {
  const [row] = await query('SELECT (dhaka_today() + $1::int)::text AS day', [offset]);
  return row.day;
};

export const demandBody = async (ids, upazila, overrides = {}) => ({
  crop_id: ids.crop_id,
  quantity: '500',
  unit_id: ids.unit_id,
  district_id: upazila.district_id,
  upazila_id: upazila.id,
  required_by: await dhakaDay(30),
  notes: 'test_demand',
  ...overrides,
});

export const offerBody = async (ids, overrides = {}) => ({
  quantity: '200',
  unit_id: ids.unit_id,
  price_per_unit: '42.50',
  available_on: await dhakaDay(5),
  note: 'test_offer',
  ...overrides,
});

const created = async (request, what) => {
  const res = await request;
  if (res.status !== 201) {
    throw new Error(`${what} was not created: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.payload;
};

export const postDemand = (buyer, body) =>
  created(as(buyer, 'post', '/demand-requests').send(body), 'Demand request');

export const sendOffer = (farmer, demandId, body) =>
  created(as(farmer, 'post', `/demand-requests/${demandId}/offers`).send(body), 'Offer');

// The API refuses a past date, so tests of expiry write the row directly.
export const insertDemand = async (buyer, ids, upazila, requiredBy, status = 'open') => {
  const [row] = await query(
    `INSERT INTO demand_requests (buyer_id, crop_id, quantity, unit_id, district_id, required_by,
                                  status, notes)
     VALUES ($1, $2, '500', $3, $4, $5, $6, 'test_demand') RETURNING id`,
    [buyer.id, ids.crop_id, ids.unit_id, upazila.district_id, requiredBy, status],
  );
  return row.id;
};

export const offerRow = async (offerId) => {
  const [row] = await query(
    `SELECT status, locked_at, listing_id, quantity, price_per_unit, note
       FROM demand_offers WHERE id = $1`,
    [offerId],
  );
  return row;
};

export const noticesOf = (userId, type, entityId) =>
  query(
    `SELECT params FROM notifications WHERE user_id = $1 AND type = $2 AND entity_id = $3`,
    [userId, type, entityId],
  );

// Removes what a test made on the demand board, except the offers, requests and chats an order
// refers to: orders cannot be deleted, so those stay.
export const removeUnorderedDemand = async (userIds) => {
  await query('DELETE FROM masking_events WHERE user_id = ANY($1::uuid[])', [userIds]);
  await query('DELETE FROM notifications WHERE user_id = ANY($1::uuid[])', [userIds]);
  await query(
    `DELETE FROM conversations c
      WHERE c.buyer_id = ANY($1::uuid[]) AND c.offer_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.conversation_id = c.id)`,
    [userIds],
  );
  await query(
    `DELETE FROM demand_offers f
      WHERE f.demand_id IN (SELECT id FROM demand_requests WHERE buyer_id = ANY($1::uuid[]))
        AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.offer_id = f.id)
        AND NOT EXISTS (SELECT 1 FROM conversations c WHERE c.offer_id = f.id)`,
    [userIds],
  );
  await query(
    `DELETE FROM demand_requests d
      WHERE d.buyer_id = ANY($1::uuid[])
        AND NOT EXISTS (SELECT 1 FROM demand_offers f WHERE f.demand_id = d.id)`,
    [userIds],
  );
};
