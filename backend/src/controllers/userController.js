import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countAddresses, findAddresses } from '../models/addressModel.js';
import { updateOwnUser } from '../models/userModel.js';
import { changeAddress, createAddress, removeAddress } from '../services/addressService.js';
import { getOwnProfile } from '../services/userService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

export const handleGetMe = async (req, res) => {
  const user = await withTx((client) => getOwnProfile(client, req.user));
  successResponse(res, { payload: user });
};

export const handleUpdateMe = async (req, res) => {
  const changes = matchedData(req, { locations: ['body'] });
  const user = await withTx(async (client) => {
    await updateOwnUser(client, req.user.id, changes);
    return getOwnProfile(client, req.user);
  });
  successResponse(res, { message: 'Profile updated', payload: user });
};

export const handleListAddresses = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    const total = await countAddresses(client, req.user.id);
    return pagedPayload(await findAddresses(client, req.user.id, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleCreateAddress = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const address = await withTx((client) => createAddress(client, req.user.id, data));
  successResponse(res, { status: 201, message: 'Address saved', payload: address });
};

export const handleUpdateAddress = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const changes = matchedData(req, { locations: ['body'] });
  const address = await withTx((client) => changeAddress(client, req.user.id, id, changes));
  successResponse(res, { message: 'Address updated', payload: address });
};

export const handleArchiveAddress = async (req, res) => {
  const { id } = matchedData(req);
  await withTx((client) => removeAddress(client, req.user.id, id));
  successResponse(res, { message: 'Address archived' });
};
