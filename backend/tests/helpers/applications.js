import { query } from './auth.js';
import { as } from './data.js';
import { createAccount } from './staff.js';
import { png } from './uploads.js';

export const CARD_NUMBER = '1234567890';

// Rows are deleted newest first: profiles, then applications (their details and document links
// cascade), then what those pointed at. Create the upazila before the applicant.
export const createApplicant = async (cleanup, options) => {
  const user = await createAccount({ cleanup, ...options });
  for (const [table, column] of [
    ['attachments', 'uploaded_by'],
    ['addresses', 'user_id'],
    ['notifications', 'user_id'],
    ['role_applications', 'user_id'],
    ['farmer_profiles', 'user_id'],
    ['buyer_profiles', 'user_id'],
  ]) {
    cleanup.track(table, column, user.id);
  }
  return user;
};

export const farmerFields = (upazila, overrides = {}) => ({
  full_name: 'test_farmer name',
  district_id: upazila.district_id,
  upazila_id: upazila.id,
  farm_address: 'test_farm road',
  farmer_card_number: CARD_NUMBER,
  ...overrides,
});

export const buyerFields = (upazila, overrides = {}) => ({
  business_name: 'test_business',
  business_type: 'retailer',
  contact_person: 'test_contact',
  mobile: '01700000000',
  address_line: 'test_market road',
  district_id: upazila.district_id,
  upazila_id: upazila.id,
  ...overrides,
});

// `files` maps a field name to a buffer or a list of buffers.
export const submit = (user, kind, fields, files = {}) => {
  const request = as(user, 'post', `/applications/${kind}`).field(fields);
  for (const [name, value] of Object.entries(files)) {
    for (const buffer of [value].flat()) {
      request.attach(name, buffer, `${name}.png`);
    }
  }
  return request;
};

export const submitFarmer = (user, upazila, files = { farmer_card_front: png() }) =>
  submit(user, 'farmer', farmerFields(upazila), files);

export const applicationRows = (userId) =>
  query(
    `SELECT id, kind, status, supersedes_id, decided_by, decision_reason
       FROM role_applications
      WHERE user_id = $1
      ORDER BY submitted_at, id`,
    [userId],
  );

export const attachmentRows = (userId) =>
  query(
    `SELECT id, bucket, storage_key, mime_type, byte_size::int AS byte_size
       FROM attachments
      WHERE uploaded_by = $1`,
    [userId],
  );
