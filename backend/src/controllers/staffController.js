import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countStaff, findStaff } from '../models/adminUserModel.js';
import { sendMailInBackground } from '../services/emailService.js';
import {
  createStaffAccount,
  deactivateStaffAccount,
  reactivateStaffAccount,
  replaceStaffPermissions,
} from '../services/staffService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { hashPassword } from '../utils/password.js';
import { successResponse } from '../utils/response.js';
import { createRandomToken } from '../utils/tokens.js';

export const handleListStaff = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    const total = await countStaff(client);
    return pagedPayload(await findStaff(client, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleCreateStaff = async (req, res) => {
  const data = matchedData(req);
  // Nobody learns this value; the emailed link replaces it.
  const passwordHash = await hashPassword(createRandomToken());

  const { staff, mail } = await withTx((client) =>
    createStaffAccount(client, {
      actorId: req.user.id,
      data: {
        email: data.email,
        role: data.role,
        permissions: data.permissions,
        fullName: data.full_name,
        mobileNumber: data.mobile_number ?? null,
        preferredLanguage: data.preferred_language ?? 'bn',
      },
      passwordHash,
      ip: req.ip ?? null,
    }),
  );
  sendMailInBackground(mail);
  successResponse(res, { status: 201, message: 'Staff account created', payload: staff });
};

export const handleReplacePermissions = async (req, res) => {
  const { id, permissions } = matchedData(req);
  const payload = await withTx((client) =>
    replaceStaffPermissions(client, {
      actorId: req.user.id,
      targetId: id,
      permissions,
      ip: req.ip ?? null,
    }),
  );
  successResponse(res, { message: 'Permissions updated', payload });
};

const handleStatusChange = (change, message) => async (req, res) => {
  const { id, reason = null } = matchedData(req);
  const payload = await withTx((client) =>
    change(client, { actorId: req.user.id, targetId: id, reason, ip: req.ip ?? null }),
  );
  successResponse(res, { message, payload });
};

export const handleDeactivateStaff = handleStatusChange(
  deactivateStaffAccount,
  'Staff account deactivated',
);
export const handleReactivateStaff = handleStatusChange(
  reactivateStaffAccount,
  'Staff account reactivated',
);
