import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countCrops,
  countMarkets,
  countUnits,
  districtExists,
  findCrops,
  findDistricts,
  findMarkets,
  findUnits,
  findUpazilasByDistrict,
} from '../models/masterDataModel.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

// Inactive rows are for the staff who maintain them. Anyone else asking gets the active rows.
const wantsInactive = (user, data) =>
  data.include_inactive === 'true' &&
  user.role === 'admin' &&
  user.permissions.includes('master_data');

const sendPage = async (res, page, count, find) => {
  const payload = await withTx(async (client) => {
    const total = await count(client);
    return pagedPayload(await find(client), total, page);
  });
  successResponse(res, { payload });
};

export const handleListDistricts = async (req, res) => {
  const items = await withTx(findDistricts);
  successResponse(res, { payload: { items } });
};

export const handleListUpazilas = async (req, res) => {
  const { id } = matchedData(req);
  const items = await withTx(async (client) => {
    if (!(await districtExists(client, id))) {
      throw createHttpError(404, 'District not found', { code: 'DISTRICT_NOT_FOUND' });
    }
    return findUpazilasByDistrict(client, id);
  });
  successResponse(res, { payload: { items } });
};

export const handleListCrops = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { includeInactive: wantsInactive(req.user, data) };
  await sendPage(
    res,
    page,
    (client) => countCrops(client, filter),
    (client) => findCrops(client, { ...filter, ...page }),
  );
};

export const handleListUnits = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { includeInactive: wantsInactive(req.user, data) };
  await sendPage(
    res,
    page,
    (client) => countUnits(client, filter),
    (client) => findUnits(client, { ...filter, ...page }),
  );
};

export const handleListMarkets = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    includeInactive: wantsInactive(req.user, data),
    districtId: data.district_id ?? null,
  };
  await sendPage(
    res,
    page,
    (client) => countMarkets(client, filter),
    (client) => findMarkets(client, { ...filter, ...page }),
  );
};
