import createHttpError from 'http-errors';
import { validationResult } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  hasUsableAdmin,
  insertFirstAdminUser,
  lockFirstAdminCreation,
} from '../models/adminUserModel.js';
import { insertAuditEntry } from '../models/auditModel.js';
import { insertAllPermissions } from '../models/staffPermissionModel.js';
import { hashPassword } from '../utils/password.js';
import { accountFields } from '../validators/authValidator.js';

const validateInput = async ({ email, fullName, password }) => {
  const req = { body: { email, full_name: fullName, password } };
  for (const chain of accountFields()) {
    await chain.run(req);
  }
  const result = validationResult(req);
  if (!result.isEmpty()) {
    // Field and message only: the value may be the password.
    const errors = result
      .array({ onlyFirstError: true })
      .map((error) => ({ field: error.path, message: String(error.msg) }));
    throw createHttpError(422, 'Validation failed', { code: 'VALIDATION_FAILED', errors });
  }
  return req.body;
};

// Decision 16. There is no request and no actor here, so the audit entry is the system's.
// `hasAdmin` is replaceable so tests can run against a database that already has one.
export const createFirstAdmin = async (input, { hasAdmin = hasUsableAdmin } = {}) => {
  const data = await validateInput(input);
  const passwordHash = await hashPassword(data.password);

  return withTx(async (client) => {
    await lockFirstAdminCreation(client);
    if (await hasAdmin(client)) {
      throw createHttpError(409, 'An administrator already exists', { code: 'ADMIN_EXISTS' });
    }
    const user = await insertFirstAdminUser(client, {
      email: data.email,
      passwordHash,
      fullName: data.full_name,
    });
    if (!user) {
      throw createHttpError(409, 'An account with this email already exists', {
        code: 'EMAIL_TAKEN',
      });
    }
    await insertAllPermissions(client, user.id);
    await insertAuditEntry(client, {
      actorType: 'system',
      action: 'staff.create_first_admin',
      entityType: 'user',
      entityId: user.id,
      newValues: { role: 'admin' },
    });
    return user;
  });
};
