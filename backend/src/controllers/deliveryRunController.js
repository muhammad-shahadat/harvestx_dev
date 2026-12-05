import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countDeliveryRuns, findDeliveryRuns } from '../models/deliveryRunModel.js';
import {
  addOrderToRun,
  cancelDeliveryRun,
  completeDeliveryRun,
  createDeliveryRun,
  dispatchDeliveryRun,
  getDeliveryRun,
} from '../services/deliveryRunService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

// FR-27a.
export const handleListDeliveryRuns = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    status: data.status ?? null,
    runDate: data.run_date ?? null,
    districtId: data.district_id ?? null,
    partnerId: data.partner_id ?? null,
  };
  const payload = await withTx(async (client) => {
    const total = await countDeliveryRuns(client, filter);
    return pagedPayload(await findDeliveryRuns(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetDeliveryRun = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getDeliveryRun(client, id));
  successResponse(res, { payload });
};

// FR-23f, FR-27a, FR-27f.
export const handleCreateDeliveryRun = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) =>
    createDeliveryRun(client, actorOf(req), {
      partnerId: data.partner_id,
      runDate: data.run_date,
      districtId: data.district_id,
      vehicleReg: data.vehicle_reg ?? null,
      orderIds: data.order_ids,
    }),
  );
  successResponse(res, { status: 201, message: 'Delivery run created', payload });
};

export const handleAddRunShipment = async (req, res) => {
  const data = matchedData(req);
  const payload = await withTx((client) =>
    addOrderToRun(client, actorOf(req), data.id, data.order_id),
  );
  successResponse(res, { status: 201, message: 'Order added to the run', payload });
};

const runAction = (change, message) => async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => change(client, id));
  successResponse(res, { message, payload });
};

export const handleDispatchDeliveryRun = runAction(dispatchDeliveryRun, 'Delivery run dispatched');
export const handleCompleteDeliveryRun = runAction(completeDeliveryRun, 'Delivery run completed');
// FR-22f.
export const handleCancelDeliveryRun = runAction(cancelDeliveryRun, 'Delivery run cancelled');
