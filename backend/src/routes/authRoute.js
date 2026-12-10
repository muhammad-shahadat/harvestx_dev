import { Router } from 'express';
import {
  handleForgotPassword,
  handleGoogleSignIn,
  handleLogin,
  handleLogout,
  handleRefresh,
  handleRegister,
  handleResendVerification,
  handleResetPassword,
  handleVerifyEmail,
} from '../controllers/authController.js';
import { checkOrigin } from '../middlewares/checkOrigin.js';
import {
  forgotPasswordLimiter,
  googleLimiter,
  loginLimiter,
  refreshLimiter,
  registerLimiter,
  resendLimiter,
  resetPasswordLimiter,
  verifyEmailLimiter,
} from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import {
  emailOnlyValidator,
  googleValidator,
  loginValidator,
  registerValidator,
  resetPasswordValidator,
  verifyEmailValidator,
} from '../validators/authValidator.js';

const authRoute = Router();

// Responses here carry tokens or concern one account; no cache may keep them.
authRoute.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

authRoute.post('/register', registerLimiter, registerValidator, validate, handleRegister);
authRoute.post(
  '/verify-email',
  verifyEmailLimiter,
  verifyEmailValidator,
  validate,
  handleVerifyEmail,
);
authRoute.post(
  '/verify-email/resend',
  resendLimiter,
  emailOnlyValidator,
  validate,
  handleResendVerification,
);
authRoute.post('/login', loginLimiter, loginValidator, validate, handleLogin);
authRoute.post('/google', googleLimiter, googleValidator, validate, handleGoogleSignIn);
authRoute.post('/refresh', checkOrigin, refreshLimiter, handleRefresh);
authRoute.post('/logout', checkOrigin, handleLogout);
authRoute.post(
  '/forgot-password',
  forgotPasswordLimiter,
  emailOnlyValidator,
  validate,
  handleForgotPassword,
);
authRoute.post(
  '/reset-password',
  resetPasswordLimiter,
  resetPasswordValidator,
  validate,
  handleResetPassword,
);

export default authRoute;
