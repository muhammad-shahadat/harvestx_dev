import { Router } from 'express';
import {
  handleArchiveAddress,
  handleCreateAddress,
  handleGetMe,
  handleListAddresses,
  handleUpdateAddress,
  handleUpdateMe,
} from '../controllers/userController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import {
  addressIdValidator,
  createAddressValidator,
  listAddressesValidator,
  updateAddressValidator,
  updateMeValidator,
} from '../validators/userValidator.js';

const userRoute = Router();

// Personal details; no cache may keep them.
userRoute.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

userRoute.get('/me', authenticate, handleGetMe);
userRoute.patch('/me', authenticate, updateMeValidator, validate, handleUpdateMe);
userRoute.get(
  '/me/addresses',
  authenticate,
  listAddressesValidator,
  validate,
  handleListAddresses,
);
userRoute.post(
  '/me/addresses',
  authenticate,
  createAddressValidator,
  validate,
  handleCreateAddress,
);
userRoute.patch(
  '/me/addresses/:id',
  authenticate,
  updateAddressValidator,
  validate,
  handleUpdateAddress,
);
userRoute.post(
  '/me/addresses/:id/archive',
  authenticate,
  addressIdValidator,
  validate,
  handleArchiveAddress,
);

export default userRoute;
