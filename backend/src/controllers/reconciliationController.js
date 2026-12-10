import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countReconciliationItems,
  findReconciliationItems,
} from '../models/reconciliationModel.js';
import { openItem, resolveItem } from '../services/reconciliationService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

// FR-35c, FR-38c.
export const handleListReconciliationItems = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    status: data.status ?? null,
    recordType: data.record_type ?? null,
    recordId: data.record_id ?? null,
  };
  const payload = await withTx(async (client) => {
    const total = await countReconciliationItems(client, filter);
    return pagedPayload(await findReconciliationItems(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleCreateReconciliationItem = async (req, res) => {
  const data = matchedData(req);
  const payload = await withTx((client) =>
    openItem(client, actorOf(req), {
      recordType: data.record_type,
      recordId: data.record_id,
      providerRef: data.provider_ref ?? null,
      providerAmount: data.provider_amount ?? null,
      discrepancy: data.discrepancy,
    }),
  );
  successResponse(res, { status: 201, message: 'Discrepancy recorded', payload });
};

export const handleResolveReconciliationItem = async (req, res) => {
  const { id, resolution_note: note } = matchedData(req);
  const payload = await withTx((client) => resolveItem(client, actorOf(req), id, note));
  successResponse(res, { message: 'Discrepancy resolved', payload });
};
