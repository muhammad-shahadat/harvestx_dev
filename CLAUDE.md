# HarvestX Backend Rules

District-based farm-to-buyer marketplace for Bangladesh. `old_backend/` is an unrelated shop API: do not copy from it.

## Sources of truth
- `SRS.md`: requirements. Never read it whole: grep it for one FR number when you need that requirement's text. Cite the FR number in commits and tests.
- `schema.sql`, `schema_extras.sql`, `seed.sql` (run in this order): the database. `SCHEMA_PLAN.md` explains it.
- If code and schema disagree, the schema wins. Ask before changing schema files.
- Never read or print `backend/.env` or any other `.env` file. Never commit secrets.

## Working rules
- Do not ask me small questions. Use the recommended default and list the defaults you chose at the end of your reply.
- Ask me only before: changing the database schema, deleting data, adding a package outside the approved list, or real payment-gateway credentials or other secrets. Building the money endpoints described in API_PLAN.md needs no question.
- Read only what the step needs: the step file named in the prompt, not `API_PLAN.md` or `SRS.md` whole. Find code with grep; do not read whole folders. Keep the final report under 40 lines.

## Stack
- Node.js 20+, ESM, Express 5, JavaScript, MVC, PostgreSQL 16 with raw SQL through `pg`. No ORM.
- `jsonwebtoken`, `passport`, `passport-jwt`, `bcrypt`, `express-validator`, `http-errors`, `multer`, `cloudinary`,
  `nodemailer`, `cors`, `cookie-parser`, `morgan`, `dotenv`, `axios` (outbound HTTP, always with a timeout), `slugify` (only if a slug is needed).
- Also approved: `helmet`, `express-rate-limit`, `google-auth-library`, `socket.io`, `socket.io-client` (dev), `node-cron`, `supertest` (dev).
- Ask before adding any other package. Commit `backend/package-lock.json`.

## Layout and naming
All backend code lives in `backend/`. Run npm and node commands from `backend/`. `SRS.md`, the other `.md` files and
the SQL files stay in the project root.
```
backend/package.json  backend/.env  backend/.env.example  backend/.gitignore
backend/src/app.js    backend/src/server.js
backend/src/{config,routes,controllers,services,models,validators,middlewares,utils,jobs}
backend/tests/
```
- Files: `listingRoute.js`, `listingController.js`, `listingService.js`, `listingModel.js`, `listingValidator.js`.
- Handlers `handleCreateListing`; model functions `findListingById`, `insertListing`. camelCase in JS, snake_case in SQL.
- `backend/src/app.js` builds the app; `backend/src/server.js` listens and owns startup and shutdown.

## Layers
- Route: wiring only, in this order: authenticate, authorize, rate limit, upload, validator, `validate`, controller.
- Validator: express-validator chains for body, params and query, with length and range limits.
- Controller: reads `matchedData(req)` and `req.user`, opens the transaction, sends the response. No SQL. Never use `req.body` directly.
- Service: only when logic spans several models or calls external systems.
- Model: the only place with SQL. First argument is `client`. No `req`, `res` or pool imports. List columns; no `SELECT *`.

## Database
- One helper in `backend/src/config/db.js`: `withTx(async (client) => {...})`. It runs BEGIN, COMMIT, ROLLBACK on error,
  and releases the client. There is one pool. It is not exported, so all queries go through the helper.
- For now the app uses the owner login in `DATABASE_URL` from `backend/.env`. Creating a non-owner, non-superuser login that
  is a member of `harvestx_app` is a task to finish before real users arrive. Until then the grants (limited DELETE)
  do not apply; only the append-only triggers do, so follow the DELETE rules below in code.
- Verify TLS certificates. Never `rejectUnauthorized: false`. Handle `pool.on('error')`. One exception: when the database host is `localhost`, `127.0.0.1` or `::1`, SSL is off, because a local PostgreSQL has none. Every other host keeps full TLS verification.
- Two databases. `DATABASE_URL` (Neon) is used by `npm run dev` and `npm start`. `TEST_DATABASE_URL` (local PostgreSQL) is used only when `NODE_ENV=test`; then `env.js` ignores `DATABASE_URL`. Tests refuse to start if `TEST_DATABASE_URL` is missing or equal to `DATABASE_URL`. Never run tests against Neon.
- Parameterized queries only. Identifiers and sort order come from a fixed allow-list. Escape `%` and `_` in LIKE input.
- Run queries on one client one after another, never in `Promise.all`.
- No email, upload, gateway or AI call inside a transaction. Do it before, or after COMMIT.
- Concurrency (SCHEMA_PLAN §6): conditional `UPDATE ... WHERE` or `SELECT ... FOR UPDATE`; never check then write unlocked.
- Status history, stock movements, audit entries and notifications are written in the same transaction as the change.
- Append-only tables get INSERT only. DELETE is granted on very few tables; otherwise change the status.
- Use `live_listings`, `current_price_entries`, `current_business_settings`, `user_public_profiles`.
- Fees, periods and limits come from business settings, never from constants. Orders use their snapshot.

## Authorization and ownership
- The database filters no rows for us. Express middleware and the model queries are the only protection (FR-40g).
- Every model query on user-owned data filters by the owner id from `req.user`, never from the request body, params
  or query. The controller passes `req.user.id` to the model. This covers reads and writes.
  Orders and chats match the buyer or the farmer; child rows join their parent and filter there.
- For orders in progress, check that the user is that order's farmer, not that their current role is `farmer` (FR-3h).
- A `requested` order is not in progress: a withdrawn farmer may only reject it or let it expire (FR-3h).
- `/farmers/me/payout-method` is also open to anyone with an order or settlement still awaiting payment (FR-31a).
- Every such endpoint has a test that a different user gets 404.
- Staff access to other users' rows goes through `requirePermission` and its own staff route and query.
- Jobs and gateway webhooks have no `req.user`. Verify the source first and select rows by verified values.
- Only a chat's participants send messages, and only as themselves. Applicants cannot read back their application
  documents (FR-3e, FR-4e).

## Money, quantity, time
- Money is `numeric(14,2)` BDT; quantities `numeric(14,3)`. Keep them as strings in JS and JSON.
- No `parseFloat` or float arithmetic on them. Calculate in SQL.
- The server computes prices, charges and totals. Never accept them from the client except a proposed price (FR-19c).
- Instants are `timestamptz` in UTC, sent as ISO 8601 with `Z`. Clients display Asia/Dhaka.
- `date` columns stay `YYYY-MM-DD` strings (set a pg type parser). "Today" is `dhaka_today()`.

## API
- Base path `/api/v1`. Plural kebab-case nouns: `GET /api/v1/listings/:id`. No verbs except state actions (`POST /orders/:id/accept`).
- JSON fields and query parameters are snake_case.
- Success: `{ "success": true, "message": "...", "payload": ... }` via `successResponse`. 201 on create.
- Error: `{ "success": false, "code": "ORDER_NOT_FOUND", "message": "...", "errors": [{ "field", "message" }] }`.
  `code` is stable so the client can show Bengali or English text.
- Lists are paginated: `page`, `limit` (default 20, max 100). `payload: { items, pagination: { page, limit, total, total_pages } }`.
  Add a unique tie-breaker to ORDER BY. Messages and notifications use a cursor on `id`.
- GET never changes data.

## Errors
- Throw `createHttpError`. Express 5 forwards rejected promises, so no try/catch just to call `next`.
- One error handler, last. For 5xx, log the full error and return a generic message.
- Map pg codes: `23505` 409, `23503` 409, `23514` and `22P02` 422, `42501` 403, `40001` and `40P01` 409.
- A missing row and another user's row are both 404. `validate` returns 422 with field errors. Multer errors return 400 or 413.

## Auth and security
- Access token: JWT, 15 minutes, `Authorization: Bearer`, verified by passport-jwt with pinned `algorithms`, issuer and audience.
- Refresh token: random value, httpOnly + Secure cookie scoped to `/api/v1/auth`, SHA-256 hash in `user_sessions`,
  rotated on each use. Revoke on logout, password reset and ban. Cross-site cookies also need an Origin check.
- Email and reset tokens: random, hashed in `auth_tokens`, expiring, single use. Responses do not reveal whether an email exists.
- bcrypt cost 12; reject passwords over 72 bytes. Google: verify the ID token, require `email_verified`; when linking to
  an unverified password account, clear its password (FR-1g).
- Load role, account status and staff permissions from the database on every request. Do not trust them from the token.
- Guards: `authenticate`, `requireRole`, `requirePermission`, `requireActiveAccount` (FR-2b, FR-2e). Check ownership too (see Authorization and ownership).
- `*_enc` columns: AES-256-GCM with `node:crypto`, random IV per value, key from env. Return only `*_last4`.
  One exception: `POST /api/v1/admin/payout-methods/:id/account-number-accesses` returns the full payout account
  number to staff with the `payouts` permission. It needs a reason, is rate limited, sends `Cache-Control: no-store`
  and writes an audit entry. Never log the number or store it in the audit entry.
- `mobile_number` goes only to admin and logistics responses, and to the user's own `GET`/`PATCH /users/me` (FR-1f). Never in login responses, public profiles or any other user's view.
- Mask phones, links and emails in user free text before storing; log a `masking_events` row and tell the sender (FR-14).
- `helmet`; CORS with an explicit origin list; JSON body size limit; rate limits on login, reset, chat, uploads, reports (FR-40c).
- Payment webhooks: verify with the provider; match reference, amount and currency; apply each event once (FR-24).
- socket.io uses the same authentication and permission checks as HTTP.
- Never log passwords, tokens, cookies, card or account numbers, or message bodies.

## Uploads
- multer `memoryStorage` only, with `fileSize`, `files` and `fields` limits. Never write files to disk.
- Check file signature (magic bytes), not only extension and client MIME. Upload with `resource_type: 'image'` and `allowed_formats`.
- Listing photos are public: apply an incoming transformation that resizes and strips EXIF. GPS and time go in DB columns.
- Verification documents and evidence: `type: 'authenticated'`, served by short-lived signed URL after a permission check (FR-40d).
- Store `storage_key` (public_id), not just a URL.
- Upload, then open the transaction. If it fails, delete every asset that did upload (`Promise.allSettled`).
- Delete replaced assets only after COMMIT, and log failures.

## Config
- `backend/src/config/env.js` loads dotenv, validates every variable at startup and exits on error. Only it reads
  `process.env`.
- No fallback values for secrets or URLs. Keep `backend/.env.example` current, with no real values.

## Operations
- Scheduled jobs (SCHEMA_PLAN §5) live in `backend/src/jobs`, run with `node-cron` inside the server, use `withTx` and
  `FOR UPDATE SKIP LOCKED`, and are safe to run twice.
- `GET /health` (process) and `GET /ready` (database). Graceful shutdown on SIGTERM. No self-ping keep-alive.
- `morgan` for access logs; `combined` format in production.

## Done means
- `node --test --test-concurrency=1`, run from `backend/`, passes, with `supertest`. Tests live in `backend/tests/`.
  One file at a time, because all test files share one database. The `test` script in `backend/package.json` is the same command.
- Tests run on the local database from `TEST_DATABASE_URL` in `backend/.env`, never drop or alter the schema, and remove their own rows. Rows in append-only tables, and rows they reference, cannot be deleted: mark them with a test prefix and leave them.
- While working, run only the test files you add or change. Run the full suite once at the end of the step. If it fails, fix and rerun only the failed files; rerun the full suite only if shared code changed.
- Tests cover: validation, wrong role, another user's record (404), and any concurrency rule touched.
- Code comments in English; explain why, not what.
- Every step also adds its new endpoints to the Postman collection in `backend/postman/`.
