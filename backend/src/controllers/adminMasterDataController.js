import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  addCropAlias,
  changeMasterRecord,
  createMasterRecord,
  removeCropAlias,
} from '../services/masterDataService.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

const handleCreate = (kind, message) => async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => createMasterRecord(client, kind, data, actorOf(req)));
  successResponse(res, { status: 201, message, payload });
};

const handleUpdate = (kind, message) => async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const changes = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) =>
    changeMasterRecord(client, kind, id, changes, actorOf(req)),
  );
  successResponse(res, { message, payload });
};

export const handleCreateCrop = handleCreate('crop', 'Crop created');
export const handleUpdateCrop = handleUpdate('crop', 'Crop updated');
export const handleCreateUnit = handleCreate('unit', 'Unit created');
export const handleUpdateUnit = handleUpdate('unit', 'Unit updated');
export const handleUpdateDistrict = handleUpdate('district', 'District updated');
export const handleCreateUpazila = handleCreate('upazila', 'Upazila created');
export const handleUpdateUpazila = handleUpdate('upazila', 'Upazila updated');
export const handleCreateMarket = handleCreate('market', 'Market created');
export const handleUpdateMarket = handleUpdate('market', 'Market updated');

export const handleCreateCropAlias = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const data = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => addCropAlias(client, id, data, actorOf(req)));
  successResponse(res, { status: 201, message: 'Alias added', payload });
};

export const handleDeleteCropAlias = async (req, res) => {
  const { id, alias_id: aliasId } = matchedData(req);
  const payload = await withTx((client) => removeCropAlias(client, id, aliasId, actorOf(req)));
  successResponse(res, { message: 'Alias removed', payload });
};
