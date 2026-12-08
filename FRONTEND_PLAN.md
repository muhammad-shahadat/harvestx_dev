# HarvestX Frontend Plan

Every screen, the endpoints it calls, and the build order. Sources: `SRS.md`, `API_PLAN.md`, the backend code and the
Postman collection. Where this plan and the backend disagree, the backend wins: report the difference.

Rules for code are in `frontend/CLAUDE.md`; the look is in `frontend/DESIGN.md`; backend facts already read are in
`frontend/API_NOTES.md`. Each step below is copied into `plan_steps/fe-step-XX.md` (with a fixed header), so Claude
Code reads one step file, not this whole plan. This file is the single source: change a step here, then regenerate its
file.

## 0. How to read this

- Paths in the step tables are frontend routes. Endpoints are written `METHOD /path` as in `API_PLAN.md`, under
  `/api/v1`.
- **Who**: `Public` (no login), `Any` (logged in), `GU` (general user), `Farmer`, `Buyer`, `Party` (the order's buyer
  or farmer), `Admin(p)` (admin with permission `p`), `Staff(logistics)` (admin or logistics operator with the
  `logistics` permission). Role values in code come from `ROLES` (`general_user`, `farmer`, `buyer`, `admin`,
  `logistics_operator`); `logistics` is a permission, not a role.
- Nearly every API endpoint needs a login, browsing included. Only the landing page and the auth pages are public.

## 1. Users and home pages

| Role | After login goes to | Main jobs |
|---|---|---|
| General user | `/home` | Browse, apply to become a farmer or buyer, follow the application |
| Farmer | `/farmer` | Listings, orders to accept, pickup preparation, offers on demand requests, payouts |
| Buyer | `/buyer` | Browse, chat, order, pay, receive, complain, demand requests |
| Admin | `/admin` | Sections by permission: approvals, moderation, reports, refunds, payouts, prices, master data, settings, reconciliation, users, audit, logistics |
| Logistics operator | `/logistics` | Delivery plans, runs, pickups, shipments, proof of receipt |

An admin with the `logistics` permission sees a "Logistics" group in the admin sidebar that opens the same
`/logistics` pages. `/home` is for general users only (the server refuses `GET /dashboards/general` for every other
role): any other role that opens `/home` is redirected to its own home.

## 2. Architecture

- One React app, routes guarded by `RequireAuth`, `RequireRole(roles)` and `RequirePermission(perm)`. Roles and
  permissions are compared through `ROLES` and `PERMISSIONS` in `lib/constants.js` (backend values).
- `authStore` (zustand): `accessToken`, `user` (from `GET /users/me`: role, status, permissions, profile),
  `status` (`loading`, `authenticated`, `anonymous`, `unreachable`). Not persisted.
- Startup: `POST /auth/refresh` → on 200 keep the token, then `GET /users/me` (the refresh payload has no permissions
  or profiles) → route by role. While this runs, a full-page spinner with the logo. A 401 from refresh means
  anonymous. A network error or 5xx at startup does not log anyone out: status `unreachable`, a "cannot reach the
  server" screen with a Retry button.
- Refresh rule (API client): refresh only for 401 with code `UNAUTHENTICATED` on a URL not under `/auth/`; one shared
  refresh for parallel requests; retry the request once; a refresh that answers 401 clears the session and goes to
  `/login`; a refresh that fails on the network keeps the session.
- Multi-tab: logout (and a session that ended) is broadcast to the other tabs (BroadcastChannel, with a `storage`
  event on a timestamp key as fallback); they clear the store and the query cache and go to `/login`. Two tabs
  refreshing at once is safe (the server accepts the same cookie twice for 10 s).
- `uiStore` (zustand): language, theme, sidebar open. Theme is saved in localStorage only, never sent to the backend. Language is saved in localStorage and, when logged in, sent with
  `PATCH /users/me` (`preferred_language`); after login the server value wins.
- Server data only in React Query, never copied into zustand.
- Socket (`lib/socket.js`): `io(VITE_SOCKET_URL or same origin, { auth: (cb) => cb({ token }) })` with the current
  token on every (re)connect, never in the query string. The server closes the socket when the access token expires,
  so on `disconnect` and on `connect_error` with `UNAUTHENTICATED` the client runs the shared refresh and then
  reconnects. In production the socket points at the API origin (a bare `io()` would hit the static site).
  Disconnects on logout. Events: `message.created` → update the chat queries; `notification.created` → invalidate
  `['notifications']` and show a toast.
- Payments: `POST /orders/:id/payments` returns an absolute `redirect_url`
  (`${APP_URL}/payments/fake/<merchant_ref>`). If its origin equals the app's origin, navigate by path; otherwise
  `location.assign`. The route is `/payments/fake/:merchantRef`. After start-payment the checkout page saves
  `{ merchant_ref, amount, currency, order_id, order_number }` in `sessionStorage` for that page (not secret); the page
  works without it. The page looks like a normal secure payment page ("HarvestX Secure Payment") with generic wallet
  and card choices, no real provider's name or logo, and no text that calls it a test. When a real gateway replaces it,
  the start-payment response still decides where to go, so the checkout does not change.
- Development: Vite dev server on 5173 proxies `/api` and `/socket.io` to `http://localhost:3000`, so cookies are
  same-origin. The backend's `CORS_ORIGINS` and `APP_URL` must both be `http://localhost:5173`. The refresh cookie is
  always `Secure`: use Chrome, Edge or Firefox in development (Safari refuses it on plain `http://localhost`).
- Deployment is open: see section 8.

## 3. Route map

| Route | Who | Step |
|---|---|---|
| `/` | Public (logged in → home by role) | 4 |
| `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` | Public | 4 |
| `/home` | GU only (other roles are redirected to their home) | 5 |
| `/account`, `/account/addresses`, `/account/suspended` | Any | 5 |
| `/account/blocks`, `/account/reports` | Any | 11 |
| `/notifications` | Any | 5 |
| `/apply`, `/apply/farmer`, `/apply/buyer`, `/applications` | GU (and Any for history) | 5 |
| `/policies`, `/policies/:kind/:version` | Any | 5 |
| `/admin/applications`, `/admin/applications/:id` | Admin(approvals) | 6 |
| `/browse`, `/browse/upazila/:id`, `/listings/:id` | Any | 7 |
| `/prices`, `/prices/:cropId` | Any | 7 |
| `/farmer/listings`, `/farmer/listings/:id` | Farmer | 8 |
| `/farmer/listings/new` | Farmer | 9 |
| `/farmer/listings/:id/edit` | Farmer | 10 |
| `/chats`, `/chats/:id` | Buyer, Farmer | 11 |
| `/orders`, `/orders/new` | Buyer, Farmer (`/orders/new`: Buyer) | 12 |
| `/orders/:id` | Buyer, Farmer | 13 (sections added in 14, 16 to 19) |
| `/orders/:id/checkout`, `/payments/fake/:merchantRef`, `/payments/result` | Buyer | 15 |
| `/orders/:id/complaint`, `/complaints`, `/complaints/:id` | Buyer, Farmer | 19 |
| `/farmer`, `/farmer/payouts`, `/farmer/payout-method` | Farmer | 20 |
| `/buyer`, `/buyer/demand-requests`, `/buyer/demand-requests/new`, `/buyer/demand-requests/:id` | Buyer | 21 |
| `/farmer/demand-board`, `/farmer/demand-board/:id`, `/farmer/offers` | Farmer | 21 |
| `/support`, `/support/new`, `/support/:id` | Any | 22 |
| `/admin`, `/admin/users...`, `/admin/staff`, `/admin/audit` | Admin(p) | 23 |
| `/admin/listings...`, `/admin/flagged-images`, `/admin/reports...`, `/admin/masking-events`, `/admin/demand` | Admin(p) | 24 |
| `/admin/crops`, `units`, `locations`, `markets`, `settings`, `policies`, `promotions`, `price-entries`, `coverage`, `aggregation` | Admin(p) | 25 |
| `/admin/orders...`, `/admin/cancellation-requests`, `/admin/refunds`, `/admin/late-payments`, `/admin/complaints` | Admin(p) | 26 |
| `/admin/payout-methods`, `settlements`, `payouts`, `reconciliation`, `reports-export`, `support` | Admin(p) | 27 |
| `/logistics/...` | Staff(logistics) | 28 |
| `*` | Not found page | 3 |

Until FE-Step 20 and 21 build the farmer and buyer homes, `/farmer` redirects to `/farmer/listings` and `/buyer` to
`/browse`; until FE-Step 23 builds the admin dashboard, `/admin` redirects to `/admin/applications` (all three set in
FE-Step 6, replaced later).

## 4. Charts

Charts use shadcn `chart` (Recharts), only with numbers the server sends. The dashboards return counts and short
lists, so charts show breakdowns of those counts: listings, orders, offers, demand requests, shipments, runs and
payments by status; payout amount per status; admin queue sizes; aggregation pools by status. Time series (income per
month, sales per day) do not exist in any dashboard payload: they are listed in "Backend gaps (later)" and not built.
Admin money reports use the JSON form of the `/admin/reports-export/...` endpoints, where the server already gives the
rows; the client may group rows by date for a chart but shows totals only as the server sends them.

## 5. Decisions

1. JavaScript, not TypeScript, to match the backend.
2. Light and dark themes (`light`, `dark`, `system`; default `system`), chosen with `ThemeToggle`, kept in `uiStore` and saved in localStorage only (no backend). Blue brand, slate neutrals, Tailwind palette variables only.
3. Bengali is the default; English via the switch. Both languages are complete in every step.
4. No favourites or wishlists: the backend has none. Optimistic UI only where `frontend/CLAUDE.md` lists it.
5. Admin and logistics share `StaffLayout`; pages are lazy-loaded so buyers and farmers never download them.
6. The app's own payment page stays until a real gateway is connected; the switch is the start-payment response, so
   the pages do not change when it is replaced.
7. No offline mode. Slow networks are handled with compressed images, paging, skeletons and retries.
8. Where the backend cannot filter or count something a tab or card would need, the screen is built with what exists
   and the gap goes to "Backend gaps (later)". The backend is not changed.
9. Deployment layout is not decided yet (section 8).

---

## 6. Build steps

Each step ends with the "Done means" list in `frontend/CLAUDE.md`. "Check by hand" is what I test in the browser.

### FE-Step 1: Project setup, theme, i18n, formatters

DESIGN.md sections to read: 1 to 4 and 7.

Build:
- `frontend/` with Vite (React, JavaScript), path alias `@/` → `src/`, ESLint, Prettier, Vitest with jsdom and
  Testing Library, MSW set up in `src/test/setup.js`. Scripts: `dev`, `build`, `preview`, `lint`, `test`.
- Tailwind v4 (`@tailwindcss/vite`) and shadcn/ui init (JavaScript, `src/components/ui`). Theme tokens, radius and
  font from `DESIGN.md` sections 1 to 3 in `src/index.css`. Hind Siliguri via `@fontsource/hind-siliguri`.
- Add these shadcn components: button, input, label, textarea, select, checkbox, radio-group, switch, form (or field),
  card, badge, dialog, alert-dialog, sheet, dropdown-menu, tabs, table, skeleton, sonner, tooltip, popover, calendar,
  command, avatar, separator, scroll-area, progress, alert, breadcrumb, sidebar, accordion, toggle-group, carousel,
  chart. Add badge variants `success`, `warning`, `info`, `neutral`, `danger`, `progress`.
- `vite.config.js`: proxy `/api` and `/socket.io` to `http://localhost:3000` (ws on for socket). `.env.example` with
  `VITE_API_URL=` (empty in development), `VITE_SOCKET_URL=` (empty = same origin) and `VITE_GOOGLE_CLIENT_ID=`.
- `src/i18n`: i18next with `bn.json` (default) and `en.json`; key groups `common`, `nav`, `status`, `errors`,
  `notifications`, `validation`, plus one per module as steps add them. Fill `status.*` for every value in
  `DESIGN.md` section 7.
- `src/lib/format.js`: `formatMoney(str, lang)`, `formatQuantity(str, unit, lang)`, `formatPricePerUnit`,
  `formatDateTime(iso, lang)`, `formatDate(yyyyMmDd, lang)`, `formatRelative(iso, lang)`, `dhakaToday()`,
  `pickName(obj, lang)` (uses `name_bn`/`name_en`, falls back to the other), `toLocaleDigits`.
  Money: `Intl.NumberFormat` with `bn-BD` or `en-BD`, currency BDT, formatting the string directly so no float error.
- Dev-only page `/dev/ui` (only when `import.meta.env.DEV`) showing the colours, type scale, buttons, badges for every
  status, inputs and skeletons, so the design can be checked at a glance.
- Do not open any `.env` file. Tell me in the report what to set in `backend/.env` for local use: `CORS_ORIGINS` and
  `APP_URL` both `http://localhost:5173` (variable names are read from `backend/src/config/env.js`), and that
  development must use Chrome, Edge or Firefox because the refresh cookie is always `Secure`.

Tests: every formatter, both languages: `"1250.5"` → `৳১,২৫০.৫০` and `৳1,250.50`; `"0.10"`; large values; a UTC
instant shown in Dhaka time across midnight; `dhakaToday()` at 23:30 UTC; `pickName` fallback.

Check by hand: `/dev/ui` at 360 px and desktop, Bengali and English.

### FE-Step 2: API client, auth store, query client, socket base

DESIGN.md sections to read: none (no screens in this step).

Build:
- `lib/constants.js`: `ROLES` (`general_user`, `farmer`, `buyer`, `admin`, `logistics_operator`) and `PERMISSIONS`
  (`approvals`, `listing_moderation`, `reports`, `refunds`, `payouts`, `price_entries`, `master_data`, `settings`,
  `reconciliation`, `logistics`, `user_management`, `audit_view`), values exactly as in `backend/src/config/staff.js`.
- `lib/api.js`: axios instance (`baseURL` from `VITE_API_URL` or `/api/v1`, `withCredentials: true`, timeout 20 s).
  Request interceptor adds `Authorization: Bearer <token>`. Response interceptor unwraps `payload` and turns errors
  into `ApiError` (`lib/errors.js`; a network failure or timeout is an `ApiError` with `status: 0` and code
  `NETWORK_ERROR`). Refresh rule: only when `status === 401` and `code === 'UNAUTHENTICATED'` and the request URL is
  not under `/auth/`: run one shared `POST /auth/refresh` (a bare axios call, so it cannot recurse), store the new
  token, retry the request once. A refresh that answers 401 clears the session and goes to `/login`; a refresh that
  fails on the network or with 5xx rejects the original request and keeps the session. Upload helper with
  `onUploadProgress`. Blob helper for downloads. Export `refreshSession()` for the socket and the bootstrap.
- `lib/queryClient.js`: defaults from `frontend/CLAUDE.md` (no retry on 4xx, at most 2 on network and 5xx, no
  mutation retry, `staleTime` 30 s, refetch on window focus).
- `stores/authStore.js` (status `loading`, `authenticated`, `anonymous`, `unreachable`), `stores/uiStore.js` as in
  section 2. `features/auth/api.js`: `useMe()`, `bootstrapSession()` (refresh → `GET /users/me`; 401 → anonymous;
  network error or 5xx → `unreachable` without touching a stored session; a Retry action runs it again).
- Multi-tab logout in `lib/sessionChannel.js`: `broadcastLogout()` and a listener that clears the store, the query
  cache and the socket and goes to `/login`. BroadcastChannel first; where it is missing, a `storage` event on a key
  that holds only a timestamp.
- `lib/socket.js`: `auth` as a callback that returns the current token each time; connect after login to
  `VITE_SOCKET_URL` or the same origin; on `disconnect` and on `connect_error` with `err.data.code ===
  'UNAUTHENTICATED'` run `refreshSession()` and then reconnect; disconnect on logout; listeners are added in later
  steps. If refresh fails with 401, stay disconnected (the session is over).
- `lib/errors.js`: `getErrorMessage(err, t)`: `errors.<code>` key, else server message, else a generic one;
  `applyFieldErrors(err, setError)` for react-hook-form (`errors[].field`); `errorScreen(err)` returns which screen or
  reaction applies, by code then status, following the table "Error codes and what the screen does" in
  `frontend/CLAUDE.md`. Add an `errors.<CODE>` text, Bengali and English, for every code in that table, plus
  `NETWORK_ERROR` and a generic fallback.
- Write the login and refresh payload, the error body and the two list shapes as JSDoc at the top of `lib/api.js`
  (copy from `frontend/API_NOTES.md`; check the controller if anything looks different and tell me).

Endpoints: `POST /auth/refresh`, `GET /users/me`.

Tests (MSW): payload unwrapped; error shape becomes `ApiError`; two parallel `UNAUTHENTICATED` 401s cause one refresh
and both retry; a 401 `INVALID_CREDENTIALS` from `/auth/login` does not refresh; a 401 `INVALID_REFRESH_TOKEN` from
refresh clears the store once without a loop; a network error during refresh keeps the session; bootstrap with a
network error ends as `unreachable` and clears nothing; socket `auth` callback returns the newest token; a logout
broadcast clears another tab's store (mock the channel); 422 field errors map onto a form; no retry on 404;
`errorScreen` returns the right result for every row of the table.

### FE-Step 3: Layouts, guards, shared components

DESIGN.md sections to read: 3, 5, 6, 8 and 10.

Build:
- Guards in `routes/`, using `ROLES` and `PERMISSIONS`: `RequireAuth` (spinner while `loading`, `ServerUnreachableState`
  when `unreachable`, `/login?next=` when anonymous), `RequireRole`, `RequirePermission` (shows `ForbiddenState`),
  `RedirectByRole` for `/` and for roles sent to the wrong page (`general_user` → `/home`, `farmer` → `/farmer`,
  `buyer` → `/buyer`, `admin` → `/admin`, `logistics_operator` → `/logistics`).
- Router with lazy routes per module, `NotFoundPage`, error boundary page.
- `PublicLayout`, `AppLayout` (top bar, bottom tabs on mobile, sidebar from `lg`, tabs per role from `DESIGN.md`
  section 8), `StaffLayout` (shadcn sidebar; items filtered by permission; groups Overview, People, Listings,
  Communication, Orders and money, Catalogue and settings, Logistics). `TopProgressBar` and `Toaster` in all layouts.
  `SuspendedBanner` in `AppLayout` when `user.account_status` is `suspended`. `ThemeToggle` (already built, in `components/common`) goes in the top bar of `AppLayout` and `StaffLayout`, next to `LanguageSwitch`.
- Every shared component in `DESIGN.md` section 5, except `ThemeToggle` (already built), `NotificationBell` (step 5), `FileUploader` (step 5) and
  `PhotoGallery` (step 7). Add them to `/dev/ui`. `FileUploader` and `PhotoGallery` get limits and data as props.
- `LanguageSwitch` saves to `uiStore` and, when logged in, calls `PATCH /users/me` with `preferred_language`.

Endpoints: `PATCH /users/me`.

Tests: guards redirect correctly for anonymous, wrong role, missing permission; `RedirectByRole` returns the right path
for each of the five roles; `DataTable` turns into cards below `md` (render test with a mocked `matchMedia`);
`Pagination` writes `page` to the URL; `ConfirmDialog` requires the reason when set.

### FE-Step 4: Landing and authentication

DESIGN.md sections to read: 3, 6 and 9.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/` | Public | — | Landing: what HarvestX is (farmers sell by district, buyers order in bulk, delivery handled), three steps, two calls to action (register as farmer / as buyer both go to `/register`), language switch. Logged-in users are redirected home. |
| `/register` | Public | `POST /auth/register` | Name, email, mobile, password (strength hint), confirm; agree to terms checkbox. Success screen always says "check your email" (the server gives the same answer for existing emails). |
| `/verify-email?token=` | Public | `POST /auth/verify-email`, `POST /auth/verify-email/resend` | Auto-submits the token; success → login button; expired → resend form. |
| `/login` | Public | `POST /auth/login`, `POST /auth/google` | Email and password with spinner button; Google button (`@react-oauth/google`, ID token sent to the server); "forgot password" link; messages by code: `INVALID_CREDENTIALS`, `EMAIL_NOT_VERIFIED` (with resend), `ACCOUNT_BANNED`, `ACCOUNT_DEACTIVATED`, `GOOGLE_ACCOUNT_MISMATCH`, `RATE_LIMITED`; after login call `GET /users/me`, then go to `next` or home by role. |
| `/forgot-password` | Public | `POST /auth/forgot-password` | Same success text for every email. |
| `/reset-password?token=` | Public | `POST /auth/reset-password` | New password twice; success → login (all sessions were revoked). |
| avatar menu → Log out | Any | `POST /auth/logout` | Clear store, disconnect socket, clear query cache, broadcast to the other tabs, go to `/login`. |

Tests: login form validation and the server message for each login error code; register success screen; `next`
redirect after login; logout clears the query cache and broadcasts.

Check by hand (local): register → email link → verify → login → refresh the browser (still logged in) → log out; log
out in one tab and see the second tab go to `/login`. Testing on a deployed site waits for my deployment decision
(section 8): first test there is log in, reload, still logged in.

### FE-Step 5: Account, notifications, applications, policies

DESIGN.md sections to read: 5, 6 and 9.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/home` | GU only | `GET /dashboards/general` | Other roles are redirected to their home. Welcome, application status card (none / pending / correction requested / rejected with reason), "Browse crops" and "Apply" buttons. |
| `/account` | Any | `GET /users/me`, `PATCH /users/me` | Profile form (name, mobile, language); role and status shown read-only; links to addresses, blocks, reports, applications, support, policies, log out. |
| `/account/suspended` | Any | `GET /users/me` | Explains a suspended account (you can look but not order, sell or chat); reason when known; support link appears when FE-Step 22 exists. Linked from `SuspendedBanner`. |
| `/account/addresses` | Any | `GET /users/me/addresses`, `POST /users/me/addresses`, `PATCH /users/me/addresses/:id`, `POST /users/me/addresses/:id/archive`, `GET /districts`, `GET /districts/:id/upazilas` | Cards with default badge; add and edit in a sheet with `LocationPicker`; archive with confirm. |
| `/notifications` | Any | `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all` | Cursor list ("Load more"), unread dot, text from the notification text map (below), click → mark read (optimistic) → go to the linked record. |
| top bar | Any | same | `NotificationBell` with the unread count; opens a sheet with the latest 10. Socket `notification.created` invalidates it and shows a toast. A notification of type `application.*` also refetches `GET /users/me` (the role may have changed). |
| `/apply` | GU | `GET /applications/me` | Choose farmer or buyer; shows the latest application if any. |
| `/apply/farmer` | GU | `POST /applications/farmer`, `GET /districts`, `GET /districts/:id/upazilas` | Stepper: personal and farm details → location → farmer card photos (front, back) with `FileUploader` → review and submit (multipart). Card number shown masked while typing is not needed; never echoed back. |
| `/apply/buyer` | GU | `POST /applications/buyer` | Business name, type, location, optional documents. |
| `/applications` | Any | `GET /applications/me` | History with status badge and reason; "Fix and resubmit" when correction is requested (opens the form prefilled from the latest row, minus documents). |
| `/policies` | Any | `GET /policies`, `GET /policies/:kind/:version` | Cancellation, adjustment and settlement texts in the current language, with version and date. |

Also build `FileUploader` (step 3 list) here: drag or pick, `capture="environment"` option, client type and size
checks, progress bar per file, retry, remove. Types, max size and max count come in as props. For applications use
jpeg, png, webp and 5 MB (the application files are `farmer_card_front` (required), `farmer_card_back`,
`trade_license`, `other`); `GET /listing-upload-rules` is for farmers only and is used in FE-Step 9. The server
checks the real limit; show its message.

Field names for the applications come from `backend/src/validators` for applications; follow them exactly. Approval
happens in FE-Step 6 (or Postman).

Notification text map (`notifications.<type>` in both languages, built here): one text for every type listed in
`frontend/API_NOTES.md` section 7, written from the `params` (money with `Money`, dates with `DateTime`, order number
as text, `reason` appended when present). A table-driven `notificationLink(n)` maps `entity_type` to a route (`order`
→ `/orders/:id`, `complaint` → `/complaints/:id`, `conversation` → `/chats/:id`, `role_application` →
`/applications`, `support_request` → `/support/:id`, `listing` → `/farmer/listings/:id`, `demand_offer` and
`demand_request` by role, `payout` → `/farmer/payouts`, `report` → `/account/reports`); an unknown `entity_type` goes
to `/notifications`; routes not built yet fall back to `/notifications` until their step exists. Unknown `type`: a
fallback text ("You have a new update") with the same link rule, never an empty row and never the raw code. Before
writing the map, grep `notifyUser|notifyStaff` in `backend/src` once to confirm the types and extras that
`API_NOTES.md` marks "NOT confirmed" (shipment, settlement, verification, account, listing), and list in the report
anything you could not confirm.

Tests: address form schema; application form step validation; notification click marks read and navigates; every
type in the map has a Bengali and an English text; an unknown type shows the fallback; `FileUploader` refuses a wrong
type and shows progress; `/home` redirects a farmer.

### FE-Step 6: Admin applications (approval)

DESIGN.md sections to read: 5, 6 and 7.

Built here, early, so that farmer and buyer flows can be tested through the UI instead of Postman. Needs `StaffLayout`
and guards from step 3. The sidebar shows only the item built so far; later steps add theirs.

Screens (in `StaffLayout`):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/admin/applications` | Admin(approvals) | `GET /admin/applications` | Queue, filters status and kind. |
| `/admin/applications/:id` | Admin(approvals) | `GET /admin/applications/:id`, `GET /admin/applications/:id/documents/:attachment_id`, `POST /admin/applications/:id/approve`, `POST /admin/applications/:id/reject`, `POST /admin/applications/:id/request-correction` | Details, mobile, documents opened through short-lived links (never cached); approve (confirm), reject and request correction (`ReasonDialog`). |

Also set the temporary redirects from section 3: `/admin` → `/admin/applications`, `/farmer` → `/farmer/listings`,
`/buyer` → `/browse`.

Tests: approve and reject buttons disabled while pending; reason required for reject and request correction; document
links are fetched on click, not stored in the query cache.

Check by hand: apply as a farmer (step 5) → approve here → the farmer sees the role change (the `application.approved`
notification or a reload) and lands on `/farmer/listings`; the same for a buyer landing on `/browse`.

### FE-Step 7: Browse, listing page, prices

DESIGN.md sections to read: 5, 6 and 10.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/browse` | Any | `GET /listings`, `GET /districts`, `GET /districts/:id/upazilas`, `GET /crops` | Search box (`q`), filters district, upazila, crop; card grid (photo 4:3, crop name, variety, `PricePerUnit` or "price on request", quantity available, upazila and district, verified badge). Skeleton grid while loading. Filters and page in the URL. Mobile: filters in a sheet. |
| `/browse/upazila/:id` | Any | `GET /upazilas/:id/listings`, `GET /upazilas/:id/retail-prices` | Listings grid plus a "Market prices" side panel (below on mobile) built from `RetailPrice` chips; empty → "No recent price information". |
| `/listings/:id` | Any | `GET /listings/:id`, `GET /listings/:id/aggregation`, `GET /listings/:id/delivery-check`, `GET /users/me/addresses`, `POST /reports` | `PhotoGallery`, crop, variety, grade (labelled as the farmer's), price, minimum order, harvest date, packaging, location (no contact details), farmer public name and verified badge. Buyer action panel: address select + delivery check result (fee guide or "not delivered here yet"), aggregation progress bar when a threshold exists ("450 / 500 kg"), buttons "Chat with farmer" (FE-Step 11) and "Order" (FE-Step 12), shown disabled with "coming soon" text until those steps exist. General users see the apply hint from `allowed_actions`. "Report listing" in the overflow menu. |
| `/prices` | Any | `GET /price-gaps` | Per crop: farm-gate, Dhaka retail and HarvestX median per kg, each labelled with source and date; estimates marked. |
| `/prices/:cropId` | Any | `GET /crops/:id/price-gap` | Same for one crop, with a quantity input (`quantity_kg`) showing the server's earnings estimate and assumptions; missing inputs → "No recent data". A bar chart compares the three per-kg prices. |

Also build `PhotoGallery` and the generic `ReportDialog` (target type + id, reason; `POST /reports`) used again in
later steps.

Tests: filters write to the URL and refetch; `RetailPrice` never renders with the farmer price style; listing page
hides buyer actions from a general user.

### FE-Step 8: Farmer listings: list and detail

DESIGN.md sections to read: 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/farmer/listings` | Farmer | `GET /farmers/me/listings`, `GET /dashboards/farmer` | One paged list (the server accepts paging only). Status tabs (all, live, pending, drafts, needs changes, paused, archived) filter the cards of the current page on the client; each tab shows its count from `GET /dashboards/farmer` (`listings.counts`), and an empty filtered page says "none on this page" and points to the other pages when `total_pages` > 1. Cards with photo, crop, price, stock, status badge, "pending changes" marker; quick actions. "New listing" button, shown disabled until FE-Step 9. |
| `/farmer/listings/:id` | Owner | `GET /farmers/me/listings/:id`, `POST /listings/:id/pause`, `POST /listings/:id/resume`, `POST /listings/:id/archive`, `POST /listings/:id/stock-adjustments`, `GET /listings/:id/stock-movements` | Live version and pending version side by side when both exist; review reasons; AI results (read only here); actions by status; stock adjust dialog (signed delta, reason); stock movement history (cursor list). "Edit" button, shown disabled until FE-Step 10. |

Tests: status tab filters the loaded cards and shows the dashboard count; pause, resume and archive buttons follow the
listing status; stock adjustment sends a signed string delta and a reason.

### FE-Step 9: Farmer listings: create wizard

DESIGN.md sections to read: 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/farmer/listings/new` | Farmer | `POST /listings`, `PATCH /listings/:id/content`, `PATCH /listings/:id`, `GET /listing-upload-rules`, `POST /listings/:id/photos`, `DELETE /listings/:id/photos/:photo_id`, `POST /listings/:id/submit`, `GET /crops`, `GET /units` | Stepper: 1 crop, variety, description (masking note) → creates the draft once; 2 quantity, unit (fixed after first submit), minimum order, price, grade, harvest date, location, packaging; 3 photos: camera or gallery, check type, size and count against `GET /listing-upload-rules`, compress with `browser-image-compression` (`preserveExif: true` so GPS and time reach the server), progress bar per file with retry, AI result badge per photo (read only, from the upload response), delete; 4 review and submit. A flagged AI result never blocks submit; explain that review may take longer. |

Build the photo part as a reusable `ListingPhotoManager` component; FE-Step 10 adds reorder, recheck and send to
review to it and reuses it on the edit page. Enable the "New listing" button on `/farmer/listings` (FE-Step 8).

Tests: step 1 creates the draft once (no duplicate on double click); photo over the size limit refused before upload;
wrong type refused; submit sends nothing the validator does not accept.

### FE-Step 10: Farmer listings: edit and photo tools

DESIGN.md sections to read: 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/farmer/listings/:id/edit` | Owner | `PATCH /listings/:id`, `PATCH /listings/:id/content`, `POST /listings/:id/submit`, and the photo endpoints listed below the table | Two clear parts: "Changes that apply now" (quantity, minimum, price, grade, date) and "Changes that need review" (crop, variety, description, location, packaging, photos); the live version stays visible until approved. Submit for review when review fields changed. |

Extend `ListingPhotoManager` (FE-Step 9) for both the wizard and this page:
- drag to reorder: `PUT /listings/:id/photos/order`
- "Recheck" for a failed AI check: `POST /listings/:id/photos/:photo_id/recheck`
- "Send to review" for a mismatch: `POST /listings/:id/photos/:photo_id/send-to-review`

Enable the "Edit" button on the listing detail page (FE-Step 8).

Tests: immediate-field form sends only changed fields; reorder sends the new order; review-field change shows the
"needs review" notice and submit.

### FE-Step 11: Chat, reports, blocks, live updates

DESIGN.md sections to read: 5, 6 and 9.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/chats` | Buyer, Farmer | `GET /conversations` | Paged list with other party's public name, listing or offer title, last message, unread count. |
| `/chats/:id` | Party | `GET /conversations/:id`, `GET /conversations/:id/messages`, `POST /conversations/:id/messages`, `POST /conversations/:id/read`, `GET /conversations/:id/order-draft`, `POST /reports`, `PUT /users/me/blocks/:user_id` | Header with the listing card; messages arrive newest first (reverse them, newest at the bottom), "load older" by `next_cursor`; send with pending state (optimistic); when `was_masked` is true show "Contact details were hidden. Keep contact inside HarvestX."; mark read when opened and on new messages; buyer button "Make an order" → `/orders/new?conversation=:id` (FE-Step 12 reads the draft); menu: report message or user, block user. |
| listing page | Buyer | `POST /conversations` | "Chat with farmer" now works: create or reuse the thread, then open it. |
| `/account/blocks` | Any | `GET /users/me/blocks`, `DELETE /users/me/blocks/:user_id` | List with unblock. |
| `/account/reports` | Any | `GET /users/me/reports` | My reports with status and outcome. |

Socket (client from step 2): `message.created` appends to the open thread and bumps the list; `notification.created`
from step 5 keeps running.

Tests: a socket message is added once even if the HTTP refetch also returns it; masked notice shown; blocked user's
send error (`CHAT_BLOCKED`) shown; cursor pages are joined in the right order.

### FE-Step 12: Orders: create and list

DESIGN.md sections to read: 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/orders/new?listing=&conversation=&offer=` | Buyer | `GET /listings/:id`, `GET /conversations/:id/order-draft`, `GET /demand-offers/:id/order-draft`, `GET /users/me/addresses`, `GET /listings/:id/delivery-check`, `GET /policies`, `POST /orders` | Prefill from the chat or offer draft; quantity in the listing's unit, proposed price per unit, delivery address with live delivery check, requested delivery date (not before Dhaka today), note. Summary shows the server's numbers only after creation; before that it shows "Total is calculated after you send". Unsupported route (`ROUTE_NOT_SUPPORTED`) → clear message. `POLICIES_NOT_PUBLISHED` → "Ordering opens soon" message. After a successful create go to `/orders` with a success toast (FE-Step 13 changes this to the new order's page). |
| `/orders` | Buyer, Farmer | `GET /orders` | The server filters by one `order_status` only, so each tab is one status: All, Requested (`requested`), Awaiting payment (`awaiting_payment`), Confirmed (`confirmed`), Completed (`completed`), Cancelled (`cancelled`), and an "Other" select for `changes_proposed`, `awaiting_aggregation`, `cancellation_requested`, `rejected`, `expired`. The tab is kept in the URL (`status=`). There is no "needs my action" tab (no multi-status filter); dashboard cards link to the matching status tab. Cards: order number, crop, quantity, other party's public name, status and payment badges, next step text. Money by role: the buyer sees `total_payable` (shown as "set after the delivery plan" when null); the farmer sees `subtotal`, labelled item value, never a total. |

Enable the "Order" button on the listing page (FE-Step 7) and the "Make an order" button in the chat (FE-Step 11). Cards
link to `/orders/:id` (built in FE-Step 13).

Tests: order form schema (date not in the past in Dhaka, quantity above the listing minimum when the listing gives
one); each tab sends exactly one `status` value; the farmer's card shows `subtotal` and never a total; buyer card with a
null total shows the placeholder.

### FE-Step 13: Orders: detail, accept, reject, cancel

DESIGN.md sections to read: 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/orders/:id` | Party | `GET /orders/:id`, `GET /orders/:id/history`, `GET /orders/:id/policies`, `GET /orders/:id/aggregation` | Header with number and badges; sections: items and price (server numbers; buyer sees charges and total, farmer sees `subtotal` and the pickup window), delivery (buyer sees charge and window), aggregation progress, `Timeline` from history (cursor list), policies used. Action panel by role and status (below). Later steps add sections to this page. After a successful create (FE-Step 12) go here. |
| action: farmer accept | Farmer (own) | `POST /orders/:id/accept` | Dialog listing the three policy versions with links; checkbox "I have read these"; sends the acknowledged versions. |
| action: farmer reject | Farmer (own) | `POST /orders/:id/reject` | `ReasonDialog`, reason optional. |
| action: cancel before payment | Party | `POST /orders/:id/cancel` | Confirm dialog; `USE_REJECT` for the farmer → hint to use Reject. |

Order panel data sources. `GET /orders/:id` does not carry everything the panel needs; read the rest like this:

| The panel needs | Read from | Field |
|---|---|---|
| Role, statuses, deadlines, `snapshot_version`, proposed change | `GET /orders/:id` | `my_role`, `order_status`, `payment_status`, `delivery_status`, `acceptance_status`, `acceptance_deadline_at`, `inspection_ends_at`, `payment_deadline_at`, `change_confirm_deadline_at`, `aggregation_deadline_at`, `snapshot_version`, `pending_change` |
| Other party | `GET /orders/:id` | `counterpart` (public profile only) |
| Money | `GET /orders/:id` | buyer: `subtotal`, `platform_charge`, `delivery_charge`, `discount`, `total_payable`; farmer: `subtotal`, `commission_rate` (no total) |
| A cancellation request already pending | `GET /orders/:id` | `order_status === 'cancellation_requested'`; a second `POST /orders/:id/cancellation-requests` returns 409 with a message, show it |
| An open payment attempt | `GET /orders/:id/checkout` (buyer, only while `order_status` is `awaiting_payment`) | `payment_in_progress`, `enabled`, `blocked_reasons` |
| Pending quantity adjustment and the buyer's decision | `GET /orders/:id/pickup-record` (when `payment_status` is not `unpaid`) | `quantity_adjustment.id`, `.buyer_decision`, `.extra_charge` (null when none) |
| The shortfall question | `GET /orders/:id/aggregation` | `shortfall.can_choose`, `shortfall.answer_by` |
| Policy versions to acknowledge | `GET /orders/:id/policies` | versions per kind |

The panel decides what to show from role, `order_status`, `payment_status`, `delivery_status` and
`acceptance_status`; the server still refuses anything not allowed, and its 409 message is shown. Write the panel as
one pure function `getOrderActions({ order, checkout, pickupRecord, aggregation })` that returns the allowed actions,
so it can be tested as a table.

Tests: `getOrderActions` returns the right actions for each status and role (table-driven); accept sends the policy
versions; the farmer's order page shows `subtotal` and no total; a `cancellation_requested` order hides the cancel
action.

### FE-Step 14: Orders: change proposals and shortfall

DESIGN.md sections to read: 5, 6 and 7.

Screens (all sections and actions of the order page `/orders/:id`):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| order page, change proposal card | Party | (`pending_change` from `GET /orders/:id`) | Shown when `pending_change` is present: old and new quantity, price, date, with the confirm deadline. |
| action: propose changes | Farmer (own) | `POST /orders/:id/propose-changes` | Quantity, price or date (at least one); policy acknowledgement as on accept. |
| action: buyer confirm or decline changes | Buyer (own) | `POST /orders/:id/confirm-changes`, `POST /orders/:id/decline-changes` | Shows old and new values side by side; decline ends the order (confirm dialog). |
| action: shortfall choice | Buyer (own) | `POST /orders/:id/shortfall-choice` | Shown only when `GET /orders/:id/aggregation` says `shortfall.can_choose`: wait or cancel, no charge either way; shows `shortfall.answer_by`. |

Tests: propose form needs at least one field and the policy tick; confirm and decline show only to the buyer while
`pending_change` exists; the shortfall panel appears only when `can_choose` is true.

### FE-Step 15: Checkout and payment pages

DESIGN.md sections to read: 5, 6, 7 and 9.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/orders/:id/checkout` | Buyer (own) | `GET /orders/:id/checkout`, `GET /orders/:id/policies`, `POST /orders/:id/payments` | Breakdown exactly as the server sends it (product, delivery charge, platform charge, discount line only if present, total; `total_payable` is null until the delivery plan exists). `enabled: false` → list `blocked_reasons` in words and no pay button. `payment_in_progress` → "Continue payment" (the same call resumes it). Policy acknowledgement checkbox. "Pay ৳X" sends `{ snapshot_version, policy_versions: { cancellation, adjustment } }`, never an amount, and stays disabled until the response arrives (no double submit). A 200 with `resumed: true` is treated like a 201. On success save `{ merchant_ref, amount, currency, order_id, order_number }` (from `payment` and the checkout data) in `sessionStorage` under `payment:<merchant_ref>`, then go to `redirect_url`: same origin → navigate by path, otherwise `location.assign`. Errors: `PAYMENT_IN_PROGRESS`, `POLICY_VERSION_MISMATCH`, `PAYMENT_GATEWAY_UNAVAILABLE`, `PAYMENT_GATEWAY_OFF` as in the table in `frontend/CLAUDE.md`. |
| `/payments/fake/:merchantRef` | Buyer (own) | `POST /fake-gateway/sessions/:merchant_ref/complete` | Secure payment page: "HarvestX Secure Payment" header with a lock icon, method choice (mobile wallet, card) with generic icons, "Pay now" and "Cancel". Amount and order number come from the `sessionStorage` entry; when it is missing (reload in another tab, other device) the page still works and simply leaves those two lines out. Pay sends `{ outcome: 'success' }`, Cancel sends `{ outcome: 'cancelled' }` (the endpoint also accepts `failure`; the page does not send it). Buttons disabled while the request runs. Then go to `/payments/result?order=<order_id>&ref=<merchant_ref>`; with no `order_id` known, go to `/orders` with a toast "We are checking your payment, open the order to see its status". No text on the page calls it a test. |
| `/payments/result?order=&ref=` | Buyer (own) | `GET /orders/:id/payments`, `POST /payments/:id/verify` | Finds the payment attempt whose `merchant_ref` equals `ref` in the order's payments, calls verify once, then shows by result: paid (`order.payment_status === 'paid'` or outcome `applied`/`duplicate` with paid) → order confirmed, link to the order and invoice; `pending` → "Check again" button (and "Continue payment" when `redirect_url` is set); `closed` → "payment was not completed, try again" → checkout; `late` → "payment arrived late, we will review it or refund it" (support link); `ignored` → read `order.payment_status` and show the matching message; 409 `PAYMENT_MISMATCH` → "the amount did not match, we are checking" state. Removes the `sessionStorage` entry once a final result is shown. |

Add a "Pay now" action to the order panel (FE-Step 13) for the buyer while `order_status` is `awaiting_payment` and
`checkout.enabled`; it links to `/orders/:id/checkout`.

Tests: pay button disabled until the box is ticked and while the request runs; the payment request body has no amount;
same-origin `redirect_url` navigates, a different origin calls `location.assign`; the payment page works with and
without the `sessionStorage` entry; result page handles `applied`, `pending`, `closed`, `late` and the 409; unpaid
checkout with `blocked_reasons` shows no button; no placeholder or test wording on either page (string test over the
i18n texts of these pages).

Check by hand: order → accept (farmer) → delivery plan (Postman or FE-Step 28) → pay through the UI → order shows
paid.

### FE-Step 16: Payments, invoices, refunds, cancellation after payment

DESIGN.md sections to read: 5, 6 and 7.

Screens (sections and actions of the order page):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| order page, payments section | Buyer (own) | `GET /orders/:id/payments`, `GET /orders/:id/invoices`, `GET /invoices/:id/download`, `GET /orders/:id/refunds` | Payment attempts with status; invoices and receipts with "Open" (fetch as blob, open in a new tab, never render server HTML); refunds with status and amount. |
| order page, cancel after payment | Party | `POST /orders/:id/cancellation-requests` | `ReasonDialog`; the pending state is `order_status === 'cancellation_requested'`; a duplicate request returns 409, show its message; then shows "cancellation requested". |

Tests: invoice opens through a blob, not as inline HTML; payments list shows attempts in order; the cancel action is
hidden when the order is `cancellation_requested`.

Check by hand: the full happy path through the UI: order → accept → pay → pickup → delivery → accept (parts that
need staff screens use Postman until FE-Step 28).

### FE-Step 17: Farmer pickup and delivery cards

DESIGN.md sections to read: 5, 6 and 7.

Screens (sections of the order page):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| order page, farmer pickup card | Farmer (own) | `GET /orders/:id/pickup-preparation`, `PUT /orders/:id/pickup-preparation`, `POST /orders/:id/ready-for-pickup` | Form: pickup location, window, packaging, package count; "Ready for pickup" after saving (paid orders only). |
| order page, delivery card | Party | `GET /orders/:id/shipment`, `GET /orders/:id/pickup-record` | Shipment `Timeline`; pickup record (actual quantity, grade, shortage or excess result), read only. No partner or other-party contacts. |

Tests: ready-for-pickup is disabled until the preparation is saved and the order is paid; the delivery card shows no
contact details.

### FE-Step 18: Receipt, acceptance, quantity adjustment

DESIGN.md sections to read: 5, 6 and 7.

Screens (sections of the order page):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| order page, excess decision | Buyer (own) | `POST /quantity-adjustments/:id/approve`, `POST /quantity-adjustments/:id/decline` | Shows ordered vs collected and the extra amount from the server (`quantity_adjustment` from `GET /orders/:id/pickup-record`); approve → checkout for the difference (the FE-Step 15 flow); decline → only the ordered quantity ships. |
| order page, receipt code | Buyer (own) | `POST /orders/:id/receipt-code` | "Show code to the delivery person": big digits, shown once; warning that a new code replaces the old one. |
| order page, accept delivery | Buyer (own) | `POST /orders/:id/accept-delivery` | Countdown to `inspection_ends_at`; two buttons: "Accept delivery" (confirm dialog) and "Report a problem" (opens the complaint form of FE-Step 19; shown disabled until that step exists). |

Tests: receipt code shown once and cleared on leaving; accept delivery asks for confirmation; the excess decision
shows only while `buyer_decision` is pending.

### FE-Step 19: Complaints and farmer settlement

DESIGN.md sections to read: 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/orders/:id/complaint` (sheet or page) | Buyer (own) | `POST /orders/:id/complaints` | Type (missing quantity, wrong crop, damage, spoilage, spec mismatch), description, evidence photos with progress. Only before the inspection ends. Enable "Report a problem" in FE-Step 18. |
| `/complaints`, `/complaints/:id` | Buyer, Farmer | `GET /complaints`, `GET /complaints/:id`, `GET /complaints/:id/evidence/:attachment_id`, `POST /complaints/:id/responses` | Thread of responses with attachments (signed links opened on click); farmer reply box; resolution shown when done. |
| order page, farmer settlement | Farmer (own) | `GET /orders/:id/settlement` | Product value, commission, deductions, net payable, held reason, payouts so far: all from the server. Explains that delivery and platform charges are not taken from the farmer. |

Tests: complaint form blocked after `inspection_ends_at`; settlement card shows the hold reason; evidence link is
fetched on click.

### FE-Step 20: Farmer home and payouts

DESIGN.md sections to read: 1, 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/farmer` | Farmer | `GET /dashboards/farmer` | Replaces the temporary redirect. Stat cards the payload supports: new order requests (`orders.counts.requested`), live listings (`listings.counts.live`), unread chats (`inquiries.unread_count`), payouts by status (`payouts.totals`), demand offers (`demand_offers.counts`). Charts from counts: orders by status, listings by status, payout amount per status. Short lists from each section's `items` with "See all". Not built (see "Backend gaps (later)"): open demand requests nearby, monthly income. |
| `/farmer/payout-method` | Farmer † | `GET /farmers/me/payout-method`, `POST /farmers/me/payout-method` | Shows method type and last 4 digits with status; form to submit a new one (bank or mobile wallet fields from the validator); note that a new one replaces the old after verification. |
| `/farmer/payouts` | Farmer | `GET /farmers/me/payouts` | History table or cards: order, amount, status, reference, paid date. |

Tests: payout form schema; account number input never echoes after submit; the dashboard renders only the cards the
payload has.

### FE-Step 21: Buyer home and the demand board

DESIGN.md sections to read: 1, 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/buyer` | Buyer | `GET /dashboards/buyer` | Replaces the temporary redirect. Stat cards the payload supports: orders awaiting payment (`orders.counts.awaiting_payment`), in delivery (`deliveries.counts`), unread chats (`conversations.unread_count`), demand requests (`demand_requests.counts`), payments by status (`payments.totals`). Charts from counts: orders by status, payments by status. Short lists; "Post a demand request" call to action. Not built: "to accept" (no count by acceptance status). |
| `/buyer/demand-requests` | Buyer | `GET /buyers/me/demand-requests` | Mine, with offer counts and status. |
| `/buyer/demand-requests/new` | Buyer | `POST /demand-requests`, `GET /crops`, `GET /units` | Crop, quantity and unit, target price (optional), location, required by (not before Dhaka today), notes (masking note). |
| `/buyer/demand-requests/:id` | Owner | `GET /demand-requests/:id`, `GET /demand-requests/:id/offers`, `POST /demand-requests/:id/close`, `POST /conversations`, `GET /demand-offers/:id` | Request details; offers list (farmer public name, price, quantity, linked listing); "Chat" (starts a chat from the offer, which locks it); "Order" when the offer has a listing → `/orders/new?offer=:id`; close request. |
| `/farmer/demand-board` | Farmer | `GET /demand-requests` | Open requests: crop, quantity, place, required by, business name and type. Filters district and crop. |
| `/farmer/demand-board/:id` | Farmer | `GET /demand-requests/:id`, `POST /demand-requests/:id/offers`, `POST /reports` | Details and "Make an offer" (price, quantity, unit, note, optional own approved listing). |
| `/farmer/offers` | Farmer | `GET /farmers/me/demand-offers`, `GET /demand-offers/:id`, `PATCH /demand-offers/:id`, `POST /demand-offers/:id/withdraw`, `PUT /demand-offers/:id/listing` | Mine with status; edit or withdraw while active; link a listing when locked and none is linked. |

Tests: one live offer per request (second offer button hidden, and the 409 handled); "Order" only when a listing is
linked.

### FE-Step 22: Support

DESIGN.md sections to read: 5, 6, 7 and 9.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/support` | Any | `GET /support-requests` | My requests with status. |
| `/support/new?order=&conversation=` | Any | `POST /support-requests` | Subject, category, message, optional link to one of my orders or chats, attachments. Also opened from the order page ("Get help"). |
| `/support/:id` | Owner | `GET /support-requests/:id`, `GET /support-requests/:id/attachments/:attachment_id`, `POST /support-requests/:id/messages` | Thread; staff replies marked "HarvestX support"; reply box with attachments. |

Also add the support link to `/account/suspended` (FE-Step 5) and to the result page text for late payments.

Tests: new request form schema; a staff message renders with the staff label.

### FE-Step 23: Admin shell, dashboard, users, staff, audit

DESIGN.md sections to read: 1, 5, 6 and 8.

Screens (all in `StaffLayout`):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/admin` | Admin | `GET /dashboards/admin` | Replaces the temporary redirect. Only the sections the server returns (it returns those the admin has a permission for); stat cards linking to queues; bar chart of queue sizes and of aggregation pools by status. No orders chart (the payload has no orders section). |
| `/admin/users` | Admin(user_management) | `GET /admin/users` | `DataTable`: name, email, role, status, joined; filters role, status, search (`q`). |
| `/admin/users/:id` | Admin(user_management) | `GET /admin/users/:id`, `POST /admin/users/:id/suspend`, `POST /admin/users/:id/ban`, `POST /admin/users/:id/reinstate`, `POST /admin/users/:id/withdraw-verification` | Profile, mobile, restrictions history; actions with `ReasonDialog`; withdraw verification needs `approvals` (hide otherwise). |
| `/admin/staff` | Admin(user_management) | `GET /admin/staff`, `POST /admin/staff`, `PUT /admin/staff/:id/permissions`, `POST /admin/staff/:id/deactivate`, `POST /admin/staff/:id/reactivate` | Table; create staff (name, email, role `admin` or `logistics_operator`, permissions checkboxes); edit permissions; deactivate (not yourself). |
| `/admin/audit` | Admin(audit_view) | `GET /admin/audit-entries` | Table with filters actor (`actor_id`), `entity_type`, `entity_id`, `action`, date range (`from`, `to`); row opens a sheet with before and after values. |

Tests: sidebar hides items without the permission; staff permission form sends the full set; the dashboard renders
only the sections present in the payload.

### FE-Step 24: Admin moderation and reports

DESIGN.md sections to read: 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/admin/listings` | Admin(listing_moderation) | `GET /admin/listings` | Filters `status` and `has_pending_revision`. |
| `/admin/listings/:id` | Admin(listing_moderation) | `GET /admin/listings/:id`, `POST /admin/listing-revisions/:id/approve`, `POST /admin/listing-revisions/:id/reject`, `POST /admin/listing-revisions/:id/request-changes`, `POST /admin/listings/:id/remove` | Live and pending versions compared field by field (changed fields highlighted); photos with GPS presence and AI result labelled "automated check"; actions. |
| `/admin/flagged-images` | Admin(listing_moderation) | `GET /admin/flagged-images`, `POST /admin/listing-photos/:id/decision` | Grid of photos with AI result and crop; decision approved, replacement required or rejected (warns it rejects the listing). |
| `/admin/reports` | Admin(reports) | `GET /admin/reports` | Queue. |
| `/admin/reports/:id` | Admin(reports) | `GET /admin/reports/:id`, `POST /admin/reports/:id/start-review`, `POST /admin/reports/:id/resolve`, `POST /admin/conversations/:id/transcript-accesses` | Target shown (for a message, only that message); "Read full chat" asks for a reason and warns it is recorded (cursor list); resolve with outcome; links to user, listing or demand actions. |
| `/admin/masking-events` | Admin(reports) | `GET /admin/masking-events` | Counts per user, link to the user. |
| `/admin/demand` | Admin(listing_moderation) | `POST /admin/demand-requests/:id/remove`, `POST /admin/demand-offers/:id/remove` | Opened from reports or by id; remove with reason. |

Tests: approve and reject buttons disabled while pending; transcript reason required.

### FE-Step 25: Admin catalogue, settings, prices, coverage

DESIGN.md sections to read: 5 and 6.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/admin/crops` | Admin(master_data) | `GET /crops`, `POST /admin/crops`, `PATCH /admin/crops/:id`, `POST /admin/crops/:id/aliases`, `DELETE /admin/crops/:id/aliases/:alias_id` | Table with `include_inactive=true`; add and edit in a sheet; aliases as removable chips. |
| `/admin/units` | Admin(master_data) | `GET /units`, `POST /admin/units`, `PATCH /admin/units/:id` | Note that old orders keep their factor. |
| `/admin/locations` | Admin(master_data) | `GET /districts`, `PATCH /admin/districts/:id`, `GET /districts/:id/upazilas`, `POST /admin/upazilas`, `PATCH /admin/upazilas/:id` | District list, then its upazilas. |
| `/admin/markets` | Admin(master_data) | `GET /markets`, `POST /admin/markets`, `PATCH /admin/markets/:id` | Dhaka reference switch. |
| `/admin/settings` | Admin(settings) | `GET /admin/business-settings`, `GET /admin/business-settings/:key/versions`, `POST /admin/business-settings/:key/versions` | Each setting with its current value; "Change" asks for the new value and a reason; version history. |
| `/admin/policies` | Admin(settings) | `GET /policies`, `GET /policies/:kind/:version`, `POST /admin/policies` | Three kinds; new version form with Bengali and English text side by side and a preview. |
| `/admin/promotions` | Admin(settings) | `GET /admin/promotions`, `POST /admin/promotions`, `PATCH /admin/promotions/:id` | Table and form. |
| `/admin/price-entries` | Admin(price_entries) | `GET /admin/price-entries`, `POST /admin/price-entries`, `PATCH /admin/price-entries/:id`, `POST /admin/price-entries/:id/expire`, `GET /admin/price-entries/:id/revisions` | Retail and farm-gate entries (filter `price_type`), current or expired; edit needs a reason; revision history. |
| `/admin/coverage` | Admin(settings), read for Staff(logistics) | `GET /admin/service-areas`, `POST /admin/service-areas`, `PATCH /admin/service-areas/:id`, `GET /admin/delivery-routes`, `POST /admin/delivery-routes`, `PATCH /admin/delivery-routes/:id` | Two tabs: service areas and routes (with fee guide). |
| `/admin/aggregation` | Admin(settings) | `GET /admin/aggregation-thresholds`, `POST /admin/aggregation-thresholds`, `POST /admin/aggregation-thresholds/:id/deactivate` | Thresholds per district and crop; warns that a lower value can confirm waiting orders. |

Build one reusable "simple CRUD page" (table + sheet form) and use it for the master data pages.

Tests: setting change needs a reason; policy form needs both languages.

### FE-Step 26: Admin orders, refunds, complaints

DESIGN.md sections to read: 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/admin/orders` | Admin(user_management, refunds, payouts, reconciliation or reports) | `GET /admin/orders` | Filters the server accepts: `status`, `payment_status`, `user_id` (buyer or farmer) and an exact `order_number` search; row → detail. Rows show buyer, farmer, status badges, `subtotal` and `total_payable`. |
| `/admin/orders/:id` | same | `GET /admin/orders/:id`, `POST /admin/orders/:id/cancel`, `GET /orders/:id/payments`, `GET /orders/:id/invoices`, `GET /invoices/:id/download`, `GET /orders/:id/settlement` | Full oversight view with history; cancel (user_management) for suspended or banned users' orders. |
| `/admin/cancellation-requests` | Admin(refunds) | `GET /admin/cancellation-requests`, `POST /admin/cancellation-requests/:id/approve`, `POST /admin/cancellation-requests/:id/reject` | Approve asks for the refund amount (shows what was paid). |
| `/admin/refunds` | Admin(refunds) | `GET /admin/refunds`, `POST /admin/refunds`, `POST /admin/refunds/:id/approve`, `POST /admin/refunds/:id/process` | Tabs by status; create refund (amount, reason, category, affects product value); process shows the server result. |
| `/admin/late-payments` | Admin(refunds) | `GET /admin/late-payments`, `POST /admin/payments/:id/reinstate` | Reinstate fails clearly when stock is short. |
| `/admin/complaints` | Admin(refunds) | `GET /admin/complaints`, `GET /complaints/:id`, `GET /complaints/:id/evidence/:attachment_id`, `POST /complaints/:id/responses`, `POST /admin/complaints/:id/resolve` | Queue; detail with both sides and evidence; resolve with outcome (rejected, adjustment, partial refund, full refund), amount where needed, and reason. |

Tests: every money action's confirm dialog shows the amount; process refund is not retried on error; the order
search sends `order_number` exactly.

### FE-Step 27: Admin payouts, reconciliation, reports, support

DESIGN.md sections to read: 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/admin/payout-methods` | Admin(payouts) | `GET /admin/payout-methods`, `POST /admin/payout-methods/:id/verify`, `POST /admin/payout-methods/:id/reject`, `POST /admin/payout-methods/:id/account-number-accesses` | Queue with last 4 digits; "Show full number" asks for a reason, shows it in the dialog only, clears it on close, never cached. |
| `/admin/settlements` | Admin(payouts) | `GET /admin/settlements`, `GET /orders/:id/settlement` | Eligible, held and due; open the breakdown. |
| `/admin/payouts` | Admin(payouts) | `GET /admin/payouts`, `POST /admin/payouts`, `POST /admin/payouts/:id/start-processing`, `POST /admin/payouts/:id/mark-paid`, `POST /admin/payouts/:id/mark-failed`, `POST /admin/payouts/:id/reverse` | Create from a settlement (amount up to what the server says is available; retry sends `retry_of_id` and reason); lifecycle buttons by status; mark paid needs reference and date. |
| `/admin/reconciliation` | Admin(reconciliation) | `GET /admin/reconciliation-items`, `POST /admin/reconciliation-items`, `POST /admin/reconciliation-items/:id/resolve` | Open and resolved items; resolve needs a note. |
| `/admin/reports-export` | Admin(reconciliation) | `GET /admin/reports-export/orders`, `GET /admin/reports-export/payments`, `GET /admin/reports-export/refunds`, `GET /admin/reports-export/payouts`, `GET /admin/reports-export/orders-by-district-crop` | Pick report and Dhaka date range (max 366 days); the JSON answer is `{ from, to, items }`, unpaged, up to 50 000 rows: show only the first 200 rows in the table and say how many there are; charts (bar by district and crop, line by date) group the rows on the client; 422 `REPORT_TOO_LARGE` → "choose a shorter range"; "Download CSV" via blob. |
| `/admin/support` | Admin(reports) | `GET /admin/support-requests`, `PATCH /admin/support-requests/:id`, `GET /support-requests/:id`, `POST /support-requests/:id/messages` | Queue; detail with status and assignee; reply. |

Tests: revealed account number cleared when the dialog closes; CSV download uses the right query; payout action
buttons follow the status; the preview table caps at 200 rows.

### FE-Step 28: Logistics panel

DESIGN.md sections to read: 3, 5, 6 and 7.

Screens (in `StaffLayout`):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/logistics` | Staff(logistics) | `GET /dashboards/logistics` | Stat cards the payload supports: awaiting delivery plan, awaiting assignment, delivery exceptions, pickups (`pickups.count`, runs by status from `run_counts`), unread threshold notices; short lists. Not built: "runs today" (the counts are by status, not by date). Lists refetch every 60 s. |
| `/logistics/orders` | Staff(logistics) | `GET /logistics/orders`, `PUT /logistics/orders/:id/delivery-plan`, `GET /logistics/orders/:id/contacts`, `GET /orders/:id/pickup-preparation` | Tabs awaiting plan and awaiting assignment (`stage`); delivery plan form (charge, pickup window, delivery window; fee guide shown); contacts in a sheet (staff only). |
| `/logistics/pools` | Staff(logistics) | `GET /logistics/aggregation-pools`, `POST /logistics/aggregation-pools/:id/close` | Reached and reduced pools. |
| `/logistics/partners` | Staff(logistics) | `GET /logistics/delivery-partners`, `POST /logistics/delivery-partners`, `PATCH /logistics/delivery-partners/:id` | Table and form. |
| `/logistics/runs` | Staff(logistics) | `GET /logistics/delivery-runs`, `POST /logistics/delivery-runs` | Filters `partner_id`, `run_date`, `status`; create a run: partner, date, pick paid orders. |
| `/logistics/runs/:id` | Staff(logistics) | `GET /logistics/delivery-runs/:id`, `POST /logistics/delivery-runs/:id/shipments`, `POST /logistics/delivery-runs/:id/dispatch`, `POST /logistics/delivery-runs/:id/complete`, `POST /logistics/delivery-runs/:id/cancel` | Run with its shipments; add order; dispatch, complete, cancel (only before pickup). |
| `/logistics/shipments` | Staff(logistics) | `GET /logistics/shipments` | Filters `status`, `run_id`, `order_status`, exceptions. |
| `/logistics/shipments/:id` | Staff(logistics) | `GET /logistics/shipments/:id`, `POST /logistics/shipments/:id/pickup-record`, `POST /logistics/shipments/:id/status-updates`, `POST /logistics/shipments/:id/failed-attempts`, `POST /logistics/shipments/:id/receipt-proofs`, `POST /logistics/shipments/:id/resolve-exception` | Big buttons for field use on a phone: record pickup (actual quantity, grade, photos up to 3 or farmer acknowledgement), in transit, failed attempt (kind, reason, evidence, reschedule), proof of receipt (code entry, photo or signature), delivered (only after proof). Resolve exception (admin only): reschedule or cancel with refund. |

Tests: pickup form needs a photo or the acknowledgement; delivered is disabled until a proof exists; resolve
exception hidden from a logistics operator.

### FE-Step 29: Polish and release

DESIGN.md sections to read: 1, 2 and 10.

Build:
- Go through every page at 360 px and desktop in both languages; fix overflow, long Bengali words, empty and error
  states.
- Script `npm run i18n:check` that fails when a key exists in one language file only.
- Lighthouse on `/browse`, `/listings/:id`, `/orders/:id`: fix anything under 90 for accessibility and best practices.
- Page titles per route (`document.title`), favicon, app icon.
- Production build settings for the deployment I chose in section 8: `VITE_API_URL` and `VITE_SOCKET_URL` as that
  option needs, and the SPA fallback (all routes serve `index.html`) for a Render static site. Write the chosen
  option's backend values into `frontend/README.md`.
- Short `frontend/README.md`: how to run, env values, folder layout.

Check by hand: the whole flow through the UI, as admin, farmer, buyer and logistics: register → apply → approve →
list → browse → order → accept → delivery plan → pay → pickup → delivery → accept → settlement → payout.

---

## 7. Endpoint coverage

Every endpoint in `API_PLAN.md` appears in a step above, except these, which the frontend never calls:
`GET /health`, `GET /ready`, `POST /payments/webhooks/:provider` (called by the payment provider).

## 8. Deployment

Not decided. **This is my decision, to be made before the login step (FE-Step 4) is hand-tested on a deployed site.**
Local development needs none of it. The backend always sets the refresh cookie `Secure`, so a deployed site must use
HTTPS. Three layouts work; each needs these backend values (set by me in the backend's environment, not by Claude Code):

| | A. Same site name | B. Same-origin rewrite | C. Cross-site cookie |
|---|---|---|---|
| Example | `app.example.com` and `api.example.com` (a domain I own) | `/api/*` and `/socket.io/*` on the frontend host are rewritten to the API service | Frontend on one host, API on another (for example two `onrender.com` services) |
| `COOKIE_SAMESITE` | `lax` | `strict` (default) or `lax` | `none` |
| `CORS_ORIGINS` | `https://app.example.com` | `https://<frontend host>` | `https://<frontend host>` |
| `APP_URL` | `https://app.example.com` | `https://<frontend host>` | `https://<frontend host>` |
| `TRUST_PROXY` | `1` | number of proxies in front of the API (not verified; `1` or `2`) | `1` |
| Frontend `VITE_API_URL` | `https://api.example.com/api/v1` | empty (`/api/v1`) | `https://<api host>/api/v1` |
| Frontend `VITE_SOCKET_URL` | `https://api.example.com` | empty (same origin) | `https://<api host>` |
| Main risk | Needs a custom domain | Not verified: that the static host can proxy a rewrite to another service and carry WebSocket | `onrender.com` is a public suffix, so two Render sites are cross-site; Safari and Chrome third-party cookie limits can drop the refresh cookie, and then every reload logs the user out |

`CORS_ORIGINS` is a list of exact origins with no path and no `*`; the Origin check on refresh and logout and the
socket handshake use the same list. `APP_URL` must be the frontend origin because email links and the payment page
URL are built from it. Whatever is chosen, test once early on the deployed site: log in, reload the page (still logged
in), open a chat (the socket connects), start a payment (it opens the app's payment page). A fourth thing to set up on
any option: the static host must serve `index.html` for every route.

## 9. Backend gaps (later)

Known limits of the finished backend. The frontend is built without them (the backend is not changed); each is a
possible later improvement.

1. Payment page data: no `GET` payment by `merchant_ref`, and the `/fake-gateway` complete response has no amount or order number.
   Workaround: `sessionStorage` after start-payment (FE-Step 15). Wanted: `GET /payments/by-ref/:merchant_ref` (buyer)
   or `order_number` and `amount` in the complete response.
2. Pending cancellation request: not on `GET /orders/:id`. Workaround: `order_status === 'cancellation_requested'` and
   the 409 on a duplicate. Wanted: `pending_cancellation_request` on the order.
3. Order panel convenience: no pending quantity adjustment id, open payment attempt or shortfall question on the order.
   Workaround: three extra reads (FE-Step 13). Wanted: the three fields on `GET /orders/:id`.
4. Orders list: one `status` only. Workaround: tabs by single status. Wanted: several statuses, `acceptance_status`,
   or a `needs_my_action` flag.
5. Farmer listings: `GET /farmers/me/listings` takes paging only. Workaround: client filter of the current page with
   counts from `/dashboards/farmer`. Wanted: `status` filter and counts.
6. Dashboards: no farmer income by month, no farmer "open demand requests nearby", no buyer "to accept" count, no
   logistics "runs today", no admin orders by status. Charts and cards for these are not built.
7. Login and refresh payload has no `permissions`: one extra `GET /users/me` per session start.
8. Deployment: a documented same-site setup; `secure: true` cannot be turned off, so Safari cannot log in on
   `http://localhost`.
9. Report export preview: the JSON answer is unpaged (up to 50 000 rows); the client shows 200. Wanted: a `limit`.
10. `GET /listing-upload-rules` is farmer-only, so application uploads use fixed client limits (jpeg, png, webp, 5 MB)
    and rely on the server's check.
