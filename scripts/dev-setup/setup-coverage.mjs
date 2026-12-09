// Dev setup. Not committed. Credentials are asked at run time and never written anywhere.
// Usage: node scripts/dev-setup/setup-coverage.mjs <District1> <District2>
//   - creates a whole-district service area (pickup + delivery) for each district
//   - creates one delivery route District1 -> District2 with base_fee "150.00"
//   - anything that already exists is skipped
import { createInterface } from 'node:readline';

const BASE = (process.env.BASE_URL || 'http://localhost:3000') + '/api/v1';

const names = process.argv.slice(2);
if (names.length !== 2) {
  console.error('Usage: node scripts/dev-setup/setup-coverage.mjs <District1> <District2>');
  process.exit(1);
}
if (names[0].toLowerCase() === names[1].toLowerCase()) {
  console.error('Give two different districts.');
  process.exit(1);
}

const ask = (label, hidden) =>
  new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => (s.includes(label) ? rl.output.write(s) : null);
    rl.question(label, (a) => { rl.close(); if (hidden) console.log(); resolve(a); });
  });

const call = async (method, path, { token, body } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
};
const items = (p) => (Array.isArray(p) ? p : p?.items ?? []);
const nameOf = (d) => d.name_en ?? d.name ?? '';

const email = await ask('Admin email: ');
const password = await ask('Admin password: ', true);

const login = await call('POST', '/auth/login', { body: { email, password } });
if (login.status !== 200) {
  console.error('Login failed:', login.status, login.json.message);
  process.exit(1);
}
const token = login.json.payload.access_token;
console.log('Logged in as', login.json.payload.user.email, `(${login.json.payload.user.role})`);

const dist = await call('GET', '/districts', { token });
const all = items(dist.json.payload);
const districts = names.map((n) => all.find((d) => nameOf(d).toLowerCase() === n.toLowerCase()));
const missing = names.filter((_, i) => !districts[i]);
if (missing.length) {
  console.error('District not found:', missing.join(', '));
  process.exit(1);
}
districts.forEach((d) => console.log(`District ${nameOf(d)}: ${d.id}`));

let failed = false;

// Service areas (whole district: no upazila_id)
for (const d of districts) {
  const res = await call('GET', `/admin/service-areas?district_id=${d.id}&limit=100`, { token });
  const existing = items(res.json.payload).find((a) => a.district_id === d.id && a.upazila_id == null);
  if (existing) {
    console.log(`Service area ${nameOf(d)}: already exists, skipped`);
    continue;
  }
  const r = await call('POST', '/admin/service-areas', {
    token,
    body: { district_id: d.id, supports_pickup: true, supports_delivery: true },
  });
  if (r.status === 201) {
    console.log(`Service area ${nameOf(d)}: created`);
  } else {
    failed = true;
    console.error(`Service area ${nameOf(d)}: FAILED (${r.status})`, JSON.stringify(r.json));
  }
}

// Delivery route first -> second
const [from, to] = districts;
const routes = await call(
  'GET',
  `/admin/delivery-routes?origin_district_id=${from.id}&destination_district_id=${to.id}&limit=100`,
  { token },
);
const route = items(routes.json.payload).find(
  (x) => x.origin_district_id === from.id && x.destination_district_id === to.id,
);
if (route) {
  console.log(`Delivery route ${nameOf(from)} -> ${nameOf(to)}: already exists, skipped`);
} else {
  const r = await call('POST', '/admin/delivery-routes', {
    token,
    body: { origin_district_id: from.id, destination_district_id: to.id, base_fee: '150.00' },
  });
  if (r.status === 201) {
    console.log(`Delivery route ${nameOf(from)} -> ${nameOf(to)}: created (base_fee 150.00)`);
  } else {
    failed = true;
    console.error(`Delivery route ${nameOf(from)} -> ${nameOf(to)}: FAILED (${r.status})`, JSON.stringify(r.json));
  }
}

process.exit(failed ? 1 : 0);
