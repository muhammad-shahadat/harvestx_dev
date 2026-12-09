// Fails when a translation key exists in one language file only (or has an empty value).
// Run with: npm run i18n:check
import { readFileSync } from 'node:fs';
import path from 'node:path';

const dir = path.resolve(import.meta.dirname, '../src/i18n');
const load = (name) => JSON.parse(readFileSync(path.join(dir, `${name}.json`), 'utf8'));

function flatten(obj, prefix = '', out = new Map()) {
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) flatten(value, full, out);
    else out.set(full, value);
  }
  return out;
}

const bn = flatten(load('bn'));
const en = flatten(load('en'));
const problems = [];

for (const key of bn.keys()) if (!en.has(key)) problems.push(`only in bn.json: ${key}`);
for (const key of en.keys()) if (!bn.has(key)) problems.push(`only in en.json: ${key}`);
for (const [name, map] of [['bn', bn], ['en', en]]) {
  for (const [key, value] of map) {
    if (typeof value === 'string' && value.trim() === '') problems.push(`empty value in ${name}.json: ${key}`);
  }
}

if (problems.length) {
  console.error(`i18n check failed (${problems.length}):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`i18n check passed: ${bn.size} keys in both languages.`);
