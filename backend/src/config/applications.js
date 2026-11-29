// These mirror the application_kind and application_status enums in schema.sql.
export const APPLICATION_KINDS = ['farmer', 'buyer'];
export const APPLICATION_STATUSES = ['pending', 'approved', 'rejected', 'correction_requested'];

// Multipart file fields. Each name is also the application_documents.doc_type.
export const FARMER_DOCUMENTS = [
  { name: 'farmer_card_front', maxCount: 1, required: true },
  { name: 'farmer_card_back', maxCount: 1 },
];
export const BUYER_DOCUMENTS = [
  { name: 'trade_license', maxCount: 1 },
  { name: 'other', maxCount: 3 },
];
