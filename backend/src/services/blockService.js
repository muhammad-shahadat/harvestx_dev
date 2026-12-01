// FR-15c, FR-15d. Runs inside the caller's transaction.
import createHttpError from 'http-errors';
import { lockConversationsBetween } from '../models/conversationModel.js';
import { deleteBlock, insertBlock, userExists } from '../models/userBlockModel.js';

const selfBlock = () =>
  createHttpError(422, 'Validation failed', {
    code: 'VALIDATION_FAILED',
    errors: [{ field: 'user_id', message: 'You cannot block yourself' }],
  });

export const blockUser = async (client, blockerId, blockedId) => {
  if (blockerId === blockedId) {
    throw selfBlock();
  }
  if (!(await userExists(client, blockedId))) {
    throw createHttpError(404, 'User not found', { code: 'USER_NOT_FOUND' });
  }
  // A message being sent right now holds its conversation lock; waiting for it means the block
  // and the message are ordered, and every message after this commit sees the block.
  await lockConversationsBetween(client, blockerId, blockedId);
  return insertBlock(client, blockerId, blockedId);
};

export const unblockUser = async (client, blockerId, blockedId) => {
  if (!(await deleteBlock(client, blockerId, blockedId))) {
    throw createHttpError(404, 'You have not blocked this user', { code: 'BLOCK_NOT_FOUND' });
  }
};
