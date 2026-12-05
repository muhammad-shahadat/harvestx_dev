import { Router } from 'express';
import {
  handleDownloadInvoice,
  handleDownloadInvoiceForStaff,
} from '../controllers/invoiceController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { staffRouteFor } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import { invoiceIdValidator } from '../validators/paymentValidator.js';

// FR-24e: names and the delivery address are on it, so no cache keeps it.
const invoiceRoute = Router();

invoiceRoute.use(noStore, authenticate);

invoiceRoute.get(
  '/:id/download',
  staffRouteFor('reconciliation'),
  invoiceIdValidator,
  validate,
  handleDownloadInvoiceForStaff,
);
// The order's buyer only; anyone else gets 404 (FR-40g).
invoiceRoute.get('/:id/download', invoiceIdValidator, validate, handleDownloadInvoice);

export default invoiceRoute;
