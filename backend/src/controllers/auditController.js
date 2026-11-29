import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countAuditEntries, findAuditEntries } from '../models/auditModel.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

export const handleListAuditEntries = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    actorId: data.actor_id ?? null,
    entityType: data.entity_type ?? null,
    entityId: data.entity_id ?? null,
    action: data.action ?? null,
    from: data.from ?? null,
    to: data.to ?? null,
  };
  const payload = await withTx(async (client) => {
    const total = await countAuditEntries(client, filter);
    return pagedPayload(await findAuditEntries(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};
