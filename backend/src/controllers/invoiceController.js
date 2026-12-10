import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countOrderInvoices,
  findBuyerInvoice,
  findBuyerOrderInvoices,
  findInvoiceForStaff,
  findOrderInvoicesForStaff,
} from '../models/invoiceModel.js';
import { findBuyerOrderRef, findOrderRef } from '../models/orderModel.js';
import { invoiceFileName, renderInvoiceHtml } from '../services/invoiceView.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const orderNotFound = () =>
  createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });

const invoiceNotFound = () =>
  createHttpError(404, 'Invoice not found', { code: 'INVOICE_NOT_FOUND' });

// FR-24e. The order's buyer only; anyone else gets 404 (FR-40g).
export const handleListOrderInvoices = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const payload = await withTx(async (client) => {
    if (!(await findBuyerOrderRef(client, req.user.id, data.id))) {
      throw orderNotFound();
    }
    const total = await countOrderInvoices(client, data.id);
    return pagedPayload(await findBuyerOrderInvoices(client, req.user.id, data.id, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleListOrderInvoicesForStaff = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const payload = await withTx(async (client) => {
    if (!(await findOrderRef(client, data.id))) {
      throw orderNotFound();
    }
    const total = await countOrderInvoices(client, data.id);
    return pagedPayload(await findOrderInvoicesForStaff(client, data.id, page), total, page);
  });
  successResponse(res, { payload });
};

// Decision 7: printable HTML, built on demand. Saved as a file rather than shown inline.
const sendInvoice = (res, invoice) => {
  res.set('Content-Type', 'text/html; charset=utf-8');
  // The document number holds only letters, digits and hyphens.
  res.set('Content-Disposition', `attachment; filename="${invoiceFileName(invoice)}"`);
  res.status(200).send(renderInvoiceHtml(invoice));
};

export const handleDownloadInvoice = async (req, res) => {
  const { id } = matchedData(req);
  const invoice = await withTx((client) => findBuyerInvoice(client, req.user.id, id));
  if (!invoice) {
    throw invoiceNotFound();
  }
  sendInvoice(res, invoice);
};

export const handleDownloadInvoiceForStaff = async (req, res) => {
  const { id } = matchedData(req);
  const invoice = await withTx((client) => findInvoiceForStaff(client, id));
  if (!invoice) {
    throw invoiceNotFound();
  }
  sendInvoice(res, invoice);
};
