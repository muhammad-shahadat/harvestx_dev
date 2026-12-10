import createHttpError from 'http-errors';
import { MemoryStore, rateLimit } from 'express-rate-limit';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

// Counters live in this process, which is enough while one server runs.
const stores = [];

// `byUser` counts per account instead of per address; it must come after `authenticate`.
const createLimiter = ({ windowMs, limit, byUser = false }) => {
  const store = new MemoryStore();
  stores.push(store);

  return rateLimit({
    windowMs,
    limit,
    store,
    ...(byUser && { keyGenerator: (req) => `user:${req.user.id}` }),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) => {
      next(createHttpError(429, 'Too many requests; try again later', { code: 'RATE_LIMITED' }));
    },
  });
};

// FR-40c. One limiter per route, so using up one does not lock the others.
export const registerLimiter = createLimiter({ windowMs: HOUR, limit: 10 });
export const verifyEmailLimiter = createLimiter({ windowMs: 15 * MINUTE, limit: 20 });
export const resendLimiter = createLimiter({ windowMs: HOUR, limit: 5 });
export const loginLimiter = createLimiter({ windowMs: 15 * MINUTE, limit: 10 });
export const googleLimiter = createLimiter({ windowMs: 15 * MINUTE, limit: 10 });
export const refreshLimiter = createLimiter({ windowMs: 15 * MINUTE, limit: 60 });
export const forgotPasswordLimiter = createLimiter({ windowMs: HOUR, limit: 5 });
export const resetPasswordLimiter = createLimiter({ windowMs: HOUR, limit: 10 });
export const applicationLimiter = createLimiter({ windowMs: HOUR, limit: 10 });
export const photoUploadLimiter = createLimiter({ windowMs: HOUR, limit: 60 });
export const photoRecheckLimiter = createLimiter({ windowMs: HOUR, limit: 30 });
// Chat and reports (FR-40c). Per account, so users behind one mobile carrier address do not share
// a counter.
export const conversationStartLimiter = createLimiter({ windowMs: HOUR, limit: 30, byUser: true });
export const chatMessageLimiter = createLimiter({ windowMs: MINUTE, limit: 30, byUser: true });
export const reportLimiter = createLimiter({ windowMs: HOUR, limit: 10, byUser: true });
export const orderCreateLimiter = createLimiter({ windowMs: HOUR, limit: 30, byUser: true });
// The demand board: a request is shown to many farmers, and each offer notifies a buyer.
export const demandRequestLimiter = createLimiter({ windowMs: HOUR, limit: 20, byUser: true });
export const demandOfferLimiter = createLimiter({ windowMs: HOUR, limit: 30, byUser: true });
// Each call may reach the payment gateway.
export const paymentCreateLimiter = createLimiter({ windowMs: HOUR, limit: 20, byUser: true });
export const paymentVerifyLimiter = createLimiter({ windowMs: HOUR, limit: 60, byUser: true });
// The fake gateway's page can run on a deployed server (ALLOW_FAKE_PAYMENTS).
export const fakePaymentCompleteLimiter = createLimiter({ windowMs: HOUR, limit: 60, byUser: true });

// Delivery (FR-40c). Operators work through many shipments, so their limits are wide; they still
// bound uploads and guesses at a confirmation code.
export const receiptCodeLimiter = createLimiter({ windowMs: HOUR, limit: 20, byUser: true });
export const failedAttemptLimiter = createLimiter({ windowMs: HOUR, limit: 60, byUser: true });
export const receiptProofLimiter = createLimiter({ windowMs: HOUR, limit: 60, byUser: true });
export const pickupRecordLimiter = createLimiter({ windowMs: HOUR, limit: 60, byUser: true });

// Complaints and their responses may carry photos (FR-40c).
export const complaintLimiter = createLimiter({ windowMs: HOUR, limit: 20, byUser: true });
export const complaintResponseLimiter = createLimiter({ windowMs: HOUR, limit: 60, byUser: true });

// Payout details (FR-40c). Staff pay many farmers, but every reveal of a number is deliberate.
export const payoutMethodLimiter = createLimiter({ windowMs: HOUR, limit: 10, byUser: true });
export const accountNumberAccessLimiter = createLimiter({ windowMs: HOUR, limit: 30, byUser: true });

// Support requests may carry files (FR-37c, FR-40c).
export const supportRequestLimiter = createLimiter({ windowMs: HOUR, limit: 10, byUser: true });
export const supportMessageLimiter = createLimiter({ windowMs: HOUR, limit: 60, byUser: true });

// For tests, which make many requests from one address.
export const resetRateLimits = () => Promise.all(stores.map((store) => store.resetAll()));
