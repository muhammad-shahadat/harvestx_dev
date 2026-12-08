// One-off dev setup. Not committed. Credentials are asked at run time (or taken from the
// ADMIN_EMAIL / ADMIN_PASSWORD environment variables) and never written anywhere.
import { createInterface } from 'node:readline';

const BASE = (process.env.BASE_URL || 'http://localhost:3000') + '/api/v1';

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

const email = process.env.ADMIN_EMAIL || (await ask('Admin email: '));
const password = process.env.ADMIN_PASSWORD || (await ask('Admin password: ', true));

const login = await call('POST', '/auth/login', { body: { email, password } });
if (login.status !== 200) {
  console.error('Login failed:', login.status, login.json.message);
  process.exit(1);
}
const token = login.json.payload.access_token;
console.log('Logged in as', login.json.payload.user.email, `(${login.json.payload.user.role})`);

const dist = await call('GET', '/districts', { token });
const dhaka = items(dist.json.payload).find((d) => /^dhaka$/i.test(d.name_en ?? d.name ?? ''));
if (!dhaka) {
  console.error('District "Dhaka" not found. Response:', dist.status, JSON.stringify(dist.json).slice(0, 300));
  process.exit(1);
}
console.log('Dhaka district id:', dhaka.id);

// Service area (whole district: no upazila_id)
const areas = await call('GET', `/admin/service-areas?district_id=${dhaka.id}&limit=100`, { token });
const area = items(areas.json.payload).find((a) => a.upazila_id == null);
if (area) {
  console.log('Service area already exists, skipped:', JSON.stringify(area));
} else {
  const r = await call('POST', '/admin/service-areas', {
    token,
    body: { district_id: dhaka.id, supports_pickup: true, supports_delivery: true },
  });
  console.log(r.status === 201 ? 'Created service area:' : `Service area FAILED (${r.status}):`, JSON.stringify(r.json.payload ?? r.json));
  if (r.status !== 201) process.exit(1);
}

// Delivery route Dhaka -> Dhaka
const routes = await call('GET', `/admin/delivery-routes?origin_district_id=${dhaka.id}&destination_district_id=${dhaka.id}&limit=100`, { token });
const route = items(routes.json.payload).find(
  (x) => x.origin_district_id === dhaka.id && x.destination_district_id === dhaka.id,
);
if (route) {
  console.log('Delivery route already exists, skipped:', JSON.stringify(route));
} else {
  const r = await call('POST', '/admin/delivery-routes', {
    token,
    body: { origin_district_id: dhaka.id, destination_district_id: dhaka.id, base_fee: '150.00' },
  });
  if (r.status === 201) {
    console.log('Created delivery route:', JSON.stringify(r.json.payload));
  } else {
    console.error(`Delivery route REFUSED (${r.status}):`, JSON.stringify(r.json));
    console.error('Stopping: Dhaka -> Dhaka route was not accepted.');
    process.exit(1);
  }
}
