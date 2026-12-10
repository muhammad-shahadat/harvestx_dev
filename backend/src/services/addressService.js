import createHttpError from 'http-errors';
import {
  archiveAddress,
  clearDefaultAddress,
  findAddressById,
  insertAddress,
  updateAddress,
} from '../models/addressModel.js';
import { upazilaBelongsToDistrict } from '../models/masterDataModel.js';
import { findBuyerProfile } from '../models/profileModel.js';
import { lockUserById } from '../models/userModel.js';

// Every write locks the user row first, so one user's address changes run one at a time and two
// default switches cannot collide on the addresses_one_default index.

const requireAddress = async (client, userId, addressId) => {
  const address = await findAddressById(client, userId, addressId);
  if (!address) {
    throw createHttpError(404, 'Address not found', { code: 'ADDRESS_NOT_FOUND' });
  }
  return address;
};

export const requireMatchingUpazila = async (client, upazilaId, districtId) => {
  if (!(await upazilaBelongsToDistrict(client, upazilaId, districtId))) {
    throw createHttpError(422, 'Validation failed', {
      code: 'VALIDATION_FAILED',
      errors: [{ field: 'upazila_id', message: 'This upazila is not in the district' }],
    });
  }
};

export const createAddress = async (client, userId, data) => {
  await lockUserById(client, userId);
  await requireMatchingUpazila(client, data.upazila_id, data.district_id);
  if (data.is_default) {
    await clearDefaultAddress(client, userId);
  }
  const addressId = await insertAddress(client, userId, {
    ...data,
    label: data.label ?? null,
    landmark: data.landmark ?? null,
    purpose: data.purpose ?? 'both',
    is_default: data.is_default ?? false,
  });
  return findAddressById(client, userId, addressId);
};

export const changeAddress = async (client, userId, addressId, changes) => {
  await lockUserById(client, userId);
  const current = await requireAddress(client, userId, addressId);
  if (changes.district_id !== undefined || changes.upazila_id !== undefined) {
    await requireMatchingUpazila(
      client,
      changes.upazila_id ?? current.upazila_id,
      changes.district_id ?? current.district_id,
    );
  }
  if (changes.is_default) {
    await clearDefaultAddress(client, userId);
  }
  await updateAddress(client, userId, addressId, changes);
  return findAddressById(client, userId, addressId);
};

export const removeAddress = async (client, userId, addressId) => {
  await lockUserById(client, userId);
  await requireAddress(client, userId, addressId);
  // The approved business address must stay usable.
  const buyer = await findBuyerProfile(client, userId);
  if (buyer?.address_id === addressId.toLowerCase()) {
    throw createHttpError(409, 'This is your business address', { code: 'ADDRESS_IN_USE' });
  }
  await archiveAddress(client, userId, addressId);
};
