# HarvestX API notes for the frontend

Facts read from `backend/src` (paths below are under it). Use them with the validators and controllers of the
endpoint you build. The Postman collection has request bodies and test scripts, not saved responses; real response
shapes come from the backend code and this file. If code and this file disagree, the code wins: tell me.
Success: `{ success, message, payload }`. Error: `{ success: false, code, message, errors: [{ field, message }] }`
(`middlewares/errorHandler.js`, `validate.js`). Error responses have no `payload`.

## 1. Auth
- Login, Google login, refresh all return `payload = { access_token, token_type: "Bearer", expires_in: 900, user }`,
  `user = { id, email, full_name, role, account_status, preferred_language }` (`authController.js:64-88`). No
  `permissions`, no profiles: call `GET /users/me` after every login and refresh (gives `permissions`,
  `farmer_profile`, `buyer_profile`, `latest_application`).
- Login 200; Google 201 for a new user else 200; refresh 200. Register 201, no payload. Verify, resend, forgot,
  reset, logout: no payload.
- Roles: `general_user`, `farmer`, `buyer`, `admin`, `logistics_operator` (`config/staff.js`). Staff permissions:
  `approvals`, `listing_moderation`, `reports`, `refunds`, `payouts`, `price_entries`, `master_data`, `settings`,
  `reconciliation`, `logistics`, `user_management`, `audit_view`. Account statuses: `pending_email_verification`,
  `active`, `suspended`, `banned`, `deactivated`.
- Error codes:

| Status | Code | Where |
|---|---|---|
| 401 | `INVALID_CREDENTIALS` | login |
| 403 | `EMAIL_NOT_VERIFIED`, `ACCOUNT_BANNED`, `ACCOUNT_DEACTIVATED` | login |
| 409 | `GOOGLE_ACCOUNT_MISMATCH` | login, Google login |
| 401 | `INVALID_REFRESH_TOKEN` | refresh (cookie missing or bad; the cookie is not cleared) |
| 401 | `UNAUTHENTICATED` | any route, access token missing, expired or bad (`authenticate.js:54`) |
| 403 | `ACCOUNT_SUSPENDED` | commercial writes (`authorize.js:51`); a suspended user can log in and read |
| 403 | `ORIGIN_NOT_ALLOWED` | `POST /auth/refresh`, `POST /auth/logout` when `Origin` is not in `CORS_ORIGINS` |
| 429 | `RATE_LIMITED` | any rate-limited route |

- Two tabs refreshing with the same cookie within 10 s are both accepted (`config/auth.js`).

## 2. Cookie and origin
- Cookie `refresh_token`, path `/api/v1/auth`, `httpOnly`, `secure: true` (always, also in development),
  `sameSite` from `COOKIE_SAMESITE` (`strict` default, `lax`, `none`), 30 days (`authController.js:45-50`).
- `CORS_ORIGINS`: comma list of exact origins, no path, no `*`. Used by CORS, `checkOrigin` and the socket.
  `checkOrigin` only runs on refresh and logout: an `Origin` header not in the list gives 403; no header passes.
- `APP_URL` builds email links and the payment page URL: it must be the frontend origin.
- Local: Vite proxy, `CORS_ORIGINS` and `APP_URL` both `http://localhost:5173`. `Secure` on `http://localhost` works in
  Chrome, Edge, Firefox, not Safari. Deployment options: `FRONTEND_PLAN.md`, section "Deployment".

## 3. Lists
- Paged: `{ items, pagination: { page, limit, total, total_pages } }`; default limit 20, max 100.
- Cursor: `{ items, next_cursor }`; `next_cursor` is the `id` of the last item or `null`. Ids are bigint text: keep them
  as strings. Cursor lists: notifications, conversation messages (newest first, reverse for display), order history,
  stock movements, admin transcript read. `GET /conversations` is paged.
- Not accepted by the server: `GET /orders` filters other than one `status`; `GET /farmers/me/listings` anything but
  paging. Admin orders take `status`, `payment_status`, `user_id`, `order_number`. Order statuses: `requested`,
  `changes_proposed`, `awaiting_aggregation`, `awaiting_payment`, `confirmed`, `completed`, `cancellation_requested`,
  `cancelled`, `rejected`, `expired`. Payment statuses: `unpaid`, `pending`, `paid`, `partially_refunded`, `refunded`.

## 4. Socket
- `io(origin, { auth: (cb) => cb({ token }) })`; server reads `handshake.auth.token`; never the query string.
  Failure: `connect_error` with `err.data.code` `UNAUTHENTICATED` or `SERVER_ERROR`. `Origin` must be in `CORS_ORIGINS`.
- The server closes the socket when the access token expires: refresh, then reconnect. Clients send nothing.
- `message.created`: `{ id, conversation_id, sender_id, body, was_masked, created_at }`, to buyer and farmer, sender included.
- `notification.created`: `{ id, type, params, entity_type, entity_id, read_at, created_at }`.

## 5. Dashboards (list limit 5)
- `/dashboards/farmer`: `listings{counts{status:n}, items}`, `inquiries{total, unread_count, items}`,
  `orders{counts{order_status:n}, items}`, `payouts{totals[{status,count,total_amount}], items}`, `demand_offers{counts, items}`.
- `/dashboards/buyer`: `conversations{total, unread_count, items}`, `orders{counts, items}`,
  `payments{totals[{status,count,total_amount}], items}`, `deliveries{counts, items}`, `demand_requests{counts, items}`.
- `/dashboards/admin`: only sections the admin has a permission for: `pending_approvals`, `flagged_images`, `reports`,
  `open_complaints` (each `{count, items}`), `refunds`, `payouts` (`{counts, items}`), `payment_discrepancies`
  (`{count, items}`), `aggregation_progress` (`{counts, items}`, needs `logistics`).
- `/dashboards/logistics`: `awaiting_delivery_plan`, `awaiting_assignment`, `delivery_exceptions` (`{count, items}`),
  `pickups{run_counts, count, items}`, `shipments{counts}`, `threshold_notices{unread_count, items}`.
- `/dashboards/general` (role `general_user` only, 403 otherwise): `profile`, `applications[]`.
- No time series anywhere, no orders section for admin, no `acceptance_status` counts. See "Backend gaps (later)".
- Admin JSON reports `/admin/reports-export/*`: `{ from, to, items }`, unpaged, 422 `REPORT_TOO_LARGE` above 50 000 rows,
  range up to 366 days.

## 6. Payments
- `POST /orders/:id/payments` body `{ snapshot_version, policy_versions: { cancellation, adjustment } }`. 201
  `{ payment, redirect_url, resumed: false }`; 200 with `resumed: true` when an attempt is open. `payment` has `id`,
  `order_id`, `attempt_no`, `gateway`, `merchant_ref`, `provider_txn_id`, `amount`, `currency`, `status`, `is_late`,
  `late_resolution`, `initiated_at`, `verified_at`, `updated_at`. No order number.
- `redirect_url` is absolute: `${APP_URL}/payments/fake/<merchant_ref>`. Errors: 503 `PAYMENT_GATEWAY_UNAVAILABLE`, 503
  `PAYMENT_GATEWAY_OFF`, 409 `PAYMENT_IN_PROGRESS`, 409 `POLICY_VERSION_MISMATCH`.
- `POST /fake-gateway/sessions/:merchant_ref/complete` body `{ outcome: success | failure | cancelled }` returns
  `{ merchant_ref, status, provider_txn_id, changed, webhook }`: no amount, no order id.
- `POST /payments/:id/verify` returns `{ outcome, payment, order: { id, order_number, order_status, payment_status },
  redirect_url }`. `outcome`: `applied` (paid now), `duplicate` (already applied or closed), `pending` (still open;
  `redirect_url` set), `closed` (attempt failed or cancelled), `late` (arrived too late: refund path), `ignored` (nothing
  changed), `refused` (sent as 409 `PAYMENT_MISMATCH`). Decide success from `order.payment_status === 'paid'`.
- `GET /orders/:id/checkout`: `order_number`, `snapshot_version`, `enabled`, `blocked_reasons[]`, `payment_in_progress`,
  `payment_deadline_at`, `currency`, `item`, `lines`, `total_payable` (null before the delivery plan), `delivery`, `policies`.

## 7. Notification types and params
Every row has `entity_type` and `entity_id` (use them for the link). Order base = `{ order_id, order_number }`.
Confirmed from code: orders, payments, aggregation, refunds, payouts, adjustments (names and extras), and the
call sites of complaints, demand, support, report, application, message. NOT confirmed: exact extras of
`shipment.*`, `settlement.recovery_needed`, `verification.withdrawn`, `account.*`, `listing.*` (literal strings in
`accountService.js`, `listingModerationService.js`); the notification step greps `notifyUser|notifyStaff` for them.
- Orders (+ order base): `order.requested`; `order.accepted` (`order_status`, `payment_deadline_at`); `order.rejected`;
  `order.changes_proposed` (`proposal_id`, `deadline_at`); `order.changes_confirmed` (`snapshot_version`,
  `order_status`); `order.changes_declined`; `order.cancelled` (`cancelled_by` buyer|farmer|staff, `cause` optional);
  `order.expired`; `order.changes_expired`; `order.delivery_plan_set`, `order.delivery_plan_updated` (buyer:
  `snapshot_version`, `delivery_charge`, `discount`, `total_payable`; farmer: `pickup_window_start`,
  `pickup_window_end`); `order.paid` (`payment_id`, `amount`); `order.payment_expired`; `order.cancellation_requested`
  (`cancellation_request_id`, `requested_by`); `order.cancellation_approved`; `order.cancellation_rejected`;
  `order.ready_for_pickup`; `order.delivery_accepted`; `order.delivery_auto_accepted`.
- Aggregation: `order.aggregation_confirmed` (`payment_deadline_at`); `order.aggregation_shortfall` (`total_kg`,
  `threshold_kg`, `answer_by`); `order.aggregation_waiting` (`wait_until`); `order.aggregation_expired`
  (`shortfall_choice`). Staff: `aggregation.threshold_reached`, `aggregation.pool_reduced`, `aggregation.pool_restored`.
- Payment: `payment.failed` (`payment_id`, `status`); `payment.late_refund_required` (`payment_id`, `amount`). Staff:
  `payment.late_received`, `payment.discrepancy`.
- Delivery: `shipment.assigned|run_cancelled|pickup_failed|picked_up|in_transit|delivery_attempted|delivered|
  rescheduled|exception`; `quantity_adjustment.recorded|decision_needed|approved|declined|extra_paid` (`adjustment_id`,
  `ordered_qty`, `actual_qty`, more when present).
- Complaints (+ `complaint_id`, order base): `complaint.created` (`type`), `complaint.response_added` (`author_role`),
  `complaint.resolved`.
- Money: `refund.requested|approved|processed|failed` (`refund_id`, `amount`); `payout.pending|processing|paid|failed|
  reversed` (`payout_id`, `amount`); `payout_method.verified|rejected` (`account_last4`, `reason`). Staff:
  `cancellation_request.created`, `order.cancelled_after_payment`, `settlement.recovery_needed`.
- Account and content: `application.approved|rejected|correction_requested` (`kind`, `reason` when given);
  `verification.withdrawn`; `account.suspended|banned|reinstated` (`reason`); `listing.approved|rejected|
  changes_requested|removed` (`reason` when given); `report.resolved` (`status`); `message.received` (`conversation_id`,
  `sender_id`).
- Demand and support: `demand_offer.received|updated|withdrawn|listing_linked|removed`, `demand_request.removed`
  (`demand_id`, `offer_id`, `reason` on removals); `support.reply_added`, `support.status_changed` (`status`),
  `support.assigned` (all `support_request_id`).

## 8. `GET /orders/:id`
- Fields: `id`, `order_number`, `my_role`, `order_status`, `payment_status`, `delivery_status`, `acceptance_status`,
  `acceptance_deadline_at`, `inspection_ends_at`, `payment_deadline_at`, `change_confirm_deadline_at`,
  `aggregation_deadline_at`, `counterpart`, `snapshot_version`, item and money fields, `policy_versions`,
  `delivery_plan`, `pending_change` (`{ id, quantity, unit_price, delivery_date, deadline_at, created_at }` or null),
  `refund_total`, timestamps.
- Buyer gets `platform_charge`, `delivery_charge`, `discount`, `total_payable`; farmer gets `commission_rate` and sees
  `subtotal` only (item value). List rows use the same rule (`orderService.js:302`): the farmer has no total.
- Not on the order: pending quantity adjustment, open payment attempt, shortfall question, pending cancellation request.
  Where to read them: `FRONTEND_PLAN.md`, FE-Step 13, "Order panel data sources". Shapes:
  `GET /orders/:id/pickup-record` gives `{ pickup_record | null, quantity_adjustment | null }`, the adjustment being
  `{ id, kind, ordered_qty, actual_qty, within_tolerance, extra_charge, buyer_decision, price_adjustment }`;
  `GET /orders/:id/aggregation` gives `{ applies, threshold_kg, total_kg, pool_status, aggregation_deadline_at,
  shortfall: { deadline_passed, can_choose, answer_by, choice, wait_until } }`.
- The buyer sees `delivery_address` and note; the farmer sees place fields only.
