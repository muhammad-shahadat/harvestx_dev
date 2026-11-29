import { api, testName } from './index.js';
import { createUser, query } from './auth.js';
import { signAccessToken } from '../../src/utils/tokens.js';

export const DHAKA = 18;
export const GAZIPUR = 20;

// Rows are deleted newest first, so create upazilas before the users whose rows point at them.
export const createUpazila = async (cleanup, districtId = DHAKA) => {
  const [row] = await query(
    `INSERT INTO upazilas (district_id, name_bn, name_en)
     VALUES ($1, 'test_উপজেলা', $2)
     RETURNING id, district_id, name_bn, name_en`,
    [districtId, testName('upazila')],
  );
  cleanup.track('upazilas', 'id', row.id);
  return row;
};

export const createLoggedInUser = async (cleanup, options) => {
  const user = await createUser(cleanup, options);
  cleanup.track('addresses', 'user_id', user.id);
  return { ...user, token: signAccessToken(user.id) };
};

export const as = (user, method, path) =>
  api()[method](`/api/v1${path}`).set('Authorization', `Bearer ${user.token}`);

const createApplication = async (cleanup, userId, kind) => {
  const [application] = await query(
    `INSERT INTO role_applications (user_id, kind, status, decided_by, decided_at)
     VALUES ($1, $2, 'approved', $1, now())
     RETURNING id`,
    [userId, kind],
  );
  cleanup.track('role_applications', 'id', application.id);
  return application.id;
};

export const createFarmerProfile = async (cleanup, userId, upazila) => {
  const applicationId = await createApplication(cleanup, userId, 'farmer');
  cleanup.track('farmer_profiles', 'user_id', userId);
  await query(
    `INSERT INTO farmer_profiles (user_id, district_id, upazila_id, application_id)
     VALUES ($1, $2, $3, $4)`,
    [userId, upazila.district_id, upazila.id, applicationId],
  );
  return applicationId;
};

export const createBuyerProfile = async (cleanup, userId, addressId) => {
  const applicationId = await createApplication(cleanup, userId, 'buyer');
  cleanup.track('buyer_profiles', 'user_id', userId);
  await query(
    `INSERT INTO buyer_profiles (user_id, business_name, business_type, contact_person,
                                 business_mobile, address_id, application_id)
     VALUES ($1, 'test_business', 'retailer', 'test_contact', '01700000000', $2, $3)`,
    [userId, addressId, applicationId],
  );
  return applicationId;
};
