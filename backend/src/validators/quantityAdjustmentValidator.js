import { paramUuid } from './commonFields.js';

// FR-28e. The decision is the path itself; there is no body.
export const quantityAdjustmentIdValidator = [paramUuid()];
