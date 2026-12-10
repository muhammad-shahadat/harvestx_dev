# Review of `old_backend`

`old_backend` is an e-commerce shop API (products, categories, guest orders) on Express 5, ESM and raw `pg`. It is useful as a style reference, not as a base for HarvestX.

**Several things listed for review do not exist in it.** There is no authentication of any kind (admin routes are open), no `express-validator` use, no validator folder, no model layer, and no `bcrypt` use. `jsonwebtoken`, `passport`, `passport-jwt` and `nodemailer` are installed but never imported. Those rows are marked "change" because the convention is missing.

**Fix first if this old API is still deployed:**
1. Anyone can create, edit and delete products and read every customer's orders.
2. Order `total` and item `price` are taken from the client ([orderController.js](old_backend/src/controllers/orderController.js#L11-L25)).
3. Database TLS does not verify the certificate ([db.js](old_backend/config/db.js#L10-L13)).

## Verdicts

"Keep" means the idea carries over. Details are in [CLAUDE.md](CLAUDE.md).

| Convention | Verdict (keep or change) | Why | Replacement |
|---|---|---|---|
| ESM (`"type": "module"`), Express 5 | keep | Current and consistent. | Add `engines` for Node 20+. |
| `package.json` scripts and metadata | change | `test` only fails; no `engines`; empty description. | `start`, `dev`, `test` (`node --test`). |
| Raw SQL with `pg`, no ORM | keep | Fits the schema's locks and views. The API does not use RLS. | |
| Folder layout | change | `config/` sits outside `src/`; `helper/` and `middleware/` are mixed in purpose; no models, validators or services. | One `src/` tree with `config, routes, controllers, services, models, validators, middlewares, utils, jobs`. |
| "MVC" without models | change | SQL lives in controllers; [productController.js](old_backend/src/controllers/productController.js) is about 1,300 lines. | Models hold all SQL and take a `client`. |
| File naming (`productRoute.js`, `productController.js`) | keep | Clear and consistent. | Same pattern for `Model`, `Service`, `Validator`. |
| `handleX` handler names | keep | Easy to find. | |
| JSON field naming | change | snake_case products, camelCase categories (`categoryName`, `parentId`) and pagination. | snake_case everywhere in the API. |
| `app.js` separate from `index.js` | keep | Lets tests import the app without listening. | `src/app.js`, `src/server.js`. |
| One router file per resource | keep | Simple. | |
| Route paths (`/api/products`, `/:slug/basic-info`) | change | No version; ids and slugs are mixed on the same resource. | `/api/v1`, plural nouns, ids. |
| Controller does validation, SQL, uploads and response | change | Hard to test; rules are repeated. | Thin controller; model and service layers. |
| Validation by hand in controllers | change | Partial and inconsistent. `JSON.parse` of `variants` is unguarded (500 on bad input); no type or length checks. `express-validator` is installed, unused. | Validator chains, a `validate` middleware (422), and `matchedData` only. |
| Client-supplied price and total | change | Anyone can order at any price. | Server computes all money from the database. |
| JWT auth middleware | change | Missing. Every route is public. | passport-jwt access token, rotating refresh token in `user_sessions`, role and permission guards, ownership checks. |
| bcrypt | change | Installed, never used. | bcrypt cost 12, 72-byte password limit. |
| `http-errors` | keep | Clean way to carry status codes. | Add stable `code` values. |
| Central error handler | keep | One exit for errors is right. | |
| Error handler content | change | Returns `error.message` for 500s (leaks SQL and internals) and does not log centrally ([app.js](old_backend/src/app.js#L57-L62)). | Log full error; generic 5xx text. |
| `try/catch` + `next(error)` in every handler | change | Express 5 already forwards rejected promises. | Throw; catch only to translate or clean up. |
| pg error codes mapped per controller | change | Only some codes in some handlers. | One mapping in the error handler. |
| 404 catch-all | keep | Needed. | Message "Route not found" (now says "bad request!"). |
| `successResponse` / `errorResponse` envelope | keep | Consistent `{success, message, payload}`. | Move to `utils/`; errors add `code` and `errors`. |
| Response content | change | `SELECT *` and `RETURNING *` expose every column; empty list answers "category not found". | List columns; honest messages. |
| Pagination | change | No maximum `limit` on products and orders; bad input gives `NaN`; shape differs per endpoint; page past the end is a 404. | Validated `page`/`limit` (max 100), one shape, empty list for a page past the end. |
| Parameterized queries | keep | Values are bound with `$n`; sort is chosen from fixed strings. | Also escape LIKE wildcards. |
| Hand-built `$n` index counters | change | Easy to get wrong. | `values.push(v)` then `$${values.length}`. |
| Single shared `pg` Pool | keep | Correct. | Not exported; used only by `withTx`. |
| Pool settings | change | `rejectUnauthorized: false`; no `error` listener (an idle-client error can crash the process); `maxLifetimeSeconds: false` where a number is expected; 2 s connect timeout is tight for a database that sleeps. | Verified TLS, `pool.on('error')`, sensible timeouts. |
| Manual BEGIN/COMMIT per handler | change | Repeated; `ROLLBACK` runs even before BEGIN; some validation happens after BEGIN. The API does not use RLS, so the helper sets no user context. | `withTx(fn)`. |
| `Promise.all` of queries on one client | change | One connection runs one query at a time; deprecated in `pg`, and errors become hard to reason about. | `await` in sequence, or one set-based statement. |
| Check then write without locks | change | Delete and status checks can race ([orderController.js](old_backend/src/controllers/orderController.js#L498-L538)). | `FOR UPDATE` or conditional `UPDATE`. |
| Conditional stock decrement (`quantity >= $1`) | keep | Prevents overselling atomically. | Same pattern for reservations (FR-20f). |
| `pool.query` for several related reads or counts | change | Extra connections, inconsistent snapshots. (The API does not use RLS.) | One `withTx`; combine counts in one query. |
| GET increments `view_count` | change | Reads should not write; errors are swallowed. | No writes on GET. |
| multer memory storage | keep | Required: nothing on disk. | Add `files` and `fields` limits. |
| File size and type limits in config | keep | Right idea. | HarvestX limits come from business settings (FR-10a), with a hard cap in multer. |
| File filter (extension + `image/` prefix) | change | Both are client-controlled; accepts SVG MIME with a renamed extension. | Check magic bytes; Cloudinary `allowed_formats`. |
| Upload routes without auth or rate limit | change | Anyone can fill memory and Cloudinary storage. | Authenticate and rate limit before multer. |
| Cloudinary `upload_stream` from buffer, in a helper | keep | Efficient and isolated. | |
| Cloudinary upload options | change | `resource_type: 'auto'` accepts any file; everything public; EXIF/GPS kept; upload failure returned as 400. | `'image'`, authenticated type for documents, strip EXIF, 502 on provider failure. |
| `cloudinary.config()` from env | change | Works through `CLOUDINARY_URL`, but nothing checks it is set. | Configure from validated env. |
| Store `public_id` with URL | keep | Needed to delete assets. | Column is `storage_key`. |
| Delete uploads when the DB write fails | keep | Avoids orphans. | |
| Upload cleanup details | change | In create, a failed upload stops the loop before later successful ones are recorded, so they are orphaned. Product delete leaves all its assets. | Record every success first; delete on failure and on removal. |
| Uploads inside an open transaction | change | Holds locks and a connection during slow network calls. | Upload first, then transaction. |
| Delete old assets after COMMIT | keep | Never lose a file the database still references. | Use `allSettled` and log failures. |
| `dotenv` | keep | Fine. | |
| `process.env` read anywhere, with defaults | change | No validation; a missing value fails late or falls back to localhost. | `config/env.js`, fail at startup, `.env.example`. |
| `.env` in `.gitignore` | keep | Correct. | |
| CORS with explicit origin and credentials | keep | Not a wildcard. | Origin list from validated env, no fallback. |
| Middleware set | change | No `helmet`, rate limiting or explicit body limit; unneeded `urlencoded` extended parser; cookie parser reads nothing. | `helmet`, `express-rate-limit`, `express.json` with limit. |
| Logging (`morgan('dev')`, `console.*`) | change | Development format in production; no request context. | morgan `combined`; log errors with a request id; no PII. |
| `/health` route | keep | Useful. | Add `/ready` that checks the database. |
| Verify database before listening | keep | Fails fast. | |
| Process lifecycle | change | No SIGTERM or unhandled-rejection handling. | Graceful shutdown: server, then pools. |
| Self-ping keep-alive | change | A hosting-tier workaround inside the app; hides sleep settings; default port differs from the server's. | Remove. Use an always-on plan or external uptime monitor. |
| Money handling | change | `parseFloat` / `Number` on prices and totals. | Strings in JS; arithmetic in SQL. |
| `timestamptz` columns, Dhaka-aware charts | change | Column type is right, but the chart query mixes `CURRENT_DATE` with `AT TIME ZONE` and groups UTC instants against local days. | Group by `(created_at AT TIME ZONE 'Asia/Dhaka')::date`. |
| Schema as one SQL file in the app | change | References tables that are commented out, so it cannot run on an empty database. | The root `schema*.sql` and `seed.sql`; new numbered migrations after first deployment. |
| Check constraints in the database | keep | Last line of defence. | The HarvestX schema already does this. |
| Comments | change | Mixed Bengali, English and emoji; many restate the code. | Short English comments explaining why. |
| Tests and README | change | No tests; README is empty. | `node:test` + `supertest` against real PostgreSQL; README with setup steps. |

## Check before building

These come from reading the SQL. None has been run against a database.

1. **The API is the only access control.** Row-level security is disabled; the policies in [schema_extras.sql](schema_extras.sql) are kept but filter nothing. Express middleware checks role and permission, and every model query on user-owned data filters by the owner id from `req.user`.
2. **Ownership tests are required.** A missed filter now exposes other users' rows, so every such endpoint needs a test that a different user gets 404.
3. **Rules the policies used to enforce must be in code.** Only participants send messages, as themselves. Applicants cannot read back their application documents. Buyers do not see `settlements`. The database grants allow `UPDATE` on `messages`, so no model may expose it.
4. **The login role still matters.** Use a non-owner, non-superuser login that is a member of `harvestx_app`, so append-only tables and limited `DELETE` stay protected. A hosted default role (Neon's owner role, for example) is not suitable.
5. **Existing database.** Run [schema_patch.sql](schema_patch.sql) once, as the owner. It disables row-level security, updates `live_listings`, and grants `DELETE` on `crop_aliases` and `auth_tokens` to `harvestx_app`.
6. **Still open:** upazila seed data and policy texts, backups (FR-40e), and orders of a withdrawn farmer ([API_PLAN.md](API_PLAN.md) section 18). The payment gateway and AI image check start as stubs until a provider is chosen.
