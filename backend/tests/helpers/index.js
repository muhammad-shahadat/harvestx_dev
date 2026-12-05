// Must stay first: it sets the environment before the app reads it.
import './setupEnv.js';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import app from '../../src/app.js';
import { closePool, withTx } from '../../src/config/db.js';

export { closePool, withTx };

export const api = () => request(app);

// Every row a test writes carries this, so leftovers are recognisable on the shared database.
export const TEST_PREFIX = 'test_';

export const testName = (label) => `${TEST_PREFIX}${label}_${randomUUID().slice(0, 8)}`;

// Tables tests may delete from. Add one only if its rows can really be deleted:
// append-only tables, and rows they reference, stay.
// Deleting a user also removes their tokens, sessions and permissions.
const DELETABLE_TABLES = new Set([
  'addresses',
  // Nothing refers to a threshold by key; audit entries hold its id as text only.
  'aggregation_thresholds',
  'attachments',
  'buyer_profiles',
  'crops',
  'delivery_routes',
  'farmer_profiles',
  'markets',
  'notifications',
  'policy_documents',
  'promotions',
  'role_applications',
  // Nothing refers to coverage rows by key; audit entries hold their id as text only.
  'service_areas',
  'units',
  'upazilas',
  'users',
]);

const IDENTIFIER = /^[a-z_]+$/;

// Register a row before or right after writing it, then call run() in `after`.
// Rows are deleted newest first so that children go before parents.
export const createCleanup = () => {
  const rows = [];

  return {
    track(table, column, value) {
      if (!DELETABLE_TABLES.has(table) || !IDENTIFIER.test(column)) {
        throw new Error(`Cleanup is not allowed for ${table}.${column}`);
      }
      // An empty value would not identify one test's own row.
      if (value === undefined || value === null || value === '') {
        throw new Error('Cleanup needs the value that identifies the row');
      }
      rows.push({ table, column, value });
    },

    async run() {
      if (rows.length === 0) {
        return;
      }
      await withTx(async (client) => {
        for (const { table, column, value } of rows.toReversed()) {
          await client.query(`DELETE FROM ${table} WHERE ${column} = $1`, [value]);
        }
      });
      rows.length = 0;
    },
  };
};
