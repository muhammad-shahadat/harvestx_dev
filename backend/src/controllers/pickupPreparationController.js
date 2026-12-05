import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  getFarmerPickupPreparation,
  getPickupPreparationForStaff,
  markReadyForPickup,
  savePickupPreparation,
} from '../services/pickupService.js';
import { successResponse } from '../utils/response.js';

// FR-27c, FR-27d.
export const handleSavePickupPreparation = async (req, res) => {
  const data = matchedData(req);
  const payload = await withTx((client) =>
    savePickupPreparation(client, req.user.id, data.id, {
      pickupLocation: data.pickup_location,
      pickupWindowStart: data.pickup_window_start,
      pickupWindowEnd: data.pickup_window_end,
      packagingDetails: data.packaging_details,
      packageCount: data.package_count,
    }),
  );
  successResponse(res, { message: 'Pickup preparation saved', payload });
};

export const handleGetPickupPreparation = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getFarmerPickupPreparation(client, req.user.id, id));
  successResponse(res, { payload });
};

export const handleGetPickupPreparationForStaff = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getPickupPreparationForStaff(client, id));
  successResponse(res, { payload });
};

// FR-27e.
export const handleReadyForPickup = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => markReadyForPickup(client, req.user.id, id));
  successResponse(res, { message: 'Marked ready for pickup', payload });
};
