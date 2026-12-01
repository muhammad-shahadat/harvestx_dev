import { Router } from 'express';
import {
  handleArchiveAddress,
  handleCreateAddress,
  handleGetMe,
  handleListAddresses,
  handleUpdateAddress,
  handleUpdateMe,
} from '../controllers/userController.js';
import {
  handleBlockUser,
  handleListBlocks,
  handleUnblockUser,
} from '../controllers/blockController.js';
import { handleListMyReports } from '../controllers/reportController.js';
import { blockUserValidator, listBlocksValidator } from '../validators/blockValidator.js';
import { listMyReportsValidator } from '../validators/reportValidator.js';
import { authenticate } from '../middlewares/authenticate.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  addressIdValidator,
  createAddressValidator,
  listAddressesValidator,
  updateAddressValidator,
  updateMeValidator,
} from '../validators/userValidator.js';

const userRoute = Router();

userRoute.use(noStore);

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

// FR-15b.
userRoute.get('/me/reports', authenticate, listMyReportsValidator, validate, handleListMyReports);

// FR-15c, FR-15d. Blocks are the caller's own rows; PUT is idempotent.
userRoute.get('/me/blocks', authenticate, listBlocksValidator, validate, handleListBlocks);
userRoute.put('/me/blocks/:user_id', authenticate, blockUserValidator, validate, handleBlockUser);
userRoute.delete(
  '/me/blocks/:user_id',
  authenticate,
  blockUserValidator,
  validate,
  handleUnblockUser,
);

export default userRoute;
