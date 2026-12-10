# HarvestX API Plan

Every HTTP endpoint, module by module. Sources: `SRS.md`, `CLAUDE.md`, `schema.sql`, `schema_extras.sql`,
`seed.sql`. Where this plan and the schema disagree, the schema wins.

## 0. How to read this

- All paths are under `/api/v1`, except `/health` and `/ready`.
- JSON fields and query parameters are snake_case. Success and error shapes follow `CLAUDE.md`.
- **Paged** means `page` and `limit` (default 20, max 100). **Cursor** means a cursor on `id`.
- `/admin/...` paths are for administrators, `/logistics/...` paths for operations staff.
- Action paths such as `/accept` or `/pause` are state changes.
- **Step** is the build-order step (section 17) that first builds the row. Later steps may extend it, for example
  chats from offers (step 21) or aggregation on accept (step 14).

### Who

| Code | Meaning |
|---|---|
| Public | No login. |
| Any | Any logged-in user whose account may log in. |
| GU | General user. |
| Farmer | `role = farmer` with a `farmer_profiles` row. |
| Buyer | `role = buyer` with a `buyer_profiles` row. |
| Owner / Party | The record's owner, or the order's or chat's buyer or farmer. Anyone else gets 404. |
| Farmer (own) | On an order row: the order's farmer, whatever their current role (decision 19). Exception: accept and propose-changes act on a `requested` order, which is not in progress, so they also need `role = farmer`. |
| Buyer (own) | On an order row: the order's buyer. |
| † | A withdrawn farmer must still have access to this row (decision 19). |
| Admin(p) | Admin holding staff permission `p`. |
| Staff(p) | Admin or logistics operator holding permission `p`. |
| +Active | `requireActiveAccount`: suspended users are refused (FR-2e). |
| +RL | Rate limited (FR-40c). |

### Rules for every row

- Role, account status, permissions and ownership are enforced on the server for every request (FR-2b).
- Every authenticated request also reads `users` and `staff_permissions` (role, status, permissions). The
  Reads column does not repeat this.
- Writes are inserts or updates. Append-only tables only ever get inserts.
- Status history, stock movements, audit entries and notifications are written in the same transaction as the change.
- Every model query on user-owned data filters by the owner id from `req.user`, never from the request. Every such
  endpoint has a test that a different user gets 404.
- `—` means no table.

---

## Module 1: Authentication and Accounts (FR-1 to FR-4)

### 1.1 Auth

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| POST | `/auth/register` | Public +RL | FR-1b, FR-1e, FR-1g, FR-2c | `users` | `users`, `auth_tokens` | Same response whether or not the email exists. Email sent after COMMIT. | 2 |
| POST | `/auth/verify-email` | Public +RL | FR-1b | `auth_tokens` | `auth_tokens`, `users` | Single use; account becomes `active`. | 2 |
| POST | `/auth/verify-email/resend` | Public +RL | FR-1b | `users` | `auth_tokens` | Marks older tokens used. | 2 |
| POST | `/auth/login` | Public +RL | FR-1b, FR-36e | `users` | `user_sessions`, `users` | Refuses unverified, banned and deactivated accounts. Returns access token, sets refresh cookie. | 2 |
| POST | `/auth/google` | Public +RL | FR-1a, FR-1d, FR-1g, FR-2c | `users` | `users`, `user_sessions` | Verify ID token before the transaction. Linking to an unverified password account clears its password. | 3 |
| POST | `/auth/refresh` | Public (cookie) +RL | FR-1a, FR-1b | `user_sessions`, `users` | `user_sessions` | Rotates the token. Origin check. | 2 |
| POST | `/auth/logout` | Any (cookie) | FR-1c | `user_sessions` | `user_sessions` | Revokes this session. Origin check. | 2 |
| POST | `/auth/forgot-password` | Public +RL | FR-1d | `users` | `auth_tokens` | Same response for every address. A Google-only account gets an email saying to use Google. | 2 |
| POST | `/auth/reset-password` | Public +RL | FR-1d | `auth_tokens` | `auth_tokens`, `users`, `user_sessions` | Revokes all sessions. | 2 |

### 1.2 Profile and addresses

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/users/me` | Any | FR-2a, FR-3f, FR-35e | `users`, `farmer_profiles`, `buyer_profiles`, `role_applications` | — | Role, status, permissions, profile, latest application. | 4 |
| PATCH | `/users/me` | Any | FR-1e, FR-3f, FR-39a | `users` | `users` | `full_name`, `mobile_number`, `preferred_language`. Email and role cannot change here. | 4 |
| GET | `/users/me/addresses` | Any | FR-3g | `addresses`, `districts`, `upazilas` | — | Archived rows left out. | 4 |
| POST | `/users/me/addresses` | Any | FR-3g, FR-14f | `upazilas` | `addresses` | Not masked. One default per user. | 4 |
| PATCH | `/users/me/addresses/:id` | Owner | FR-3g | `addresses` | `addresses` | | 4 |
| POST | `/users/me/addresses/:id/archive` | Owner | FR-3g | `addresses`, `buyer_profiles` | `addresses` | No hard delete. | 4 |

### 1.3 Farmer and buyer applications

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| POST | `/applications/farmer` | GU +Active +RL | FR-2c, FR-3a, FR-3d, FR-40a, FR-40d | `role_applications`, `upazilas` | `role_applications`, `farmer_application_details`, `attachments`, `application_documents` | Multipart. Upload card images as `authenticated` first. Encrypt card number. A resubmission is a new row with `supersedes_id`. The applicant cannot read the documents back. | 6 |
| POST | `/applications/buyer` | GU +Active +RL | FR-2c, FR-4a, FR-4c, FR-4e | `role_applications`, `upazilas` | `role_applications`, `buyer_application_details`, `attachments`, `application_documents` | Documents optional. Same rules as above. | 6 |
| GET | `/applications/me` | Any | FR-3c, FR-4c, FR-35e | `role_applications`, `farmer_application_details`, `buyer_application_details` | — | Own history with status and reason. Card number as last 4 only. | 6 |
| GET | `/admin/applications` | Admin(approvals) | FR-3b, FR-4b, FR-36a | `role_applications`, `farmer_application_details`, `buyer_application_details` | — | Paged. Filter `status`, `kind`. | 6 |
| GET | `/admin/applications/:id` | Admin(approvals) | FR-3b, FR-3e, FR-4b | `role_applications`, details tables, `application_documents`, `attachments` | — | Includes mobile number. | 6 |
| GET | `/admin/applications/:id/documents/:attachment_id` | Admin(approvals) | FR-3e, FR-4e, FR-40d | `application_documents`, `attachments` | — | Short-lived signed URL. | 6 |
| POST | `/admin/applications/:id/approve` | Admin(approvals) | FR-3b, FR-4b, FR-36a, FR-36h, FR-37a | `role_applications`, details tables | `role_applications`, `users`, `farmer_profiles` or `buyer_profiles`, `addresses` (buyer), `audit_entries`, `notifications` | Lock the application; only from `pending`. Insert or update the profile: a withdrawn farmer who reapplies already has one. | 6 |
| POST | `/admin/applications/:id/reject` | Admin(approvals) | FR-3b, FR-4b, FR-36h | `role_applications` | `role_applications`, `audit_entries`, `notifications` | Reason required. | 6 |
| POST | `/admin/applications/:id/request-correction` | Admin(approvals) | FR-3b, FR-4b | `role_applications` | `role_applications`, `audit_entries`, `notifications` | Reason required. | 6 |

### 1.4 Users, suspensions and staff

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/admin/users` | Admin(user_management) | FR-36e | `users`, `farmer_profiles`, `buyer_profiles` | — | Paged. Filter by role, status, search. | 5 |
| GET | `/admin/users/:id` | Admin(user_management) | FR-1f, FR-36e | `users`, profiles, `account_restrictions` | — | Includes mobile number. | 5 |
| POST | `/admin/users/:id/suspend` | Admin(user_management) | FR-2e, FR-2f, FR-3h, FR-36e, FR-36h | `users` | `users`, `account_restrictions`, `audit_entries`, `notifications` | Listings drop out of `live_listings`. Orders in progress untouched. | 5 |
| POST | `/admin/users/:id/ban` | Admin(user_management) | FR-36e | `users` | `users`, `account_restrictions`, `user_sessions`, `audit_entries`, `notifications` | Revokes sessions. | 5 |
| POST | `/admin/users/:id/reinstate` | Admin(user_management) | FR-3h, FR-36e | `users` | `users`, `account_restrictions`, `audit_entries`, `notifications` | Listings return automatically. | 5 |
| POST | `/admin/users/:id/withdraw-verification` | Admin(approvals) | FR-3h, FR-36h | `users` | `users`, `audit_entries`, `notifications` | Reason required. Sets the role to `general_user`; listings drop out of `live_listings` unchanged. The farmer profile stays (decision 1). | 6 |
| GET | `/admin/staff` | Admin(user_management) | FR-2d, FR-36f | `users`, `staff_permissions` | — | Paged. | 5 |
| POST | `/admin/staff` | Admin(user_management) | FR-2d, FR-36f | `users` | `users`, `staff_permissions`, `auth_tokens`, `audit_entries` | Random unusable password hash plus a set-password email. | 5 |
| PUT | `/admin/staff/:id/permissions` | Admin(user_management) | FR-2d, FR-36f | `staff_permissions` | `staff_permissions` (insert, delete), `audit_entries` | Replaces the set. | 5 |
| POST | `/admin/staff/:id/deactivate` | Admin(user_management) | FR-2d, FR-36f | `users` | `users`, `user_sessions`, `audit_entries` | Cannot deactivate yourself. | 5 |
| POST | `/admin/staff/:id/reactivate` | Admin(user_management) | FR-36f | `users` | `users`, `audit_entries` | | 5 |

---

## Module 2: Navigation and Discovery (FR-5 to FR-7)

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/districts` | Any | FR-5a, FR-5e, FR-6b | `districts` | — | All 64, both languages. Not paged. | 4 |
| GET | `/districts/:id/upazilas` | Any | FR-5b, FR-6b | `upazilas` | — | Not paged. | 4 |
| GET | `/upazilas/:id/listings` | Any | FR-5c, FR-5e, FR-6d, FR-12d | `live_listings`, `crops`, `units`, `listing_photos`, `revision_photos` | — | Paged. | 10 |
| GET | `/upazilas/:id/retail-prices` | Any | FR-5d, FR-33a, FR-33b, FR-33c, FR-33d, FR-34d, FR-34e | `live_listings`, `current_price_entries`, `markets`, `crops`, `units`, `upazilas` | — | Retail type only; same district plus Dhaka reference markets. `price_kind: "retail"` in the payload. Empty list means "No recent price information". | 10 |
| GET | `/listings` | Any | FR-6a, FR-6b, FR-6c, FR-6d | `live_listings`, `crops`, `crop_aliases`, `units` | — | Paged. `q`, `district_id`, `upazila_id`, `crop_id`. Escape `%` and `_`. Unpriced listings included. | 10 |
| GET | `/listings/:id` | Any | FR-7a, FR-7b, FR-7c, FR-7d, FR-7e, FR-9f, FR-12d | `live_listings`, `revision_packaging`, `revision_photos`, `listing_photos`, `user_public_profiles`, `crops`, `units` | — | No contact details. "Verified" needs `role = farmer` as well as `is_verified_farmer`. `grade_source: "farmer"`. `allowed_actions` is empty for general users, with an apply hint. | 10 |
| GET | `/crops` | Any | FR-6a, FR-9a, FR-36g | `crops`, `crop_aliases` | — | Active crops. `include_inactive=true` for Admin(master_data) only; everyone else sees active rows only. | 4 |
| GET | `/units` | Any | FR-9d, FR-16b, FR-39c | `units` | — | Active units with kg factor. `include_inactive=true` for Admin(master_data) only; everyone else sees active rows only. | 4 |
| GET | `/markets` | Any | FR-33a | `markets` | — | Filter by `district_id`. `include_inactive=true` for Admin(master_data) only; everyone else sees active rows only. | 4 |

---

## Module 3: Crop Listings (FR-8 to FR-12)

### 3.1 Farmer

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/farmers/me/listings` | Farmer | FR-8a, FR-35a | `listings`, `listing_revisions`, `crops`, `units` | — | Paged. All statuses; `out_of_stock` derived. | 8 |
| GET | `/farmers/me/listings/:id` | Owner | FR-8a, FR-11c | `listings`, `listing_revisions`, `revision_packaging`, `revision_photos`, `listing_photos` | — | Live and pending versions, review reasons, AI results. | 8 |
| GET | `/listing-upload-rules` | Farmer | FR-10a, FR-10f | `current_business_settings` | — | Size, count and type limits. | 9 |
| POST | `/listings` | Farmer +Active | FR-8a, FR-9a, FR-9c, FR-9d, FR-9e, FR-9f, FR-9g, FR-9h, FR-10e, FR-14c | `crops`, `units`, `upazilas` | `listings`, `listing_revisions`, `revision_packaging`, `masking_events` | Creates a draft before any upload. Description masked. | 8 |
| PATCH | `/listings/:id` | Owner +Active | FR-8a, FR-8e, FR-9d, FR-9e, FR-9g, FR-12b | `listings` | `listings`, `listing_stock_movements` | Immediate fields: quantity, minimum quantity, date, price, grade. Unit is fixed after first submit. | 8 |
| PATCH | `/listings/:id/content` | Owner +Active | FR-8a, FR-8e, FR-9a, FR-9c, FR-9h, FR-12b, FR-14c, FR-14d | `listings`, `listing_revisions` | `listing_revisions`, `revision_packaging`, `revision_photos`, `listings`, `masking_events` | Crop, variety, description, location, packaging. Edits a draft revision; the live one stays visible. | 8 |
| POST | `/listings/:id/photos` | Owner +Active +RL | FR-9b, FR-10a, FR-10b, FR-10c, FR-10d, FR-10e, FR-10g, FR-11a, FR-11b, FR-11e, FR-11f, FR-40d | `listings`, `listing_revisions`, `current_business_settings`, `crops` | `listing_photos`, `revision_photos`, `listing_revisions` | Check magic bytes, upload (strip EXIF), store GPS and time. AI call after COMMIT with a timeout, then a second transaction saves the result. Failure is `failed`, never an error. | 9 |
| POST | `/listings/:id/photos/:photo_id/recheck` | Owner +Active +RL | FR-11a, FR-11c | `listing_photos`, `listing_revisions`, `crops` | `listing_photos`, `listing_revisions` | After the crop name changes. AI call outside the transaction. | 9 |
| POST | `/listings/:id/photos/:photo_id/send-to-review` | Owner | FR-11c, FR-11d | `listing_photos` | `listing_photos` | Sets `farmer_sent_to_review`. | 9 |
| PUT | `/listings/:id/photos/order` | Owner | FR-9b | `revision_photos` | `revision_photos` | Draft revision only. | 9 |
| DELETE | `/listings/:id/photos/:photo_id` | Owner | FR-9b, FR-11c | `revision_photos`, `listing_revisions` | `revision_photos` (delete) | Unlinks from the draft. The photo row and file stay for history. | 9 |
| POST | `/listings/:id/submit` | Owner +Active | FR-8b, FR-10f, FR-11f, FR-12a, FR-12b | `listings`, `listing_revisions`, `revision_photos`, `listing_photos`, `current_business_settings` | `listing_revisions`, `listings` | Needs 1 to max photos. Sets `ai_check_summary`. Flagged or failed checks do not block. | 9 |
| POST | `/listings/:id/pause` | Owner | FR-8c, FR-8e | `listings` | `listings` | Open orders unaffected. | 8 |
| POST | `/listings/:id/resume` | Owner +Active | FR-8c, FR-8e | `listings` | `listings` | Only from `paused`. | 8 |
| POST | `/listings/:id/archive` | Owner | FR-8d, FR-8e | `listings` | `listings` | | 8 |
| POST | `/listings/:id/stock-adjustments` | Owner +Active | FR-9i | `listings` | `listings`, `listing_stock_movements` | Signed `delta`; conditional update, never below 0. | 8 |
| GET | `/listings/:id/stock-movements` | Owner | FR-9i | `listing_stock_movements` | — | Cursor. | 8 |

### 3.2 Moderation

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/admin/listings` | Admin(listing_moderation) | FR-12a, FR-35c, FR-36d | `listings`, `listing_revisions`, `crops` | — | Paged. Filter by status, pending revision. | 9 |
| GET | `/admin/listings/:id` | Admin(listing_moderation) | FR-10g, FR-11b, FR-36d | `listings`, `listing_revisions`, `revision_photos`, `listing_photos` | — | Shows missing GPS and AI result, labelled automated. | 9 |
| POST | `/admin/listing-revisions/:id/approve` | Admin(listing_moderation) | FR-12a, FR-12b, FR-12c, FR-12d, FR-36d, FR-37a | `listing_revisions`, `listings` | `listing_revisions`, `listings`, `audit_entries`, `notifications` | Copies crop and location onto `listings`; old live revision becomes `superseded`. | 9 |
| POST | `/admin/listing-revisions/:id/reject` | Admin(listing_moderation) | FR-12c, FR-36d | `listing_revisions`, `listings` | `listing_revisions`, `listings`, `audit_entries`, `notifications` | Reason required. A live version stays live. | 9 |
| POST | `/admin/listing-revisions/:id/request-changes` | Admin(listing_moderation) | FR-12c | `listing_revisions`, `listings` | `listing_revisions`, `listings`, `audit_entries`, `notifications` | Reason required. | 9 |
| POST | `/admin/listings/:id/remove` | Admin(listing_moderation) | FR-36d | `listings` | `listings`, `audit_entries`, `notifications` | `removed` also serves as "hide" (decision 8). | 9 |
| GET | `/admin/flagged-images` | Admin(listing_moderation) | FR-11d, FR-36b | `listing_photos`, `listings`, `listing_revisions` | — | Paged. Mismatch, uncertain, failed, or sent by farmer, with no decision. | 9 |
| POST | `/admin/listing-photos/:id/decision` | Admin(listing_moderation) | FR-36b, FR-36h | `listing_photos` | `listing_photos`, `listing_revisions`, `listings`, `audit_entries`, `notifications` | `approved`, `replacement_required` or `rejected` (rejects the listing). | 9 |

---

## Module 4: Communication (FR-13 to FR-15)

### 4.1 Chat

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| POST | `/conversations` | Buyer +Active +RL | FR-4d, FR-13a, FR-13b, FR-13c, FR-15c, FR-41e | `listings`, `live_listings`, `demand_offers`, `demand_requests`, `user_blocks` | `conversations`, `demand_offers` | `listing_id` or `offer_id`. Returns the existing thread if any. Locks the offer. | 11 |
| GET | `/conversations` | Buyer, Farmer | FR-13e, FR-35a, FR-35b | `conversations`, `messages`, `user_public_profiles` | — | Paged, with unread counts. | 11 |
| GET | `/conversations/:id` | Party | FR-13e | `conversations`, `listings`, `demand_offers`, `user_public_profiles` | — | No contact details. | 11 |
| GET | `/conversations/:id/messages` | Party | FR-13d, FR-13e | `messages` | — | Cursor. Offline users catch up here. | 11 |
| POST | `/conversations/:id/messages` | Party +RL | FR-13b, FR-13d, FR-14a, FR-14b, FR-14d, FR-14e, FR-15c, FR-37a | `conversations`, `user_blocks` | `messages`, `conversations`, `masking_events`, `notifications` | Mask before storing; return `was_masked`. Emit on socket after COMMIT. | 11 |
| POST | `/conversations/:id/read` | Party | FR-13d, FR-37b | `conversations` | `conversations` | Sets own `*_last_read_at`. | 11 |
| GET | `/conversations/:id/order-draft` | Buyer (party) | FR-13g, FR-19b | `conversations`, `listings`, `live_listings`, `demand_offers`, `units` | — | Prefills the listing and asking price; the buyer types the rest (decision 11). | 11 |

### 4.2 Reports and blocks

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| POST | `/reports` | Any +RL | FR-15a, FR-15b, FR-41i | the target's table | `reports` | Exactly one target: listing, message, user, demand or offer. Caller must be able to see it. | 11 |
| GET | `/users/me/reports` | Any | FR-15b | `reports` | — | Paged, with outcome. | 11 |
| GET | `/users/me/blocks` | Any | FR-15c | `user_blocks`, `user_public_profiles` | — | | 11 |
| PUT | `/users/me/blocks/:user_id` | Any | FR-15c, FR-15d | `users` | `user_blocks` | Idempotent. Affects chat only. | 11 |
| DELETE | `/users/me/blocks/:user_id` | Any | FR-15c | `user_blocks` | `user_blocks` (delete) | | 11 |
| GET | `/admin/reports` | Admin(reports) | FR-15b, FR-35c, FR-36c | `reports`, `user_public_profiles` | — | Paged queue. | 11 |
| GET | `/admin/reports/:id` | Admin(reports) | FR-36c | `reports`, target tables | — | Message targets show only the reported message; the full chat uses the transcript endpoint. | 11 |
| POST | `/admin/reports/:id/start-review` | Admin(reports) | FR-15b, FR-36c | `reports` | `reports` | `open` to `under_review`. | 11 |
| POST | `/admin/reports/:id/resolve` | Admin(reports) | FR-15b, FR-36c, FR-36h, FR-37a | `reports` | `reports`, `audit_entries`, `notifications` | `status` = `action_taken` or `dismissed`, plus outcome. The action itself uses the user, listing or demand endpoints. | 11 |
| GET | `/admin/masking-events` | Admin(reports) | FR-14e | `masking_events`, `user_public_profiles` | — | Paged, counted per user. | 11 |
| POST | `/admin/conversations/:id/transcript-accesses` | Admin(reports) | FR-13f, FR-36h, FR-40g | `conversations`, `messages`, `reports`, `complaints`, `support_requests`, `orders` | `audit_entries` | Needs a linked report, complaint or support case, plus a reason. POST, not GET, because each read writes `chat.read`. | 11 |

---

## Module 5: Aggregation (FR-16 to FR-18)

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/admin/aggregation-thresholds` | Admin(settings) | FR-16a | `aggregation_thresholds`, `districts`, `crops` | — | Paged. | 14 |
| POST | `/admin/aggregation-thresholds` | Admin(settings) | FR-16a, FR-16c, FR-16d, FR-17b, FR-36h | `aggregation_thresholds`, `aggregation_pools`, `orders` | `aggregation_thresholds`, `aggregation_pools`, `orders`, `order_status_history`, `stock_reservations`, `audit_entries`, `notifications` | Sets or replaces the active row. A lower value can confirm waiting orders. Lock the pool row. | 14 |
| POST | `/admin/aggregation-thresholds/:id/deactivate` | Admin(settings) | FR-16c, FR-16d | same as above | same as above | Waiting orders move to Awaiting Payment. | 14 |
| GET | `/listings/:id/aggregation` | Buyer | FR-18a | `listings`, `aggregation_thresholds`, `aggregation_pools` | — | Totals only, for example 450 / 500 kg. | 14 |
| GET | `/orders/:id/aggregation` | Buyer (own) | FR-18a | `orders`, `aggregation_pools`, `aggregation_thresholds` | — | Totals, deadline, own choice. | 14 |
| POST | `/orders/:id/shortfall-choice` | Buyer (own) | FR-18b, FR-18c, FR-20g | `orders`, `order_snapshots`, `aggregation_pools` | `orders`, `aggregation_pools`, `stock_reservations`, `listings`, `listing_stock_movements`, `order_status_history`, `notifications` | `wait` or `cancel`. Only after the deadline prompt. Lock the pool row. No charge. | 14 |
| GET | `/logistics/aggregation-pools` | Staff(logistics) | FR-17c, FR-17f, FR-35c, FR-35d | `aggregation_pools`, `aggregation_thresholds`, `orders` | — | Paged. Reached and reduced totals. | 14 |
| POST | `/logistics/aggregation-pools/:id/close` | Staff(logistics) | FR-17f | `aggregation_pools` | `aggregation_pools`, `audit_entries` | When the run is dispatched. | 14 |

Automatic totalling and confirmation (FR-17a, FR-17b, FR-17d, FR-17e) runs inside the accept and
confirm-changes endpoints in Module 6.

---

## Module 6: Orders (FR-19 to FR-22)

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/listings/:id/delivery-check` | Buyer | FR-26a, FR-26b | `listings`, `addresses`, `service_areas`, `delivery_routes` | — | `address_id`. Tells the buyer before ordering. | 12 |
| POST | `/orders` | Buyer +Active +RL | FR-4d, FR-14c, FR-19a, FR-19b, FR-19c, FR-19d, FR-20a, FR-21a, FR-21c, FR-26b, FR-38b, FR-41e | `live_listings`, `listings`, `listing_revisions`, `revision_packaging`, `listing_photos`, `crops`, `units`, `addresses`, `service_areas`, `delivery_routes`, `conversations`, `demand_offers`, `current_business_settings`, `policy_documents` | `orders`, `order_snapshots`, `order_status_history`, `demand_offers`, `masking_events`, `notifications` | Body: `listing_id`, `quantity`, `proposed_price`, `address_id`, `requested_delivery_date`, note, source id. No stock reserved yet. Unsupported route is 422. Uses the listing's unit (decision 12). | 12 |
| GET | `/orders` | Buyer, Farmer † | FR-21b, FR-35a, FR-35b, FR-40g | `orders`, `order_snapshots` | — | Paged, own orders. Filter by status. | 12 |
| GET | `/orders/:id` | Party | FR-19e, FR-21a, FR-21b, FR-26d | `orders`, `order_snapshots`, `order_change_proposals`, `order_delivery_plans` | — | Each side sees no contact details of the other. Farmer sees the pickup window; buyer sees charge and delivery window. | 12 |
| GET | `/orders/:id/history` | Party | FR-21c, FR-21d | `order_status_history` | — | Cursor. | 12 |
| GET | `/orders/:id/policies` | Party | FR-22a, FR-28g, FR-31e, FR-31f | `order_snapshots`, `policy_documents` | — | The versions in the snapshot, `bn` and `en`. | 12 |
| POST | `/orders/:id/accept` | Farmer (own) +Active | FR-17a, FR-17b, FR-17c, FR-17d, FR-17e, FR-19e, FR-20b, FR-20e, FR-20f, FR-22a, FR-28g, FR-31f | `orders`, `order_snapshots`, `aggregation_thresholds`, `aggregation_pools`, `policy_documents`, `current_business_settings`, `staff_permissions` | `orders`, `listings`, `stock_reservations`, `listing_stock_movements`, `aggregation_pools`, `order_status_history`, `policy_acknowledgements`, `notifications` | Body acknowledges policy versions. Reaching the threshold also updates other buyers' orders. Conditional stock update; lock the pool. | 13 |
| POST | `/orders/:id/reject` | Farmer (own) † | FR-20b, FR-3h | `orders` | `orders`, `order_status_history`, `notifications` | Optional reason. Also open to a withdrawn farmer for a `requested` order (decision 19). | 13 |
| POST | `/orders/:id/propose-changes` | Farmer (own) +Active | FR-20b, FR-20d, FR-22a, FR-28g, FR-31f | `orders`, `order_snapshots`, `policy_documents` | `order_change_proposals`, `orders`, `order_status_history`, `policy_acknowledgements`, `notifications` | Quantity, price or date. Starts the confirmation period. | 13 |
| POST | `/orders/:id/confirm-changes` | Buyer (own) +Active | FR-17a, FR-17d, FR-19e, FR-20d, FR-20e, FR-20f, FR-21a | `orders`, `order_change_proposals`, `order_snapshots`, `aggregation_thresholds`, `aggregation_pools` | `order_change_proposals`, `order_snapshots`, `orders`, `listings`, `stock_reservations`, `listing_stock_movements`, `aggregation_pools`, `order_status_history`, `notifications` | Reaching the threshold also updates other buyers' orders, as on accept. New snapshot version. Server computes totals. | 13 |
| POST | `/orders/:id/decline-changes` | Buyer (own) | FR-20d | `orders`, `order_change_proposals` | `order_change_proposals`, `orders`, `order_status_history`, `notifications` | Ends the order. | 13 |
| POST | `/orders/:id/cancel` | Party | FR-17f, FR-20g, FR-22b, FR-22f | `orders`, `stock_reservations`, `aggregation_pools`, `payments`, `staff_permissions` | `orders`, `stock_reservations`, `listings`, `listing_stock_movements`, `aggregation_pools`, `order_status_history`, `notifications` | Before payment only. Releases stock; tells operations if a reached pool shrinks. | 13 |
| POST | `/orders/:id/cancellation-requests` | Party | FR-22b | `orders` | `cancellation_requests`, `orders`, `order_status_history`, `notifications` | After payment. Reason required; one pending per order. | 17 |
| GET | `/admin/cancellation-requests` | Admin(refunds) | FR-22c | `cancellation_requests`, `orders` | — | Paged queue. | 17 |
| POST | `/admin/cancellation-requests/:id/approve` | Admin(refunds) | FR-22c, FR-22f, FR-25a, FR-36h | `cancellation_requests`, `orders`, `payments`, `shipments`, `stock_reservations` | `cancellation_requests`, `orders`, `refunds`, `stock_reservations`, `listings`, `listing_stock_movements`, `shipments`, `order_status_history`, `audit_entries`, `notifications` | The admin enters the refund amount (decision 14). Creates a `requested` refund; Module 7 processes it. | 17 |
| POST | `/admin/cancellation-requests/:id/reject` | Admin(refunds) | FR-22c | `cancellation_requests`, `orders` | `cancellation_requests`, `orders`, `order_status_history`, `audit_entries`, `notifications` | Order returns to its earlier status. | 17 |
| GET | `/admin/orders` | Admin(user_management, refunds, payouts, reconciliation or reports) | FR-2f, FR-36e | `orders`, `order_snapshots` | — | Paged. | 12 |
| GET | `/admin/orders/:id` | same | FR-1f, FR-2f | `orders`, `order_snapshots`, `order_status_history` | — | Full view for oversight. | 12 |
| POST | `/admin/orders/:id/cancel` | Admin(user_management) | FR-2f, FR-22c, FR-36e | `orders`, `payments`, `stock_reservations` | `orders`, `cancellation_requests`, `refunds`, `stock_reservations`, `listings`, `listing_stock_movements`, `order_status_history`, `audit_entries`, `notifications` | For suspended or banned users' orders. | 13 |

Expiry of unanswered and unconfirmed orders (FR-20c, FR-20d, FR-20g) is done by jobs (section 15).

---

## Module 7: Checkout and Payment (FR-23 to FR-25)

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/orders/:id/checkout` | Buyer (own) | FR-23a, FR-23b, FR-23c, FR-23d, FR-28g, FR-39b | `orders`, `order_snapshots`, `order_delivery_plans`, `promotions`, `policy_documents` | — | Breakdown from the current snapshot. `enabled` plus `blocked_reasons`. No discount line without a promotion. | 15 |
| POST | `/orders/:id/payments` | Buyer (own) +RL | FR-22a, FR-23a, FR-23d, FR-23e, FR-23f, FR-23g, FR-24c, FR-24f, FR-40f | `orders`, `order_snapshots`, `order_delivery_plans`, `payments`, `policy_documents` | `payments`, `policy_acknowledgements`, `orders`, `order_status_history` | Body: `snapshot_version` and accepted policy versions, never an amount. Check an open payment with the gateway first. Create the row, COMMIT, then call the gateway. After an approved excess, a second attempt charges only the difference and `payment_status` stays `paid` (decision 5). | 16 |
| GET | `/orders/:id/payments` | Buyer (own), Admin(reconciliation) | FR-21b, FR-35b, FR-40g | `payments` | — | No raw gateway data for buyers. | 16 |
| POST | `/payments/:id/verify` | Buyer (own) +RL | FR-24a, FR-24b, FR-24c | `payments`, `orders` | as for the webhook | Asks the provider, outside the transaction. | 16 |
| POST | `/payments/webhooks/:provider` | Public (provider-verified) | FR-23e, FR-24a, FR-24b, FR-24d, FR-24e, FR-24f, FR-37a | `payments`, `orders`, `order_snapshots`, `listings`, `stock_reservations` | `payment_webhook_events`, `payments`, `orders`, `order_status_history`, `stock_reservations`, `listings`, `listing_stock_movements`, `invoices`, `notifications` | Match reference, amount, currency; apply once. Late payment: reinstate if stock allows, else flag `refund_required`. Invoice and receipt rows are created here. | 16 |
| POST | `/fake-gateway/sessions/:merchant_ref/complete` | Buyer (own) +RL | FR-24a, FR-24f | `payments`, `orders`, `audit_entries` | `audit_entries` | Fake gateway only, removed when a real gateway is connected. 404 unless `PAYMENT_GATEWAY=fake` (production also needs `ALLOW_FAKE_PAYMENTS=true`). Body: `outcome` (`success`, `failure`, `cancelled`). Stands in for the buyer on the provider's page; the outcome is kept in the database, so it survives a restart. Changes nothing on the order: verify or the webhook applies it. | 16 |
| GET | `/orders/:id/invoices` | Buyer (own), Admin(reconciliation) | FR-24e | `invoices`, `orders` | — | | 16 |
| GET | `/invoices/:id/download` | Buyer (own), Admin(reconciliation) | FR-24e, FR-39b | `invoices`, `orders`, `order_snapshots` | — | Printable HTML, generated on demand; escape all values. Number `INV-<order number>-<attempt>` (decision 7). | 16 |
| GET | `/admin/late-payments` | Admin(refunds) | FR-24d, FR-35c | `payments`, `orders`, `listings` | — | Paged. | 16 |
| POST | `/admin/payments/:id/reinstate` | Admin(refunds) | FR-24d, FR-36h | `payments`, `orders`, `listings` | `payments`, `orders`, `stock_reservations`, `listings`, `listing_stock_movements`, `order_status_history`, `audit_entries`, `notifications` | Fails if stock is short. | 16 |
| GET | `/admin/refunds` | Admin(refunds) | FR-25d, FR-35c | `refunds`, `orders`, `payments` | — | Paged. | 17 |
| POST | `/admin/refunds` | Admin(refunds) | FR-25a, FR-25b, FR-25c, FR-36h | `payments`, `refunds`, `orders` | `refunds`, `order_status_history`, `audit_entries`, `notifications` | Lock the payment row, then check the cap. `amount`, `reason`, `category`, `affects_product_value`. | 17 |
| POST | `/admin/refunds/:id/approve` | Admin(refunds) | FR-25a, FR-25d | `refunds` | `refunds`, `order_status_history`, `audit_entries`, `notifications` | `requested` to `approved`. | 17 |
| POST | `/admin/refunds/:id/process` | Admin(refunds) | FR-25b, FR-25d, FR-25e, FR-31d, FR-36h, FR-37a | `refunds`, `payments`, `settlements` | `refunds`, `orders`, `order_status_history`, `settlements`, `audit_entries`, `notifications` | Gateway call outside the transaction, then record `processed` or `failed`. If the farmer was already paid more than the new net, notify `payouts` staff for manual recovery (decision 14). | 17 |
| GET | `/orders/:id/refunds` | Buyer (own) | FR-25d | `refunds` | — | | 17 |

---

## Module 8: Delivery and Logistics (FR-26 to FR-30)

### 8.1 Coverage, charge and schedule

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/admin/service-areas` | Staff(logistics or settings) | FR-26a | `service_areas` | — | Paged. | 12 |
| POST | `/admin/service-areas` | Admin(settings) | FR-26a, FR-38a, FR-38b | `upazilas` | `service_areas`, `audit_entries` | | 12 |
| PATCH | `/admin/service-areas/:id` | Admin(settings) | FR-26a, FR-38b | `service_areas` | `service_areas`, `audit_entries` | Deactivate with `is_active`. | 12 |
| GET | `/admin/delivery-routes` | Staff(logistics or settings) | FR-26a, FR-26b | `delivery_routes` | — | Paged. | 12 |
| POST | `/admin/delivery-routes` | Admin(settings) | FR-26b, FR-38a | `districts` | `delivery_routes`, `audit_entries` | `base_fee` is the delivery fee guide. | 12 |
| PATCH | `/admin/delivery-routes/:id` | Admin(settings) | FR-26b, FR-38a, FR-38b | `delivery_routes` | `delivery_routes`, `audit_entries` | | 12 |
| GET | `/logistics/orders` | Staff(logistics) | FR-35d | `orders`, `order_snapshots`, `order_delivery_plans`, `shipments`, `pickup_preparations` | — | Paged. `stage` = `awaiting_plan` or `awaiting_assignment`. | 15 |
| PUT | `/logistics/orders/:id/delivery-plan` | Staff(logistics) | FR-23a, FR-26c, FR-26d | `orders`, `order_snapshots`, `delivery_routes`, `promotions` | `order_delivery_plans`, `order_snapshots`, `orders`, `order_status_history`, `notifications` | Charge and windows. New snapshot with server-computed total; the discount is fixed here (decision 13). Blocked once paid. | 15 |
| GET | `/logistics/orders/:id/contacts` | Staff(logistics) | FR-1f, FR-27a, FR-29c | `orders`, `order_snapshots`, `pickup_preparations` | — | Buyer and farmer mobile numbers. Staff only. | 18 |

### 8.2 Pickup preparation and assignment

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| PUT | `/orders/:id/pickup-preparation` | Farmer (own) † | FR-14f, FR-27c, FR-27d | `orders` | `pickup_preparations` | Location, window, packaging, count. Not masked. | 18 |
| GET | `/orders/:id/pickup-preparation` | Farmer (own), Staff(logistics) † | FR-27c | `pickup_preparations` | — | | 18 |
| POST | `/orders/:id/ready-for-pickup` | Farmer (own) † | FR-27e | `orders`, `pickup_preparations` | `pickup_preparations`, `orders`, `order_status_history`, `notifications` | Paid orders only. | 18 |
| GET | `/logistics/delivery-partners` | Staff(logistics) | FR-27b | `delivery_partners` | — | Paged. | 18 |
| POST | `/logistics/delivery-partners` | Staff(logistics) | FR-27b | — | `delivery_partners` | Name, contact, vehicle. | 18 |
| PATCH | `/logistics/delivery-partners/:id` | Staff(logistics) | FR-27b | `delivery_partners` | `delivery_partners` | | 18 |
| GET | `/logistics/delivery-runs` | Staff(logistics) | FR-27a | `delivery_runs`, `shipments` | — | Paged. | 18 |
| GET | `/logistics/delivery-runs/:id` | Staff(logistics) | FR-27a | `delivery_runs`, `shipments`, `orders` | — | | 18 |
| POST | `/logistics/delivery-runs` | Staff(logistics) | FR-23f, FR-27a, FR-27f, FR-37a | `orders`, `delivery_partners` | `delivery_runs`, `shipments`, `shipment_events`, `orders`, `order_status_history`, `notifications` | `order_ids`; every one must be paid. | 18 |
| POST | `/logistics/delivery-runs/:id/shipments` | Staff(logistics) | FR-27a, FR-27f | `delivery_runs`, `orders` | `shipments`, `shipment_events`, `orders`, `order_status_history`, `notifications` | Add an order to a planned run. | 18 |
| POST | `/logistics/delivery-runs/:id/dispatch` | Staff(logistics) | FR-27a | `delivery_runs` | `delivery_runs` | | 18 |
| POST | `/logistics/delivery-runs/:id/complete` | Staff(logistics) | FR-27a | `delivery_runs`, `shipments` | `delivery_runs` | | 18 |
| POST | `/logistics/delivery-runs/:id/cancel` | Staff(logistics) | FR-22f, FR-27a | `delivery_runs`, `shipments` | `delivery_runs`, `shipments`, `notifications` | Only before pickup. | 18 |

### 8.3 Pickup, shipment and proof

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/logistics/shipments` | Staff(logistics) | FR-29a, FR-35d | `shipments`, `orders` | — | Paged. Filter includes exceptions. | 18 |
| GET | `/logistics/shipments/:id` | Staff(logistics) | FR-29a | `shipments`, `shipment_events`, `delivery_attempts`, `pickup_records`, `receipt_proofs` | — | | 18 |
| POST | `/logistics/shipments/:id/pickup-record` | Staff(logistics) +RL | FR-28a, FR-28b, FR-28c, FR-28d, FR-28e, FR-28f | `shipments`, `orders`, `order_snapshots` | `attachments`, `pickup_records`, `pickup_record_attachments`, `quantity_adjustments`, `refunds`, `shipments`, `shipment_events`, `stock_reservations`, `listings`, `listing_stock_movements`, `orders`, `order_status_history`, `notifications` | Multipart evidence, uploaded first. Tolerance from snapshot. Marks the reservation `consumed`. A shortage creates a `requested` refund. | 18 |
| POST | `/logistics/shipments/:id/status-updates` | Staff(logistics) | FR-29a, FR-29b, FR-29d, FR-29e, FR-30a, FR-30g | `shipments`, `receipt_proofs`, `order_snapshots` | `shipments`, `shipment_events`, `orders`, `order_status_history`, `notifications` | Reason required for attempted and exception. `delivered` needs a proof; it starts the inspection period. | 18 |
| POST | `/logistics/shipments/:id/failed-attempts` | Staff(logistics) +RL | FR-22d, FR-22e, FR-22f | `shipments`, `order_snapshots` | `attachments`, `delivery_attempts`, `shipments`, `shipment_events`, `orders`, `order_status_history`, `notifications` | `kind`, reason, evidence, `rescheduled_to`. At the maximum, move to `delivery_exception`. | 18 |
| POST | `/logistics/shipments/:id/resolve-exception` | Admin(logistics) | FR-22c, FR-22e, FR-29a | `shipments`, `orders` | `shipments`, `shipment_events`, `orders`, `order_status_history`, `refunds`, `cancellation_requests`, `audit_entries`, `notifications` | Reschedule, or cancel with refund. | 18 |
| POST | `/orders/:id/receipt-code` | Buyer (own) +RL | FR-29d | `orders`, `shipments` | `shipments` | Only the hash is stored, so the code is returned once. A new call replaces it. | 18 |
| POST | `/logistics/shipments/:id/receipt-proofs` | Staff(logistics) +RL | FR-29d, FR-29e | `shipments` | `attachments`, `receipt_proofs` | Code, signature, photo or recipient confirmation. | 18 |
| GET | `/orders/:id/shipment` | Party | FR-26d, FR-29c | `shipments`, `shipment_events`, `order_delivery_plans` | — | Timeline; no partner or counterpart contacts. | 18 |
| GET | `/orders/:id/pickup-record` | Party | FR-28a, FR-28b, FR-28c | `pickup_records`, `quantity_adjustments` | — | | 18 |
| POST | `/quantity-adjustments/:id/approve` | Buyer (own) | FR-28e | `quantity_adjustments`, `orders` | `quantity_adjustments`, `order_snapshots`, `orders`, `notifications` | Excess only. The extra quantity ships only after the second payment for the difference succeeds (decision 5). | 18 |
| POST | `/quantity-adjustments/:id/decline` | Buyer (own) | FR-28e | `quantity_adjustments`, `orders` | `quantity_adjustments`, `notifications` | Only the ordered quantity ships. | 18 |

### 8.4 Acceptance and complaints

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| POST | `/orders/:id/accept-delivery` | Buyer (own) | FR-30b, FR-30g, FR-31d, FR-31g, FR-31h | `orders`, `order_snapshots`, `pickup_records`, `quantity_adjustments`, `refunds`, `complaints` | `orders`, `order_status_history`, `settlements`, `notifications` | Within the inspection period. | 19 |
| POST | `/orders/:id/complaints` | Buyer (own) +RL | FR-30c, FR-30h, FR-14f | `orders` | `complaints`, `attachments`, `complaint_attachments`, `orders`, `order_status_history`, `notifications` | Before `inspection_ends_at`. Evidence uploaded first. | 19 |
| GET | `/complaints` | Buyer, Farmer | FR-30f | `complaints`, `orders` | — | Paged, own. | 19 |
| GET | `/complaints/:id` | Party | FR-30e, FR-30f | `complaints`, `complaint_responses`, `complaint_attachments` | — | | 19 |
| GET | `/complaints/:id/evidence/:attachment_id` | Party, Admin(refunds) | FR-30c, FR-30e, FR-40d | `complaint_attachments`, `attachments`, `complaints` | — | Signed URL. | 19 |
| POST | `/complaints/:id/responses` | Party, Admin(refunds) +RL † | FR-30e | `complaints` | `complaint_responses`, `attachments`, `complaint_attachments`, `complaints`, `notifications` | Farmer reply sets `farmer_responded`. | 19 |
| GET | `/admin/complaints` | Admin(refunds) | FR-30f, FR-35c | `complaints`, `orders` | — | Paged queue. | 19 |
| POST | `/admin/complaints/:id/resolve` | Admin(refunds) | FR-30f, FR-30h, FR-31d, FR-31g, FR-36h, FR-37a | `complaints`, `orders`, `order_snapshots`, `payments`, `refunds` | `complaints`, `refunds`, `settlements`, `orders`, `order_status_history`, `audit_entries`, `notifications` | Outcome and reason. Refund outcomes create a `requested` refund. | 19 |

Automatic acceptance (FR-30d) is a job (section 15).

---

## Module 9: Farmer Payout (FR-31, FR-32)

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/farmers/me/payout-method` | Farmer, or the farmer of an order or settlement still awaiting payment † | FR-31a, FR-31c | `payout_methods`, `orders`, `settlements` | — | Last 4 digits only. Own rows only (decision 19). | 20 |
| POST | `/farmers/me/payout-method` | Farmer, or the farmer of an order or settlement still awaiting payment +RL † | FR-31a, FR-31b, FR-40a | `payout_methods`, `orders`, `settlements` | `payout_methods`, `audit_entries` | Supersedes the old row first, then inserts a `pending_verification` one (decision 19). | 20 |
| GET | `/admin/payout-methods` | Admin(payouts) | FR-31b, FR-31c | `payout_methods`, `user_public_profiles` | — | Paged queue. | 20 |
| POST | `/admin/payout-methods/:id/verify` | Admin(payouts) | FR-31b, FR-36h | `payout_methods` | `payout_methods`, `audit_entries`, `notifications` | | 20 |
| POST | `/admin/payout-methods/:id/reject` | Admin(payouts) | FR-31b | `payout_methods` | `payout_methods`, `audit_entries`, `notifications` | | 20 |
| POST | `/admin/payout-methods/:id/account-number-accesses` | Admin(payouts) +RL | FR-31c, FR-32a, FR-36h, FR-40a | `payout_methods` | `audit_entries` | Returns the full account number (decision 6), the one exception to last-4 only. Reason required; refused for `superseded` rows. `Cache-Control: no-store`. Never log the number or put it in the audit entry. POST because it writes. | 20 |
| GET | `/admin/settlements` | Admin(payouts) | FR-31g, FR-35c | `settlements`, `orders`, `payouts`, `payout_methods` | — | Paged. Eligible, held, and due. | 20 |
| GET | `/orders/:id/settlement` | Farmer (own), Admin(payouts) † | FR-31d, FR-31e, FR-31h, FR-32e | `settlements`, `payouts` | — | Current statement and breakdown. No transport deduction. | 20 |
| GET | `/farmers/me/payouts` | Farmer | FR-32e, FR-35a | `payouts`, `settlements`, `orders` | — | Paged history. | 20 |
| GET | `/admin/payouts` | Admin(payouts) | FR-32b, FR-35c | `payouts` | — | Paged. | 20 |
| POST | `/admin/payouts` | Admin(payouts) | FR-31b, FR-31g, FR-32a, FR-32c, FR-32d | `settlements`, `payouts`, `payout_methods`, `complaints` | `payouts`, `orders`, `order_status_history`, `audit_entries`, `notifications` | Verified method and eligible settlement only. Lock the settlement. Cap on **all payouts of the order**, because the database cap counts one settlement version only. A retry sends `retry_of_id` and `reason`. | 20 |
| POST | `/admin/payouts/:id/start-processing` | Admin(payouts) | FR-32b, FR-32f | `payouts` | `payouts`, `orders`, `order_status_history`, `audit_entries`, `notifications` | | 20 |
| POST | `/admin/payouts/:id/mark-paid` | Admin(payouts) | FR-32a, FR-32b, FR-32f | `payouts` | same | `reference` and `paid_on` required. | 20 |
| POST | `/admin/payouts/:id/mark-failed` | Admin(payouts) | FR-32b, FR-32c, FR-32f | `payouts` | same | Reason required. | 20 |
| POST | `/admin/payouts/:id/reverse` | Admin(payouts) | FR-32b, FR-32c, FR-32f | `payouts` | same | Only from `paid`. Reason required. | 20 |

---

## Module 10: Retail Price Information (FR-33, FR-34)

The sidebar endpoint is in Module 2.

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/admin/price-entries` | Admin(price_entries) | FR-34a, FR-34d | `price_entries`, `crops`, `markets`, `units`, `current_business_settings` | — | Paged. Each row says whether it is current. | 10 |
| GET | `/admin/price-entries/:id/revisions` | Admin(price_entries) | FR-34b | `price_entry_revisions` | — | | 10 |
| POST | `/admin/price-entries` | Admin(price_entries) | FR-34a, FR-34f, FR-36h, FR-42e | `crops`, `markets`, `units` | `price_entries`, `audit_entries` | Type `retail` or `farm_gate`. The database sets `price_per_kg`. | 10 |
| PATCH | `/admin/price-entries/:id` | Admin(price_entries) | FR-34b, FR-36h | `price_entries` | `price_entries`, `price_entry_revisions`, `audit_entries` | Reason required. | 10 |
| POST | `/admin/price-entries/:id/expire` | Admin(price_entries) | FR-34c | `price_entries` | `price_entries`, `audit_entries` | | 10 |

---

## Module 11: Administration and Operations (FR-35 to FR-38)

### 11.1 Dashboards

Counts and short lists only; each links to the paged endpoints above.

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/dashboards/farmer` | Farmer | FR-35a | `listings`, `conversations`, `orders`, `payouts`, `demand_requests`, `demand_offers` | — | | 23 |
| GET | `/dashboards/buyer` | Buyer | FR-35b | `conversations`, `orders`, `payments`, `shipments`, `demand_requests`, `demand_offers` | — | | 23 |
| GET | `/dashboards/admin` | Admin | FR-35c | `role_applications`, `listing_photos`, `reports`, `complaints`, `refunds`, `payouts`, `reconciliation_items`, `aggregation_pools` | — | Only sections the admin has permission for. | 23 |
| GET | `/dashboards/logistics` | Staff(logistics) | FR-35d | `orders`, `shipments`, `delivery_runs`, `notifications` | — | | 23 |
| GET | `/dashboards/general` | GU | FR-35e | `users`, `role_applications` | — | | 23 |

### 11.2 Master data

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| POST | `/admin/crops` | Admin(master_data) | FR-36g | — | `crops`, `audit_entries` | `name_bn`, `name_en`. | 7 |
| PATCH | `/admin/crops/:id` | Admin(master_data) | FR-36g | `crops` | `crops`, `audit_entries` | Deactivate with `is_active`. | 7 |
| POST | `/admin/crops/:id/aliases` | Admin(master_data) | FR-6a, FR-36g | `crops` | `crop_aliases`, `audit_entries` | | 7 |
| DELETE | `/admin/crops/:id/aliases/:alias_id` | Admin(master_data) | FR-6a, FR-36g | `crop_aliases` | `crop_aliases` (delete), `audit_entries` | The alias must belong to the crop. Audit keeps the old value (decision 9). | 7 |
| POST | `/admin/units` | Admin(master_data) | FR-16b, FR-36g | — | `units`, `audit_entries` | | 7 |
| PATCH | `/admin/units/:id` | Admin(master_data) | FR-36g | `units` | `units`, `audit_entries` | Old orders keep their factor. | 7 |
| PATCH | `/admin/districts/:id` | Admin(master_data) | FR-36g | `districts` | `districts`, `audit_entries` | Names only. The 64 are seeded. | 7 |
| POST | `/admin/upazilas` | Admin(master_data) | FR-36g | `districts` | `upazilas`, `audit_entries` | | 7 |
| PATCH | `/admin/upazilas/:id` | Admin(master_data) | FR-36g | `upazilas` | `upazilas`, `audit_entries` | | 7 |
| POST | `/admin/markets` | Admin(master_data) | FR-33b, FR-36g | `districts`, `upazilas` | `markets`, `audit_entries` | `is_dhaka_reference`. | 7 |
| PATCH | `/admin/markets/:id` | Admin(master_data) | FR-36g | `markets` | `markets`, `audit_entries` | | 7 |

### 11.3 Settings, policies and promotions

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/admin/business-settings` | Admin(settings) | FR-38a | `current_business_settings` | — | | 7 |
| GET | `/admin/business-settings/:key/versions` | Admin(settings) | FR-38b | `business_settings` | — | Paged. | 7 |
| POST | `/admin/business-settings/:key/versions` | Admin(settings) | FR-10a, FR-10f, FR-34d, FR-36h, FR-38a, FR-38b, FR-42b, FR-42c, FR-42d | `business_settings` | `business_settings`, `audit_entries` | New version. Known keys only, each with its own value check. Reason required. | 7 |
| GET | `/policies` | Any | FR-22a, FR-28g, FR-31e, FR-31f | `policy_documents` | — | Current cancellation, adjustment and settlement texts. | 7 |
| GET | `/policies/:kind/:version` | Any | FR-22a | `policy_documents` | — | | 7 |
| POST | `/admin/policies` | Admin(settings) | FR-38a, FR-36h | `policy_documents` | `policy_documents`, `audit_entries` | New version, `bn` and `en`. | 7 |
| GET | `/admin/promotions` | Admin(settings) | FR-23c, FR-38a | `promotions` | — | Paged. | 7 |
| POST | `/admin/promotions` | Admin(settings) | FR-23c, FR-38a | `crops`, `districts` | `promotions`, `audit_entries` | | 7 |
| PATCH | `/admin/promotions/:id` | Admin(settings) | FR-23c, FR-38b | `promotions` | `promotions`, `audit_entries` | | 7 |

### 11.4 Notifications and support

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/notifications` | Any | FR-37a, FR-37b | `notifications` | — | Cursor. `type`, `params`, entity link. | 5 |
| GET | `/notifications/unread-count` | Any | FR-37b | `notifications` | — | | 5 |
| POST | `/notifications/:id/read` | Owner | FR-37b | `notifications` | `notifications` | Filter by the caller's user id. | 5 |
| POST | `/notifications/read-all` | Any | FR-37b | `notifications` | `notifications` | Same. | 5 |
| POST | `/support-requests` | Any +RL | FR-37c | `orders`, `conversations` | `support_requests`, `support_messages`, `attachments`, `support_message_attachments` | Linked order or chat must be the caller's. | 23 |
| GET | `/support-requests` | Any | FR-37d | `support_requests` | — | Paged, own. | 23 |
| GET | `/support-requests/:id` | Owner, Admin(reports) | FR-37d | `support_requests`, `support_messages`, `support_message_attachments` | — | | 23 |
| GET | `/support-requests/:id/attachments/:attachment_id` | Owner, Admin(reports) | FR-37d, FR-40d | `support_message_attachments`, `attachments` | — | Signed URL. | 23 |
| POST | `/support-requests/:id/messages` | Owner, Admin(reports) +RL | FR-37d | `support_requests` | `support_messages`, `attachments`, `support_message_attachments`, `support_requests`, `notifications` | `is_staff` set by the server. | 23 |
| GET | `/admin/support-requests` | Admin(reports) | FR-37d | `support_requests` | — | Paged queue. | 23 |
| PATCH | `/admin/support-requests/:id` | Admin(reports) | FR-37d | `support_requests` | `support_requests`, `audit_entries`, `notifications` | Status and assignee. | 23 |

### 11.5 Audit, reconciliation and reports

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/admin/audit-entries` | Admin(audit_view) | FR-36h | `audit_entries` | — | Paged. Filter by actor, entity, action, date. | 5 |
| GET | `/admin/reconciliation-items` | Admin(reconciliation) | FR-35c, FR-38c | `reconciliation_items`, `payments`, `refunds`, `payouts` | — | Paged. | 23 |
| POST | `/admin/reconciliation-items` | Admin(reconciliation) | FR-38c | `payments`, `refunds`, `payouts` | `reconciliation_items`, `audit_entries` | Record a mismatch with the provider. | 23 |
| POST | `/admin/reconciliation-items/:id/resolve` | Admin(reconciliation) | FR-38c | `reconciliation_items` | `reconciliation_items`, `audit_entries` | Note required. | 23 |
| GET | `/admin/reports-export/orders` | Admin(reconciliation) | FR-38d | `orders`, `order_snapshots` | — | `from`, `to` (Dhaka dates), `format=json` or `csv`. | 23 |
| GET | `/admin/reports-export/payments` | Admin(reconciliation) | FR-38d | `payments`, `orders` | — | Same parameters. | 23 |
| GET | `/admin/reports-export/refunds` | Admin(reconciliation) | FR-38d | `refunds`, `orders` | — | Same. | 23 |
| GET | `/admin/reports-export/payouts` | Admin(reconciliation) | FR-38d | `payouts`, `orders` | — | Same. | 23 |
| GET | `/admin/reports-export/orders-by-district-crop` | Admin(reconciliation) | FR-38d | `orders`, `order_snapshots`, `listings`, `districts`, `crops` | — | Same. CSV cells must be escaped against formula injection. | 23 |

---

## Module 12: Cross-Cutting (FR-39, FR-40)

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/health` | Public | Operations | — | — | Process is up. Outside `/api/v1`. | 1 |
| GET | `/ready` | Public | Operations | — | — | Database answers. Outside `/api/v1`. | 1 |

How the rest of Module 12 is met:

| FR | Where |
|---|---|
| FR-39a | `preferred_language` on `PATCH /users/me`; names returned in `bn` and `en`; notifications and errors use codes. |
| FR-39f | Paged lists; image transformations on upload. |
| FR-40a | Encrypted fields in application and payout endpoints. HTTPS is deployment. |
| FR-40b | express-validator on every endpoint. |
| FR-40c | Every `+RL` row. |
| FR-40d | `authenticated` uploads and signed-URL endpoints. |
| FR-40g | `Party` and `Owner` checks in middleware and in every model query. |

---

## Module 13: Demand and Savings Insight (FR-41, FR-42)

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| POST | `/demand-requests` | Buyer +Active +RL | FR-4d, FR-14c, FR-41a, FR-41h | `crops`, `units`, `upazilas` | `demand_requests`, `masking_events` | Notes masked. `required_by` not before today in Dhaka. | 21 |
| GET | `/demand-requests` | Farmer | FR-41b | `demand_requests`, `buyer_profiles`, `crops`, `units` | — | Paged, open only. Business name and type, no contacts. | 21 |
| GET | `/buyers/me/demand-requests` | Buyer | FR-35b, FR-41d | `demand_requests`, `demand_offers` | — | Paged, with offer counts. | 21 |
| GET | `/demand-requests/:id` | Farmer, Owner | FR-41b, FR-41g | `demand_requests`, `buyer_profiles` | — | | 21 |
| POST | `/demand-requests/:id/close` | Owner | FR-41g | `demand_requests` | `demand_requests` | Chats and orders unaffected. | 21 |
| POST | `/demand-requests/:id/offers` | Farmer +Active +RL | FR-14c, FR-41c, FR-41g, FR-41h | `demand_requests`, `listings`, `units`, `user_blocks` | `demand_offers`, `masking_events`, `notifications` | One live offer per farmer per request. Linked listing must be own and approved. | 21 |
| GET | `/demand-requests/:id/offers` | Owner | FR-41d, FR-41f | `demand_offers`, `user_public_profiles`, `listings` | — | Paged. | 21 |
| GET | `/farmers/me/demand-offers` | Farmer | FR-35a, FR-41f | `demand_offers`, `demand_requests` | — | Paged. | 21 |
| GET | `/demand-offers/:id` | Offer's farmer or request's buyer | FR-41f | `demand_offers`, `demand_requests` | — | Others get 404. | 21 |
| PATCH | `/demand-offers/:id` | Owner +Active | FR-41c, FR-41h | `demand_offers`, `demand_requests` | `demand_offers`, `masking_events`, `notifications` | Only while `active` (not locked). | 21 |
| POST | `/demand-offers/:id/withdraw` | Owner | FR-41c | `demand_offers` | `demand_offers`, `notifications` | Only while `active`. | 21 |
| PUT | `/demand-offers/:id/listing` | Owner +Active | FR-19b, FR-41e | `demand_offers`, `listings` | `demand_offers`, `notifications` | Allowed when locked and no listing is linked yet. | 21 |
| GET | `/demand-offers/:id/order-draft` | Request's buyer | FR-19b, FR-41e | `demand_offers`, `demand_requests`, `listings`, `units` | — | Prefill for `POST /orders`. An offer in another unit is converted to the listing's unit through kg, in SQL (decision 12). | 21 |
| POST | `/admin/demand-requests/:id/remove` | Admin(listing_moderation) | FR-41i, FR-36h | `demand_requests` | `demand_requests`, `demand_offers`, `audit_entries`, `notifications` | | 21 |
| POST | `/admin/demand-offers/:id/remove` | Admin(listing_moderation) | FR-41i | `demand_offers` | `demand_offers`, `audit_entries`, `notifications` | | 21 |
| GET | `/price-gaps` | Any | FR-42a, FR-42b, FR-42f, FR-42g, FR-42i | `current_price_entries`, `live_listings`, `units`, `crops`, `markets`, `current_business_settings` | — | Paged by crop. Farm-gate, Dhaka retail, HarvestX median per kg. | 22 |
| GET | `/crops/:id/price-gap` | Any | FR-34f, FR-42a, FR-42b, FR-42c, FR-42d, FR-42f, FR-42g, FR-42h, FR-42i | same | — | `quantity_kg` optional. Returns assumptions, sources, dates, `is_estimate`. No earnings if any input is missing. All math in SQL. | 22 |

Savings assumptions are edited through `POST /admin/business-settings/:key/versions`.

---

## 14. Socket.io events

Same token check and permission checks as HTTP. Messages are sent with the HTTP endpoint; sockets only deliver.

| Event (server to client) | Who receives | FR | Step |
|---|---|---|---|
| `message.created` | Both chat participants | FR-13d | 11 |
| `notification.created` | The notified user | FR-37a | 11 |

---

## 15. Scheduled jobs (no endpoint)

Jobs run with `node-cron` inside the server (decision 21). The scheduler is set up with the first job, in step 2.

| Job | Effect | FR | Step |
|---|---|---|---|
| Expire unanswered orders | `requested` to `expired`, notify buyer | FR-20c | 13 |
| Expire unconfirmed changes | Order ends | FR-20d | 13 |
| Aggregation shortfall | Prompt wait or cancel; release stock when the wait ends | FR-18b, FR-18c, FR-20g | 14 |
| Expire unpaid orders | `expired`, release stock, tell operations of the lower total | FR-17f, FR-20g, FR-23g | 16 |
| Auto-accept delivery | `auto_accepted`; create eligible settlement | FR-30d, FR-31g | 19 |
| Expire demand requests | `open` to `expired` | FR-41g | 21 |
| Auto-expire prices | `is_expired`, reason `auto` | FR-34d | 10 |
| Purge tokens | Delete expired `auth_tokens` | Housekeeping | 2 |

---

## 16. FR coverage

**Top-level FRs with no endpoint: none.** FR-1 to FR-42 each have at least one row.

These sub-requirements have no endpoint of their own:

| Sub-FR | Met by |
|---|---|
| FR-39b | Frontend formatting. The API sends money as strings in BDT. |
| FR-39c | Frontend. The API sends the unit with every quantity and price. |
| FR-39d | Frontend. The API sends ISO 8601 UTC. |
| FR-39e | Frontend only. |
| FR-40e | Operations: database backups and restore tests. Not planned anywhere yet. |

Partly outside the API: FR-10b (client compresses; server also resizes), FR-10c (client captures),
FR-10d (client shows errors and retries), FR-33c (frontend styling), FR-40a (HTTPS and storage encryption).

---

## 17. Build order

Each step ends with `node --test --test-concurrency=1` passing, run from `backend/`, because all test files share one
database; the `test` script in `backend/package.json` is the same command. Tests live in `backend/tests/`, run on the local
database from `TEST_DATABASE_URL` in `backend/.env`, never drop or alter the schema, and remove their own rows.

Append-only tables (and `order_snapshots`) reject `DELETE` for every login, the owner included, so rows in them,
and the rows they reference, stay. Tests mark such data with a test prefix. A test that adds a business-setting
version adds another that restores the old value.

| # | Build | Test | Endpoints |
|---|---|---|---|
| 1 | `backend/src/config/env.js`, `backend/src/config/db.js` (`withTx`), error handler, `validate`, `/health`, `/ready`, test helpers (supertest app, connect to the Neon database from backend/.env, cleanup of own rows) | Rollback on error; the client is released. | **Module 12:** GET `/health`; GET `/ready` |
| 2 | Register, verify email, login, refresh, logout, reset password; `authenticate` | Validation; token reuse; no email enumeration; rate limit. | **§1.1:** POST `/auth/register`; POST `/auth/verify-email`; POST `/auth/verify-email/resend`; POST `/auth/login`; POST `/auth/refresh`; POST `/auth/logout`; POST `/auth/forgot-password`; POST `/auth/reset-password`. **§15:** job "Purge tokens" |
| 3 | Google sign-in | Linking rules (FR-1g), with a stubbed verifier. | **§1.1:** POST `/auth/google` |
| 4 | Profile, addresses; districts, upazilas, crops, units; load upazila seed (waits for your list; tests can insert their own rows) | Another user's address is 404. | **§1.2:** GET, PATCH `/users/me`; GET, POST `/users/me/addresses`; PATCH `/users/me/addresses/:id`; POST `/users/me/addresses/:id/archive`. **Module 2:** GET `/districts`; GET `/districts/:id/upazilas`; GET `/crops`; GET `/units`; GET `/markets` |
| 5 | First-admin script, guards, staff accounts and permissions, suspend and ban, audit and notification helpers, notification endpoints | Wrong role is 403; ban revokes sessions. | **§1.4:** GET `/admin/users`; GET `/admin/users/:id`; POST `/admin/users/:id/suspend`; POST `/admin/users/:id/ban`; POST `/admin/users/:id/reinstate`; GET, POST `/admin/staff`; PUT `/admin/staff/:id/permissions`; POST `/admin/staff/:id/deactivate`; POST `/admin/staff/:id/reactivate`. **§11.4:** GET `/notifications`; GET `/notifications/unread-count`; POST `/notifications/:id/read`; POST `/notifications/read-all`. **§11.5:** GET `/admin/audit-entries` |
| 6 | Uploads helper, applications and approval | Documents private; one pending application; another user's application hidden. | **§1.3:** POST `/applications/farmer`; POST `/applications/buyer`; GET `/applications/me`; GET `/admin/applications`; GET `/admin/applications/:id`; GET `/admin/applications/:id/documents/:attachment_id`; POST `/admin/applications/:id/approve`; POST `/admin/applications/:id/reject`; POST `/admin/applications/:id/request-correction`. **§1.4:** POST `/admin/users/:id/withdraw-verification` |
| 7 | Master data admin, business settings, policies, promotions | New version, old one kept; audit written. | **§11.2:** POST `/admin/crops`; PATCH `/admin/crops/:id`; POST `/admin/crops/:id/aliases`; DELETE `/admin/crops/:id/aliases/:alias_id`; POST `/admin/units`; PATCH `/admin/units/:id`; PATCH `/admin/districts/:id`; POST `/admin/upazilas`; PATCH `/admin/upazilas/:id`; POST `/admin/markets`; PATCH `/admin/markets/:id`. **§11.3:** GET `/admin/business-settings`; GET, POST `/admin/business-settings/:key/versions`; GET `/policies`; GET `/policies/:kind/:version`; POST `/admin/policies`; GET, POST `/admin/promotions`; PATCH `/admin/promotions/:id` |
| 8 | Listing draft, content, operational fields, stock | Another farmer cannot edit; stock never negative. | **§3.1:** GET `/farmers/me/listings`; GET `/farmers/me/listings/:id`; POST `/listings`; PATCH `/listings/:id`; PATCH `/listings/:id/content`; POST `/listings/:id/pause`; POST `/listings/:id/resume`; POST `/listings/:id/archive`; POST `/listings/:id/stock-adjustments`; GET `/listings/:id/stock-movements` |
| 9 | Photos, AI check (stub), submit, moderation, flagged images | Bad file signature; AI failure does not block; live version survives an edit. | **§3.1:** GET `/listing-upload-rules`; POST `/listings/:id/photos`; POST `/listings/:id/photos/:photo_id/recheck`; POST `/listings/:id/photos/:photo_id/send-to-review`; PUT `/listings/:id/photos/order`; DELETE `/listings/:id/photos/:photo_id`; POST `/listings/:id/submit`. **§3.2:** GET `/admin/listings`; GET `/admin/listings/:id`; POST `/admin/listing-revisions/:id/approve`; POST `/admin/listing-revisions/:id/reject`; POST `/admin/listing-revisions/:id/request-changes`; POST `/admin/listings/:id/remove`; GET `/admin/flagged-images`; POST `/admin/listing-photos/:id/decision` |
| 10 | Browse, search, listing detail, price entries, sidebar | Only live listings; suspended owner hidden; stale price hidden. | **Module 2:** GET `/upazilas/:id/listings`; GET `/upazilas/:id/retail-prices`; GET `/listings`; GET `/listings/:id`. **Module 10:** GET, POST `/admin/price-entries`; GET `/admin/price-entries/:id/revisions`; PATCH `/admin/price-entries/:id`; POST `/admin/price-entries/:id/expire`. **§15:** job "Auto-expire prices" |
| 11 | Chat, masking, blocks, reports, then socket.io | Bengali-digit phone masked; blocked user refused; outsider cannot read. | **§4.1:** POST, GET `/conversations`; GET `/conversations/:id`; GET, POST `/conversations/:id/messages`; POST `/conversations/:id/read`; GET `/conversations/:id/order-draft`. **§4.2:** POST `/reports`; GET `/users/me/reports`; GET `/users/me/blocks`; PUT, DELETE `/users/me/blocks/:user_id`; GET `/admin/reports`; GET `/admin/reports/:id`; POST `/admin/reports/:id/start-review`; POST `/admin/reports/:id/resolve`; GET `/admin/masking-events`; POST `/admin/conversations/:id/transcript-accesses`. **§14:** event `message.created`; event `notification.created` |
| 12 | Service areas, routes, order create, list, detail | Unsupported route refused; client total ignored. | **Module 6:** GET `/listings/:id/delivery-check`; POST, GET `/orders`; GET `/orders/:id`; GET `/orders/:id/history`; GET `/orders/:id/policies`; GET `/admin/orders`; GET `/admin/orders/:id`. **§8.1:** GET, POST `/admin/service-areas`; PATCH `/admin/service-areas/:id`; GET, POST `/admin/delivery-routes`; PATCH `/admin/delivery-routes/:id` |
| 13 | Accept, reject, propose, confirm, decline, cancel (no thresholds yet), expiry jobs | Two accepts compete for the last stock; job runs twice safely. | **Module 6:** POST `/orders/:id/accept`; POST `/orders/:id/reject`; POST `/orders/:id/propose-changes`; POST `/orders/:id/confirm-changes`; POST `/orders/:id/decline-changes`; POST `/orders/:id/cancel`; POST `/admin/orders/:id/cancel`. **§15:** job "Expire unanswered orders"; job "Expire unconfirmed changes" |
| 14 | Thresholds, pools, progress, shortfall | Parallel accepts confirm each order exactly once. | **Module 5:** GET, POST `/admin/aggregation-thresholds`; POST `/admin/aggregation-thresholds/:id/deactivate`; GET `/listings/:id/aggregation`; GET `/orders/:id/aggregation`; POST `/orders/:id/shortfall-choice`; GET `/logistics/aggregation-pools`; POST `/logistics/aggregation-pools/:id/close`. **§15:** job "Aggregation shortfall" |
| 15 | Delivery plan, checkout | Payment blocked until every condition holds. | **Module 7:** GET `/orders/:id/checkout`. **§8.1:** GET `/logistics/orders`; PUT `/logistics/orders/:id/delivery-plan` |
| 16 | Payments (fake gateway first), webhook, invoices, late payment, expiry job | Duplicate webhook applied once; wrong amount refused. | **Module 7:** POST, GET `/orders/:id/payments`; POST `/payments/:id/verify`; POST `/payments/webhooks/:provider`; GET `/orders/:id/invoices`; GET `/invoices/:id/download`; GET `/admin/late-payments`; POST `/admin/payments/:id/reinstate`. **§15:** job "Expire unpaid orders" |
| 17 | Refunds, cancellation requests | Parallel refunds stay within the cap. | **Module 6:** POST `/orders/:id/cancellation-requests`; GET `/admin/cancellation-requests`; POST `/admin/cancellation-requests/:id/approve`; POST `/admin/cancellation-requests/:id/reject`. **Module 7:** GET, POST `/admin/refunds`; POST `/admin/refunds/:id/approve`; POST `/admin/refunds/:id/process`; GET `/orders/:id/refunds` |
| 18 | Pickup preparation, runs, pickup record, shipment status, proof | Unpaid order cannot be assigned; no delivery without proof. | **§8.1:** GET `/logistics/orders/:id/contacts`. **§8.2:** PUT, GET `/orders/:id/pickup-preparation`; POST `/orders/:id/ready-for-pickup`; GET, POST `/logistics/delivery-partners`; PATCH `/logistics/delivery-partners/:id`; GET, POST `/logistics/delivery-runs`; GET `/logistics/delivery-runs/:id`; POST `/logistics/delivery-runs/:id/shipments`; POST `/logistics/delivery-runs/:id/dispatch`; POST `/logistics/delivery-runs/:id/complete`; POST `/logistics/delivery-runs/:id/cancel`. **§8.3:** GET `/logistics/shipments`; GET `/logistics/shipments/:id`; POST `/logistics/shipments/:id/pickup-record`; POST `/logistics/shipments/:id/status-updates`; POST `/logistics/shipments/:id/failed-attempts`; POST `/logistics/shipments/:id/resolve-exception`; POST `/orders/:id/receipt-code`; POST `/logistics/shipments/:id/receipt-proofs`; GET `/orders/:id/shipment`; GET `/orders/:id/pickup-record`; POST `/quantity-adjustments/:id/approve`; POST `/quantity-adjustments/:id/decline` |
| 19 | Acceptance, complaints, auto-accept job | Complaint after the window refused. | **§8.4:** POST `/orders/:id/accept-delivery`; POST `/orders/:id/complaints`; GET `/complaints`; GET `/complaints/:id`; GET `/complaints/:id/evidence/:attachment_id`; POST `/complaints/:id/responses`; GET `/admin/complaints`; POST `/admin/complaints/:id/resolve`. **§15:** job "Auto-accept delivery" |
| 20 | Payout methods, settlements, payouts | Cap holds across settlement versions; held while a complaint is open; account-number reveal is audited and refused without `payouts`. | **Module 9:** GET, POST `/farmers/me/payout-method`; GET `/admin/payout-methods`; POST `/admin/payout-methods/:id/verify`; POST `/admin/payout-methods/:id/reject`; POST `/admin/payout-methods/:id/account-number-accesses`; GET `/admin/settlements`; GET `/orders/:id/settlement`; GET `/farmers/me/payouts`; GET, POST `/admin/payouts`; POST `/admin/payouts/:id/start-processing`; POST `/admin/payouts/:id/mark-paid`; POST `/admin/payouts/:id/mark-failed`; POST `/admin/payouts/:id/reverse` |
| 21 | Demand requests, offers, order from offer | Offers hidden from other farmers; one live offer. | **Module 13:** POST, GET `/demand-requests`; GET `/buyers/me/demand-requests`; GET `/demand-requests/:id`; POST `/demand-requests/:id/close`; POST, GET `/demand-requests/:id/offers`; GET `/farmers/me/demand-offers`; GET, PATCH `/demand-offers/:id`; POST `/demand-offers/:id/withdraw`; PUT `/demand-offers/:id/listing`; GET `/demand-offers/:id/order-draft`; POST `/admin/demand-requests/:id/remove`; POST `/admin/demand-offers/:id/remove`. **§15:** job "Expire demand requests" |
| 22 | Price gap and savings | Missing input gives "No recent data". | **Module 13:** GET `/price-gaps`; GET `/crops/:id/price-gap` |
| 23 | Dashboards, support, reconciliation, reports and CSV | Each permission sees only its sections. | **§11.1:** GET `/dashboards/farmer`; GET `/dashboards/buyer`; GET `/dashboards/admin`; GET `/dashboards/logistics`; GET `/dashboards/general`. **§11.4:** POST, GET `/support-requests`; GET `/support-requests/:id`; GET `/support-requests/:id/attachments/:attachment_id`; POST `/support-requests/:id/messages`; GET `/admin/support-requests`; PATCH `/admin/support-requests/:id`. **§11.5:** GET, POST `/admin/reconciliation-items`; POST `/admin/reconciliation-items/:id/resolve`; GET `/admin/reports-export/orders`; GET `/admin/reports-export/payments`; GET `/admin/reports-export/refunds`; GET `/admin/reports-export/payouts`; GET `/admin/reports-export/orders-by-district-crop` |


### Placed in the nearest step

The build descriptions above do not name these rows, so each is placed in the nearest step.

| Step | Rows |
|---|---|
| 2 | Purge tokens job |
| 4 | `GET /markets` |
| 5 | `GET /admin/users`, `GET /admin/users/:id`, `POST /admin/users/:id/reinstate`, `GET /admin/audit-entries` |
| 6 | `POST /admin/users/:id/withdraw-verification` |
| 8 | Listing pause, resume and archive |
| 10 | Auto-expire prices job |
| 11 | `POST /admin/conversations/:id/transcript-accesses` |
| 12 | Delivery check, order history, order policies, `GET /admin/orders`, `GET /admin/orders/:id` |
| 13 | `POST /admin/orders/:id/cancel` |
| 15 | `GET /logistics/orders` |
| 18 | Order contacts, delivery partners, failed attempts, resolve exception, quantity-adjustment approve and decline, `GET /orders/:id/pickup-record` |
| 21 | Admin removal of demand requests and offers |

### Prepare before this step

| Step | Prepare |
|---|---|
| 2 | Email SMTP (tests use a stub) |
| 3 | Google client id |
| 4 | Upazila list |
| 6 | Cloudinary account |
| 12 | Policy texts in bn and en (can be entered with POST /admin/policies from step 7) |
| 16 | Payment provider (fake gateway first) |

---

## 18. Decisions

Numbers are referred to in the tables above as "decision N".

| # | Topic | Decision |
|---|---|---|
| 1 | Withdrawing farmer verification (FR-3h) | `live_listings` also requires the owner's role to be `farmer`. Schema changed. |
| 2 | Permissions with no matching value | Thresholds under `settings`, complaints under `refunds`, support under `reports`. |
| 3 | Payment gateway | Build against a small interface with a fake gateway until a provider is chosen. |
| 4 | AI image check (FR-11) | A stub that returns `uncertain` until a service is chosen. |
| 5 | Extra charge for excess quantity (FR-28e) | A second payment attempt for the difference only. It must succeed before the extra quantity ships. |
| 6 | Paying a farmer | One audited endpoint reveals the full account number to `payouts` staff. Recorded in `CLAUDE.md`. |
| 7 | Invoices (FR-24e) | Printable HTML, no PDF package for now. Number `INV-<order number>-<attempt>`. |
| 8 | "Hide" a listing (FR-36d) | `removed` serves for both hide and remove. |
| 9 | Removing a crop alias | `DELETE` on `crop_aliases` granted to the app role. Schema changed. |
| 11 | Agreed terms from chat (FR-13g) | Prefill the listing and asking price; the buyer types the rest. |
| 12 | Order units | An order uses the listing's unit. Offers in another unit are converted through kg. |
| 13 | Promotion timing | The discount is fixed when operations set the delivery charge. |
| 14 | Refunds and cancellation amounts | The admin enters the amount. A negative farmer balance is flagged for manual recovery. |
| 15 | Suspended farmer, `requested` order (FR-2e, FR-2f) | May not accept; may reject or let it expire. |
| 16 | First admin account | A one-off command-line script that grants all permissions. |
| 17 | Email provider | Brevo SMTP through `nodemailer`. |
| 19 | Orders of a withdrawn farmer (FR-3h) | For orders in progress, check that the user is that order's farmer, not that their current role is `farmer`. An unanswered `requested` order is not in progress: a withdrawn farmer may only reject it or let it expire. Anyone with an order or settlement still awaiting payment may also use `/farmers/me/payout-method`. |
| 20 | Authorization | No row-level security. Express middleware plus an ownership check in every model query. Policies stay in the schema, disabled. One pool; the app role also gets `DELETE` on `auth_tokens` for the purge job. Schema changed. |
| 21 | Job scheduling | Scheduled jobs run with `node-cron` inside the server. |

Decisions 1, 9 and 20 change `schema_extras.sql`. For a database that already exists, run `schema_patch.sql` once.

### Still open

10. **Seed data.** Upazilas (about 495) and policy texts are not seeded. Addresses, listings and orders cannot
    work without upazilas. The upazila list will be supplied later. Policy texts in Bengali and English are
    still needed.
18. **Backups (FR-40e).** Which host, and what retention period?