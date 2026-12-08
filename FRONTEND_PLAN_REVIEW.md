
# Frontend plan review

Reviewed: `FRONTEND_PLAN.md`, `frontend/CLAUDE.md`, `plan_steps/fe-step-01..21.md` (they copy the plan sections) and
`frontend/DESIGN.md` (only grepped for payment and status maps) against `backend/`. No code or other file changed.
`API_PLAN.md` was not loaded. No `.env` was opened. Backend paths below are under `backend/src/`.

## Part 1. Facts

### 1. Login, Google login, refresh payloads
- All three use `sendSession` (`controllers/authController.js:73-88`). Payload:
  `{ access_token, token_type: "Bearer", expires_in: 900, user }`. Access TTL 900 s: `config/auth.js:2`.
- `user` = `{ id, email, full_name, role, account_status, preferred_language }` (`authController.js:64-71`). No
  `mobile_number`, no `permissions`, no profiles. So after refresh the app still needs `GET /users/me`
  (`services/userService.js:9-18`: user + `permissions` + `farmer_profile` + `buyer_profile` + `latest_application`).
- Login 200 "Logged in"; Google 201 for a new user, else 200 (`:185`); refresh 200 "Session refreshed" (`:199`).
- Register returns 201 with `payload: null` (`:106`). Verify, resend, forgot, reset, logout also return no payload.
- Login errors: 401 `INVALID_CREDENTIALS`, 403 `EMAIL_NOT_VERIFIED`, 403 `ACCOUNT_BANNED`, 403 `ACCOUNT_DEACTIVATED`,
  409 `GOOGLE_ACCOUNT_MISMATCH` (`:29-35`). Bad or missing refresh cookie: 401 `INVALID_REFRESH_TOKEN`
  (`:197`), and the cookie is not cleared. Expired or bad access token: 401 `UNAUTHENTICATED`
  (`middlewares/authenticate.js:54`). Suspended account: 403 `ACCOUNT_SUSPENDED` (`middlewares/authorize.js:51`).
  Rate limit: 429 `RATE_LIMITED` (`middlewares/rateLimit.js:23`).
- Two tabs refreshing together with the same cookie are accepted for 10 s (`config/auth.js:9`).
- Roles: `general_user`, `farmer`, `buyer`, `admin`, `logistics_operator` (`config/staff.js:2`). The plan says
  "logistics"; code and guards must use `logistics_operator`.

### 2. Refresh cookie, Origin check, proxy, deployed frontend
- Cookie (`authController.js:45-50, 74-77`): name `refresh_token` (`config/auth.js:18`), path `/api/v1/auth`
  (`:19`), `httpOnly: true`, `secure: true` (hard-coded, also in development), `sameSite` = env `COOKIE_SAMESITE`
  (`strict` default, `lax`, `none`; `config/env.js:115-118`), max age 30 days.
- Allowed-origin variable: `CORS_ORIGINS`, comma list of exact origins, no path, no `*` (`config/env.js:78-85`).
  Used by `cors` (`app.js:18`), by `checkOrigin` and by the socket (`middlewares/socketAuth.js:14-17`).
- `checkOrigin` (`middlewares/checkOrigin.js:6-13`) runs only on `POST /auth/refresh` and `POST /auth/logout`
  (`routes/authRoute.js:59-60`). If an `Origin` header exists and is not in the list: 403 `ORIGIN_NOT_ALLOWED`. No
  `Origin` header: allowed.
- Vite proxy locally: works. Browser sends `Origin: http://localhost:5173` on the POST; the proxy does not change it,
  so `CORS_ORIGINS` must contain `http://localhost:5173` (the plan says this). Cookie path `/api/v1/auth` is kept
  because the proxy forwards `/api`. `Secure` on plain `http://localhost` is accepted by Chrome, Edge and Firefox,
  not by Safari. `APP_URL` (`env.js:110`) must also be `http://localhost:5173`: email links and the fake payment
  redirect are built from it.
- Frontend on another domain (Render static site) needs, all at once:
  `COOKIE_SAMESITE=none`, `CORS_ORIGINS=https://<frontend>`, `APP_URL=https://<frontend>`, `TRUST_PROXY=1`,
  frontend `VITE_API_URL=https://<api>/api/v1` and the socket pointed at the API origin (a bare `io()` would hit the
  static site). Risk: `onrender.com` is a public suffix, so two Render sites are cross-site. Safari and Chrome third-party
  cookie limits can drop the refresh cookie, and every reload logs the user out. Safer: one site name for both
  (`app.x.com` and `api.x.com` with `COOKIE_SAMESITE=lax`), or a rewrite so `/api/*` and `/socket.io/*` are same-origin
  (check that Render static rewrites can proxy to another service and carry WebSocket; I did not verify this).

### 3. List shapes
- Paged: `{ items, pagination: { page, limit, total, total_pages } }` (`utils/pagination.js:9-12`). Default limit 20,
  max 100.
- Cursor: `{ items, next_cursor }`. `next_cursor` is the `id` of the last item, or `null` when there is no more
  (`controllers/notificationController.js:22`, `controllers/conversationController.js:54`). The cursor is a bigint kept
  as text (`validators/commonFields.js` `BIGINT_ID`); treat ids as strings. Cursor lists: notifications, messages,
  order history. `GET /conversations` is paged, not cursor (`validators/conversationValidator.js:22`).
- Messages come newest first (`models/messageModel.js:15`); the UI must reverse them.

### 4. Socket.io
- Token in the handshake body: `io(url, { auth: { token } })`, read as `socket.handshake.auth.token`
  (`middlewares/socketAuth.js:22`). Never the query string. Failure: `connect_error` with `err.data.code`
  `UNAUTHENTICATED` or `SERVER_ERROR`. Origin must be in `CORS_ORIGINS` or absent (`:14-17`).
- The server closes every socket when its access token expires (`services/realtimeService.js:25-27`). Socket.io's own
  reconnect would reuse the old token, so `auth` must be a function (`auth: (cb) => cb({ token: store.token })`) and the
  client must refresh the token before it reconnects. Clients send nothing (4 KB limit, `:7`).
- Rooms: `user:<id>`, joined automatically.
- `message.created` payload: `{ id, conversation_id, sender_id, body, was_masked, created_at }`
  (`models/messageModel.js:3`). Sent to buyer and farmer, the sender included (`services/conversationService.js:136-137`).
  Message `id` is the bigint cursor.
- `notification.created` payload: `{ id, type, params, entity_type, entity_id, read_at, created_at }`
  (`services/notificationService.js:9-12`, `models/notificationModel.js:10`).

### 5. Dashboards (`routes/dashboardRoute.js:19-23`, `services/dashboardService.js`; list limit 5, `config/dashboards.js`)
- `GET /dashboards/farmer` (role `farmer`, `:30`): `listings{counts{status:n}, items[]}`,
  `inquiries{total, unread_count, items[]}`, `orders{counts{order_status:n}, items[]}`,
  `payouts{totals[{status,count,total_amount}], items[]}`, `demand_offers{counts, items[]}`.
- `GET /dashboards/buyer` (role `buyer`, `:48`): `conversations{total, unread_count, items}`, `orders{counts, items}`,
  `payments{totals[{status,count,total_amount}], items}`, `deliveries{counts by shipment status, items}`,
  `demand_requests{counts, items(with offer_count)}`.
- `GET /dashboards/admin` (role `admin`, `:99`): only the sections the admin holds a permission for:
  `pending_approvals{count,items}`, `flagged_images{count,items}`, `reports{count,items}`, `open_complaints{count,items}`,
  `refunds{counts,items}`, `payouts{counts,items}`, `payment_discrepancies{count,items}`,
  `aggregation_progress{counts,items}` (this one needs `logistics`).
- `GET /dashboards/logistics` (permission `logistics`, `:115`): `awaiting_delivery_plan{count,items}`,
  `awaiting_assignment{count,items}`, `pickups{run_counts, count, items}`, `shipments{counts}`,
  `delivery_exceptions{count,items}`, `threshold_notices{unread_count,items}`.
- `GET /dashboards/general` (role `general_user` only, `:133`): `profile`, `applications[]` (latest per kind).
- Possible without backend change: bar or donut of listings, orders, offers, demand requests, shipments, runs and
  payments by status (counts), payout amount per status, admin queue sizes, aggregation pools by status.
- Not possible: income per month or sales per day (no series anywhere); "orders by status" for the admin (the admin
  dashboard has no orders section); farmer card "open demand requests nearby" (only the farmer's own offers);
  buyer card "to accept" (counts group by `order_status`, not `acceptance_status`); logistics "runs today"
  (`run_counts` is by status, not by date); farmer card "orders needing action" is only `orders.counts.requested`.
- Admin JSON reports (`/admin/reports-export/*`) return `{ from, to, items }`, unpaged, up to 50 000 rows, else 422
  `REPORT_TOO_LARGE` (`controllers/reportExportController.js:9-33`). Range max 366 days
  (`config/reportExports.js`). A date-grouped chart from these rows is possible.

### 6. Start payment and verify
- `POST /orders/:id/payments` body: `{ snapshot_version, policy_versions: { cancellation, adjustment } }`
  (`validators/paymentValidator.js:13-22`). Settlement is not sent.
- Response 201: `{ payment, redirect_url, resumed: false }` (`controllers/paymentController.js:98-102`). When an open
  attempt exists: 200 `{ payment, redirect_url, resumed: true }` (`:62`, `:73-76`). `payment` = `{ id, order_id,
  attempt_no, gateway, merchant_ref, provider_txn_id, amount, currency, status, is_late, late_resolution,
  initiated_at, verified_at, updated_at }` (`models/paymentModel.js:10-12`). No `order_number`.
- `redirect_url` is always present and absolute: `${APP_URL}/payments/fake/<merchant_ref>`
  (`services/fakePaymentGateway.js:57, 131`); the call fails with 503 `PAYMENT_GATEWAY_UNAVAILABLE` if a gateway gives
  none (`services/paymentGatewayService.js:81-85`). Gateway `off` gives an error from `requirePaymentGateway`.
- Fake complete: `POST /fake-gateway/sessions/:merchant_ref/complete`, body `{ outcome }` with `success`, `failure`
  or `cancelled` (not only two). Response `{ merchant_ref, status, provider_txn_id, changed, webhook }`
  (`controllers/fakeGatewayController.js`). No amount, no order id, no order number.
- Verify `POST /payments/:id/verify` (`controllers/paymentController.js:135-162`): `{ outcome, payment, order: { id,
  order_number, order_status, payment_status }, redirect_url }`. `outcome` is one of `applied`, `pending`, `closed`,
  `late`, `refused`, `duplicate`, `ignored` (`config/payments.js:54-62`). `refused` is thrown as 409 `PAYMENT_MISMATCH`.
- `GET /orders/:id/checkout` gives `order_number`, `snapshot_version`, `enabled`, `blocked_reasons[]`,
  `payment_in_progress`, `payment_deadline_at`, `currency`, `item`, `lines`, `total_payable` (null until the delivery plan
  exists), `delivery`, `policies` (`services/checkoutService.js:113-145`).
- Page lacks: amount and order number on the payment page (see problem P1 and P2).

### 7. Notification `type` values and `params`
Every row also has `entity_type` and `entity_id` (use them for the link). "order base" = `{ order_id, order_number }`.
- Orders (order base + extras): `order.requested`; `order.accepted` + `order_status`, `payment_deadline_at`;
  `order.rejected`; `order.changes_proposed` + `proposal_id`, `deadline_at`; `order.changes_confirmed` + `snapshot_version`,
  `order_status`; `order.changes_declined`; `order.cancelled` + `cancelled_by` (`buyer|farmer|staff`), optional `cause`
  (`aggregation_shortfall`); `order.expired`; `order.changes_expired`; `order.delivery_plan_set` and
  `order.delivery_plan_updated` (buyer: `snapshot_version`, `delivery_charge`, `discount`, `total_payable`; farmer:
  `pickup_window_start`, `pickup_window_end`; both with `created`); `order.paid` + `payment_id`, `amount`, `late`
  or `extra`; `order.payment_expired`; `order.cancellation_requested` + `cancellation_request_id`, `requested_by`;
  `order.cancellation_approved`, `order.cancellation_rejected`; `order.ready_for_pickup`; `order.delivery_accepted`,
  `order.delivery_auto_accepted`.
- Aggregation: `order.aggregation_confirmed` + `payment_deadline_at`; `order.aggregation_shortfall` + `total_kg`,
  `threshold_kg`, `answer_by`; `order.aggregation_waiting` + `wait_until`; `order.aggregation_expired` +
  `shortfall_choice`. Staff: `aggregation.threshold_reached` + `pool_id`, `district_id`, `crop_id`, `total_kg`,
  `threshold_kg`, `confirmed_order_count`; `aggregation.pool_reduced`, `aggregation.pool_restored` (+ order base).
- Payment: `payment.failed` + `payment_id`, `status`; `payment.late_refund_required` + `payment_id`, `amount`. Staff:
  `payment.late_received`, `payment.discrepancy` (`payment_id`, order base, `amount`).
- Delivery: `shipment.assigned`, `shipment.run_cancelled`, `shipment.pickup_failed`, `shipment.picked_up`,
  `shipment.in_transit`, `shipment.delivery_attempted`, `shipment.delivered`, `shipment.rescheduled`,
  `shipment.exception` (staff: `shipment_id` + order base). Adjustments: `quantity_adjustment.recorded`,
  `.decision_needed` (+ `extra_charge`), `.approved`, `.declined`, `.extra_paid`, each with `adjustment_id`,
  `ordered_qty`, `actual_qty`, and `kind`, `within_tolerance`, `price_adjustment`, `extra_charge`, `amount_due` when
  present.
- Complaints: `complaint.created` (+ `type`), `complaint.response_added` (+ `author_role`), `complaint.resolved`; all
  with `complaint_id`, order base.
- Money: `refund.requested|approved|processed|failed` (`refund_id`, order base, `amount`); `payout.pending|processing|
  paid|failed|reversed` (`payout_id`, order base, `amount`); `payout_method.verified|rejected` (`payout_method_id`,
  `account_last4`, `reason` when rejected). Staff: `cancellation_request.created`, `order.cancelled_after_payment`
  (`delivery_status`, `restocked`), `settlement.recovery_needed` (`settlement_id`, `net_payable`, `paid_out`).
- Account and content: `application.approved|rejected|correction_requested` (`kind`, `reason` when given);
  `verification.withdrawn`, `account.suspended|banned|reinstated` (`reason`); `listing.approved|rejected|
  changes_requested|removed` (`reason` when given); `report.resolved` (`status`); `message.received`
  (`conversation_id`, `sender_id`).
- Demand: `demand_offer.received|updated|withdrawn|listing_linked|removed`, `demand_request.removed`
  (`demand_id`, `offer_id`, `reason` on removals). Support: `support.reply_added`, `support.status_changed` (`status`),
  `support.assigned` (all `support_request_id`).
- Source of constants: `config/{orders,payments,aggregation,delivery,complaints,refunds,payouts,demand,support}.js`;
  literal strings in `services/applicationService.js:113-117`, `accountService.js:19-30`,
  `listingModerationService.js:126-182`, `reportService.js:99`, `conversationService.js:24`.
  Exact extra params were read for orders, payments, aggregation, payouts, refunds, adjustments; for the rest I read the
  call sites only partly. The i18n step must grep `notifyUser|notifyStaff` once to confirm.

### 8. `GET /orders/:id` for the action panel
- Present (`models/orderModel.js:45-60, 87-99`, `services/orderService.js:305-349`): `id`, `order_number`, `my_role`,
  `order_status`, `payment_status`, `delivery_status`, `acceptance_status`, `acceptance_deadline_at`,
  `inspection_ends_at`, `payment_deadline_at`, `change_confirm_deadline_at`, `aggregation_deadline_at`, `counterpart`
  (public profile), `snapshot_version`, item and money fields, `policy_versions`, `delivery_plan`, `pending_change`
  (`{ id, quantity, unit_price, delivery_date, deadline_at, created_at }` or `null`), `refund_total`, timestamps.
- Money by role: the buyer gets `platform_charge`, `delivery_charge`, `discount`, `total_payable`; the farmer gets
  `commission_rate` and none of those (`orderService.js:287-288`). The farmer has no order total in lists or detail.
- Missing from the order payload (each is reachable another way, so no backend change is strictly needed):
  pending quantity adjustment id and buyer decision (use `GET /orders/:id/pickup-record` -> `quantity_adjustment`
  `{ id, buyer_decision, extra_charge }`); shortfall question (use `GET /orders/:id/aggregation` -> `can_choose_shortfall`,
  `shortfall_answer_by`); open payment attempt (use `GET /orders/:id/checkout` -> `payment_in_progress`).
- Missing and no other route: whether a cancellation request is already pending for this order. Only
  `POST /orders/:id/cancellation-requests` exists for parties (`routes/orderRoute.js:148`); order status
  `cancellation_requested` is the only hint, and it is set only when approved or pending (see Backend gaps).
- The detail shows the buyer's note and `delivery_address` (the farmer gets place fields only).

### 9. Screens that ask for something the validators do not take
See problems P5 to P9 below. Verified filters: browse (`q`, `district_id`, `upazila_id`, `crop_id`,
`validators/listingBrowseValidator.js:14-19`), admin users (`q`, `role`, `status`), audit (`actor_id`, `entity_type`,
`entity_id`, `action`, `from`, `to`), applications (`kind`, `status`), demand board (`district_id`, `crop_id`), admin
listings (`status`, `has_pending_revision`), shipments (`status`, `run_id`, `order_status`), price entries
(`price_type`), runs (`partner_id`, `run_date`, `status`), logistics orders (`stage`). Not accepted: orders list
beyond one `status`; farmer listings beyond paging.

### 10. Conflicts between `frontend/CLAUDE.md` and the backend
See problems P3, P4, P10, P11, P12.

## Part 2. Problems in the plan

High
- **P1. Payment redirect logic never reaches `/pay/:merchantRef`.** Section 2 and step 10 say "external redirect URL
  goes there, otherwise own page `/pay/:merchantRef`". The fake gateway always returns `${APP_URL}/payments/fake/<ref>`.
  Fix: make the route `/payments/fake/:merchantRef`; after start, if the URL's origin equals the app's origin, navigate
  by path, else `location.assign`; remove the "otherwise" branch. Keep the page generic ("Secure Payment") as now.
- **P2. The payment page has no amount or order number.** The complete endpoint returns neither and there is no
  `GET payment by merchant_ref`. Fix: after start, save `{ merchant_ref, amount, currency, order_id, order_number }` in
  `sessionStorage` (not secret) and fall back to a page without amount on reload; list the gap under Backend gaps.
- **P3. The 401 handler will loop or misfire.** `POST /auth/login` returns 401 `INVALID_CREDENTIALS` and
  `POST /auth/refresh` returns 401 `INVALID_REFRESH_TOKEN`; "on a 401, refresh once" would refresh on a wrong password
  and on a failed refresh. Fix: refresh only when `code === 'UNAUTHENTICATED'` and the URL is not under `/auth/`.
- **P4. Socket reconnect uses a stale token.** The server drops the socket at token expiry; socket.io reconnects with
  the old `auth` object. Fix: step 2 uses `auth` as a callback, listens for `disconnect` and `connect_error`
  (`UNAUTHENTICATED`), runs the shared refresh, then connects; and uses the API origin in production.
- **P5. Deployment plan (step 21) is too thin and the default will not work.** Missing: `COOKIE_SAMESITE=none`,
  `TRUST_PROXY`, `APP_URL` as the frontend URL, socket URL, and the public-suffix cookie risk (Facts 2). Fix: decide
  same-site custom domain or proxy rewrite before step 4, not at step 21, and test refresh-after-reload on the deployed
  setup once early.

Medium
- **P6. `/home` is "reachable by any role" but `GET /dashboards/general` is `general_user` only** (403 otherwise).
  Fix: `/home` shows the general dashboard only for `general_user`; others redirect to their home.
- **P7. Orders list tabs ("needs my action", "in progress", "completed", "closed") cannot be filtered on the
  server.** `GET /orders` takes one `status` plus paging (`validators/orderValidator.js:64`). Fix: tabs map to a single
  `order_status` value (`requested`, `awaiting_payment`, `confirmed`, `completed`, `cancelled`...), or filter within the
  loaded page and say so; log "multi-status filter" as a backend gap.
- **P8. Farmer listings status tabs have no server filter** (`GET /farmers/me/listings` takes paging only,
  `validators/listingValidator.js:98`). Fix: one list with a status badge, a client filter on the current page, and counts
  from `/dashboards/farmer`; or a backend gap.
- **P9. Dashboard cards and charts the data cannot back** (Facts 5): farmer "open demand requests nearby", buyer
  "to accept", logistics "runs today", admin "pie of orders by status", monthly income. Fix: step 12, 13, 15, 20 text
  lists only the supported cards; the others go to Backend gaps.
- **P10. Farmer sees no order total.** Steps 9 and 11 show "total" on order cards for both roles. Fix: farmer sees
  `subtotal` (item value); buyer sees `total_payable` (null before the delivery plan on checkout).
- **P11. Pending cancellation request and open payment are not on the order payload.** Step 10 expects the page to show
  "cancellation requested". Fix: use `order_status = cancellation_requested` for the state and the 409 on a duplicate
  request; read `payment_in_progress` from checkout; adjustment id from `pickup-record`; shortfall from
  `aggregation.can_choose_shortfall`. Document this "order panel data sources" table in step 9.
- **P12. Error states missing in CLAUDE.md.** 403 is overloaded: `FORBIDDEN`, `ACCOUNT_SUSPENDED`, `EMAIL_NOT_VERIFIED`,
  `ACCOUNT_BANNED`, `ORIGIN_NOT_ALLOWED`; 503 `PAYMENT_GATEWAY_UNAVAILABLE`; 409 `PAYMENT_MISMATCH`,
  `PAYMENT_IN_PROGRESS`. Fix: add a code-to-screen table to step 2 (`errors.<CODE>` keys) and a suspended-account page.
- **P13. Cursor lists are not in CLAUDE.md** (only paged). Fix: add `{ items, next_cursor }` and "treat ids as strings"
  to the API rules; messages arrive newest first.
- **P14. `Secure` cookie and Safari in development.** Hard-coded `secure: true` fails on `http://localhost` in Safari.
  Fix: note it in step 1's hand-off ("use Chrome or Firefox for dev") or run Vite with local HTTPS.
- **P15. Role name.** Plan says "logistics operator" and `RequireRole(roles)`; the value is `logistics_operator`. Fix: one
  `ROLES` constant in `lib/` with backend values.

Low
- **P16. Step 1 does not list `GET /health`-style smoke checks or env for the socket URL.** Fix: add `VITE_SOCKET_URL`
  (default same origin) to `.env.example`.
- **P17. Photo upload limits** are read from `GET /listing-upload-rules` in CLAUDE.md but the farmer listing form
  (step 7) fetches it only in step 7; the `FileUploader` built in step 5 needs the rules for applications too. Fix:
  `FileUploader` takes limits as props; step 5 uses the application limits from the validator.
- **P18. Report export preview can return 50 000 rows.** Fix: step 19 limits the on-screen table to the first 200 rows
  and asks for a shorter range on 422 `REPORT_TOO_LARGE`.
- **P19. `GET /orders` and others have no sort or search**; fine, but the plan implies search on admin orders: the
  validator offers `status`, `payment_status`, `user_id`, `order_number` (`models/orderModel.js:129-132`). Use them.
- **P20. Notification text map** (Facts 7) is bigger than "a text per type"; many types need `params` formatting
  (money, dates, reasons). Fix: step 5 builds the map for all types above and a fallback text for unknown types.

## Build order, step size, missing pieces

Build order
- Step 2 needs the shared refresh and socket decisions (P3, P4, P5) before step 4 can be tested; resolve deployment
  early.
- Step 3 builds `DataTable`, `Pagination`, `ConfirmDialog`, `ReasonDialog` but not `FileUploader` (step 5),
  `PhotoGallery` and `ReportDialog` (step 6): fine. Step 8 (chat) uses `ReportDialog` from step 6: ok.
- Step 6 "Order" and "Chat" buttons are shown disabled until steps 8 and 9: fine.
- Step 9 needs the checkout page link (step 10) and policy acknowledgements: fine, but the order page's panel needs the
  data sources in P11 from step 9 on.
- Step 12 (payouts) is built before step 13 and 11's farmer settlement card: ok.
- Step 16 needs `ReportDialog` from step 6 and the transcript flow from step 8: ok.
- Admin and logistics steps 15-20 are independent of 12-14; they could be built right after step 11 if admin approvals
  are needed to test farmer flows by hand (farmer and buyer approval needs `/admin/applications`, step 16). Move step 16's
  applications screen (only `/admin/applications` and its detail) before step 5's hand test, or use Postman for approval.
  This is the one real ordering gap.

Steps too big for one Sonnet session
- Step 7 (listing wizard with photos, AI result, reorder, edit split): split into 7a list and detail, 7b create wizard,
  7c edit and photos.
- Step 9 (order form plus nine actions): split into 9a create and list, 9b detail and accept, reject, cancel, 9c
  propose, confirm, decline, shortfall.
- Step 10 (checkout, fake gateway, result, payments list, cancellation): split into 10a checkout and pay pages, 10b
  payments, invoices, refunds, cancellation.
- Step 11 (pickup, delivery, receipt, acceptance, complaints, settlement): split into 11a farmer pickup and delivery
  cards, 11b buyer receipt, accept, adjustment, 11c complaints and settlement.
- Step 17 (ten master-data pages): split into 17a catalogue (crops, units, locations, markets), 17b settings, policies,
  promotions, 17c prices, coverage, aggregation.
- Step 18 (six admin money screens) and step 20 (nine logistics screens, field-use forms): split in two each.
- Step 1 is large but mostly installation; keep, but move `/dev/ui` and the shadcn component installs to a 1b.

Missing for production quality
- Order of notification map and error code map (P12, P20) as a tested table.
- Session handling: refresh failure on startup versus network failure (do not log out on a network error); multi-tab
  logout (broadcast channel or `storage` event); idle timeout is not needed.
- Route-level error boundary with a retry and a "report problem" link to support.
- Accessibility: focus after route change, labelled forms, dialogs with focus trap (shadcn gives most), colour contrast
  check in `/dev/ui`.
- Performance: route-level code splitting is planned; add image `loading="lazy"`, `srcset` from the Cloudinary URLs if
  the backend gives them, and a bundle-size check in step 21.
- Security headers on the static host (CSP with the API and Google origins, `frame-ancestors`), and `Referrer-Policy`.
  The backend uses `helmet` for the API only.
- PWA or install is out of scope; say so.
- Error reporting: none planned. Add a small hook point (`reportError`) even if it only logs in development.
- E2E: unit and MSW tests only. Add 3 Playwright smoke tests (login, order to payment, farmer accept) after step 11, or
  state that manual testing replaces them.
- Time zone and digits: `Intl` with `bn-BD` needs a check in Safari; add a fallback test in step 1.
- Payment retry and double-submit: disable the pay button until the response, and treat `resumed: true` as success.

## Part 3. Backend gaps

Needed by the plan as written (backend change or accept the workaround):
1. Payment page data: `GET /payments/by-ref/:merchant_ref` (buyer only) or `order_number` and `amount` in the fake
   complete response. Workaround: `sessionStorage` at start (P2).
2. Pending cancellation request on the order: `pending_cancellation_request` (id, requested_by, created_at) in
   `GET /orders/:id`, or `GET /orders/:id/cancellation-requests`.
3. Order panel convenience: `pending_quantity_adjustment_id`, `payment_in_progress` and `can_choose_shortfall` in
   `GET /orders/:id`. Workaround: three extra reads (P11).
4. Orders list filter: several statuses and `acceptance_status`, or a `needs_my_action=true` flag, for the tabs.
5. Farmer listings: `status` filter and counts on `GET /farmers/me/listings`.
6. Dashboards: farmer `income_by_month`; buyer `to_accept` count; logistics runs for today; farmer nearby open demand
   count; admin orders-by-status. All optional; the plan already builds without them.
7. Login payload has no `permissions`; one extra `GET /users/me` per session start. Optional.
8. Deployment: a documented same-site setup, or a decision on `COOKIE_SAMESITE=none`; `secure: true` cannot be turned
   off for local Safari. Optional.

