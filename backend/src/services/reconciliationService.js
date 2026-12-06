// FR-38c, FR-36h. Recording a mismatch changes no payment, refund or payout; it only notes what
// the provider says and how staff settled the difference.
import createHttpError from 'http-errors';
import {
  findReconciliationItem,
  insertReconciliationItem,
  markItemResolved,
} from '../models/reconciliationModel.js';
import { auditChange } from './auditService.js';

const ENTITY = 'reconciliation_item';

export const openItem = async (client, actor, data) => {
  const id = await insertReconciliationItem(client, data);
  if (!id) {
    throw createHttpError(404, 'Record not found', { code: 'RECORD_NOT_FOUND' });
  }
  const item = await findReconciliationItem(client, id);
  await auditChange(client, actor, {
    action: 'reconciliation.create',
    entityType: ENTITY,
    entityId: id,
    reason: data.discrepancy,
    newValues: {
      record_type: item.record_type,
      record_id: item.record_id,
      system_amount: item.system_amount,
      provider_amount: item.provider_amount,
    },
  });
  return item;
};

export const resolveItem = async (client, actor, itemId, note) => {
  const resolved = await markItemResolved(client, itemId, { note, resolvedBy: actor.actorId });
  if (!resolved) {
    if (!(await findReconciliationItem(client, itemId))) {
      throw createHttpError(404, 'Reconciliation item not found', {
        code: 'RECONCILIATION_ITEM_NOT_FOUND',
      });
    }
    throw createHttpError(409, 'The item is already resolved', {
      code: 'ITEM_ALREADY_RESOLVED',
    });
  }
  await auditChange(client, actor, {
    action: 'reconciliation.resolve',
    entityType: ENTITY,
    entityId: itemId,
    reason: note,
    oldValues: { status: 'open' },
    newValues: { status: 'resolved' },
  });
  return findReconciliationItem(client, itemId);
};
