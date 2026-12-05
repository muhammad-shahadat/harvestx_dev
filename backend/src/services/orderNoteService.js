import { insertMaskingEvent } from '../models/maskingEventModel.js';
import { maskText } from '../utils/mask.js';

// FR-14: the other party reads a reason in the order history, so contact details are hidden
// before it is stored. The raw text is never written.
export const maskOrderReason = async (client, userId, orderId, reason) => {
  if (!reason) {
    return { text: null, wasMasked: false };
  }
  const masked = maskText(reason);
  if (masked.kinds.length > 0) {
    await insertMaskingEvent(client, {
      userId,
      context: 'order_note',
      sourceId: orderId,
      kinds: masked.kinds,
    });
  }
  return { text: masked.text, wasMasked: masked.kinds.length > 0 };
};
