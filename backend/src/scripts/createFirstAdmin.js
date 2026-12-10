// One-off: creates the first administrator with every staff permission (decision 16).
// Run from backend/ with: npm run create-admin
import { closePool } from '../config/db.js';
import { createFirstAdmin } from '../services/firstAdminService.js';
import { ask, askHidden } from '../utils/prompt.js';

const run = async () => {
  const email = await ask('Email: ');
  const fullName = await ask('Full name: ');
  const password = await askHidden('Password (not shown): ');
  if ((await askHidden('Password again: ')) !== password) {
    throw new Error('The passwords do not match');
  }
  const admin = await createFirstAdmin({ email, fullName, password });
  console.log(`Administrator created: ${admin.email} (${admin.id})`);
};

const main = async () => {
  // An argument would stay in the shell history, so none is read, and none is echoed back.
  if (process.argv.length > 2) {
    throw new Error('This script takes no arguments; it asks for everything');
  }
  // Without a terminal the typed password could not be hidden.
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Run this in an interactive terminal such as PowerShell or Command Prompt');
  }
  await run();
};

try {
  await main();
} catch (error) {
  // Messages only: an error object could carry input values.
  console.error(error.message);
  for (const { field, message } of error.errors ?? []) {
    console.error(`- ${field}: ${message}`);
  }
  process.exitCode = 1;
} finally {
  await closePool();
}
