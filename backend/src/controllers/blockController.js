import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countBlocks, findBlocks } from '../models/userBlockModel.js';
import { blockUser, unblockUser } from '../services/blockService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

export const handleListBlocks = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    const total = await countBlocks(client, req.user.id);
    return pagedPayload(await findBlocks(client, req.user.id, page), total, page);
  });
  successResponse(res, { payload });
};

// PUT is idempotent: blocking again answers the same way.
export const handleBlockUser = async (req, res) => {
  const { user_id: userId } = matchedData(req);
  const payload = await withTx((client) => blockUser(client, req.user.id, userId));
  successResponse(res, { message: 'User blocked', payload });
};

export const handleUnblockUser = async (req, res) => {
  const { user_id: userId } = matchedData(req);
  await withTx((client) => unblockUser(client, req.user.id, userId));
  successResponse(res, { message: 'User unblocked', payload: { user_id: userId } });
};
