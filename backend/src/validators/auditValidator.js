import { query } from 'express-validator';
import { pagination, requiredText } from './commonFields.js';

// The entity_type enum in schema.sql.
const ENTITY_TYPES = [
  'user', 'role_application', 'listing', 'listing_revision', 'listing_photo', 'conversation',
  'message', 'report', 'aggregation_threshold', 'aggregation_pool', 'order',
  'order_change_proposal', 'cancellation_request', 'payment', 'invoice', 'refund', 'shipment',
  'delivery_run', 'complaint', 'payout_method', 'settlement', 'payout', 'price_entry',
  'demand_request', 'demand_offer', 'support_request', 'business_setting', 'policy_document',
  'promotion', 'reconciliation_item', 'district', 'upazila', 'market', 'crop', 'unit',
  'service_area', 'delivery_route', 'delivery_partner',
];

const dhakaDate = (field) =>
  query(field)
    .optional()
    .isString()
    .bail()
    .isDate({ format: 'YYYY-MM-DD', strictMode: true })
    .withMessage('Date must be YYYY-MM-DD');

export const listAuditEntriesValidator = [
  query('actor_id').optional().isUUID().withMessage('Actor id has the wrong format'),
  query('entity_type')
    .optional()
    .isString()
    .bail()
    .isIn(ENTITY_TYPES)
    .withMessage('Entity type is not one of the allowed values'),
  requiredText(query('entity_id').optional(), 'Entity id', 100),
  requiredText(query('action').optional(), 'Action', 100),
  dhakaDate('from'),
  dhakaDate('to'),
  ...pagination,
];
