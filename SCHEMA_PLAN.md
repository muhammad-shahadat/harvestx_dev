# HarvestX PostgreSQL Schema Plan

This plan sits between `TECHNICAL_FLOW.md` and the PostgreSQL migrations. It lists the tables, their key columns, the constraints, and the rules the database must enforce. It is not SQL. Column lists show the important fields; the migrations add the rest of the routine columns.

Target: PostgreSQL 16 or later. Extensions: `pgcrypto` (UUIDs, hashing), `citext` (case-insensitive email), `pg_trgm` (partial crop-name search, FR-6a).

## 1. Conventions

| Topic | Rule |
|---|---|
| Primary keys | `uuid` (`gen_random_uuid()`) for records that appear in URLs or the API. `bigint identity` for high-volume, append-only tables: messages, notifications, status history, shipment events, audit. |
| Timestamps | Always `timestamptz`, stored in UTC and shown in Asia/Dhaka (FR-39d). Calendar dates with no time (availability date, required-by date, observation date) use `date` and are read as Dhaka dates. |
| Standard columns | `created_at`, `updated_at` on every mutable table. `created_by` where a person makes the record. |
| Money | `numeric(14,2)`, always BDT (FR-39b). Never `float`. Payment tables carry `currency char(3)` with `CHECK = 'BDT'` so provider data can be checked (FR-24a). |
| Quantities | `numeric(14,3)` in the listing's unit, plus `*_kg numeric(14,3)` wherever aggregation or price-per-kg needs it (FR-16b). |
| Unit conversion | `units.kg_equivalent numeric(12,4)`. The kg factor is copied into the order snapshot so later changes to the unit table don't alter old orders. |
| Enums | Native PostgreSQL enums for fixed lifecycles (listed in §2.3). Lookup tables for anything Administrators maintain (crops, units, markets). |
| Deletion | No soft-delete flag by default. Records leave the active set through their status (`archived`, `withdrawn`, `deactivated`). Hard deletes only for user blocks and expired tokens. |
| Append-only tables | `order_status_history`, `shipment_events`, `audit_entries`, `price_entry_revisions`, `listing_stock_movements`. The app role gets `INSERT`/`SELECT` only, and a trigger rejects `UPDATE`/`DELETE` (FR-21d, FR-36h). |
| Masked text | Columns that hold free text from users (message body, listing description, demand notes, offer notes, order notes) store **masked** text only (FR-14d). The raw text is never written. |
| Encrypted fields | Farmer card number and payout account numbers are encrypted in the application (AES-GCM with an externally managed key) and stored as `bytea`. A plain `*_last4` column is kept for display (FR-31c, FR-40a). |
| Files | Every file lives in cloud storage. The database stores only `storage_key`, the bucket (`public` or `private`), the MIME type and the size. Verification documents and evidence go in the private bucket (FR-40d). |

## 2. Shared building blocks

### 2.1 Polymorphic references

Reports, notifications, audit entries and attachments point at different kinds of records. They use `entity_type` (enum) plus `entity_id` (uuid/text). Reports are the exception: they use explicit nullable foreign keys with `CHECK (num_nonnulls(...) = 1)`, because they need referential integrity.

### 2.2 `attachments`

One table for every uploaded file that is not a listing photo: verification documents, pickup evidence, proof of receipt, complaint evidence, and support attachments.
`id, bucket, storage_key, mime_type, byte_size, uploaded_by, created_at`. Owning tables reference it through link tables or `attachment_id` columns.

### 2.3 Enum types

| Enum | Values | Source |
|---|---|---|
| `user_role` | general_user, farmer, buyer, admin, logistics_operator | FR-2a |
| `account_status` | pending_email_verification, active, suspended, banned, deactivated | FR-1b, FR-2e, FR-36e |
| `application_kind` | farmer, buyer | FR-3, FR-4 |
| `application_status` | pending, approved, rejected, correction_requested | FR-3c |
| `staff_permission` | approvals, listing_moderation, reports, refunds, payouts, price_entries, master_data, settings, reconciliation, logistics, user_management, audit_view | FR-2d, FR-36f |
| `listing_status` | draft, pending_approval, live, rejected, changes_requested, paused, archived, removed | FR-8, FR-12, FR-36d |
| `revision_status` | draft, pending, approved, rejected, changes_requested, superseded | FR-12b |
| `grade` | A, B, C | FR-9f, FR-28b |
| `ai_check_result` | pending, match, mismatch, uncertain, failed | FR-11a |
| `order_status` | requested, changes_proposed, awaiting_aggregation, awaiting_payment, confirmed, completed, cancellation_requested, cancelled, rejected, expired | FR-17 to FR-22 |
| `payment_status` (on order) | unpaid, pending, paid, partially_refunded, refunded | FR-21b |
| `delivery_status` (on order) | not_scheduled, scheduled, ready_for_pickup, picked_up, in_transit, delivery_attempted, delivered, delivery_exception | FR-27e, FR-29a |
| `acceptance_status` | not_applicable, pending, accepted, auto_accepted, complained | FR-30 |
| `payment_txn_status` | initiated, pending, succeeded, failed, cancelled | FR-24 |
| `refund_status` | requested, approved, processed, failed | FR-25d |
| `shipment_status` | scheduled, picked_up, in_transit, delivery_attempted, delivered, delivery_exception | FR-29a |
| `payout_status` | pending, processing, paid, failed, reversed | FR-32b |
| `complaint_type` | missing_quantity, wrong_crop, damage, spoilage, spec_mismatch | FR-30c |
| `complaint_resolution` | rejected, adjustment, partial_refund, full_refund | FR-30f |
| `price_type` | retail, farm_gate | FR-34a |
| `demand_status` | open, expired, closed, removed | FR-41g, FR-41i |
| `offer_status` | active, locked, withdrawn, removed | FR-41c |
| `report_status` | open, under_review, action_taken, dismissed | FR-15b |
| `support_status` | open, in_progress, waiting_on_user, resolved, closed | FR-37d |
| `actor_type` | user, system, gateway | FR-21c |

The FR list doesn't fix report and support status values, so the values above are proposals.

## 3. Tables by data store

### D1 Users & Accounts (FR-1, FR-2, FR-3f/g/h, FR-4)

**`users`**: `id, email citext UNIQUE, password_hash NULL, google_sub text UNIQUE NULL, email_verified_at, role user_role DEFAULT general_user, account_status, full_name, mobile_number, preferred_language ('bn'|'en', default 'bn'), last_login_at`.
- `CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL)`.
- One email maps to one account (FR-1g). Google sign-in with an existing email attaches `google_sub` to the same row.
- `mobile_number` has no OTP (FR-1e). The API exposes it only to admin and logistics staff (FR-1f). The API does not use RLS, so this is enforced in the API alone (§4).

**`auth_tokens`**: `id, user_id, purpose ('email_verify'|'password_reset'), token_hash UNIQUE, expires_at, used_at`. Only the hash is stored. Expired rows are purged.

**`user_sessions`**: `id, user_id, refresh_token_hash UNIQUE, user_agent, ip, created_at, expires_at, revoked_at`. Used for logout (FR-1c) and to revoke all sessions on a ban.

**`staff_permissions`**: PK `(user_id, permission)`, plus `granted_by, granted_at`. Only rows for admin or logistics staff (FR-2d).

**`account_restrictions`**: append-only history: `id, user_id, action ('suspend'|'ban'|'reinstate'), reason, actor_id, created_at`. `users.account_status` holds the current state.

**`addresses`**: `id, user_id, label, district_id, upazila_id, address_line, landmark, purpose ('pickup'|'delivery'|'both'), is_default, archived_at`. Orders copy the address into their snapshot, so archiving one never breaks history.

**`farmer_profiles`**: `user_id PK, district_id, upazila_id, verified_at, application_id`. This row exists only once the farmer is approved. "Verified" means `users.role = 'farmer'` and the profile exists (FR-7d).

**`buyer_profiles`**: `user_id PK, business_name, business_type ('wholesaler'|'retailer'|'restaurant'|'hotel'|'other'), contact_person, business_mobile, address_id, approved_at, application_id`.

**Hiding listings on suspension (FR-3h, FR-36e).** Listings are not changed. The "live listing" query (§4.1) requires the owner to be `active`, so reinstating a user brings their listings back automatically.

### D2 Verification Records (FR-3a to 3e, FR-4)

**`role_applications`**: `id, user_id, kind application_kind, status application_status, submitted_at, decided_by, decided_at, decision_reason, supersedes_id NULL`.
- Each resubmission is a new row linked by `supersedes_id`, so the history is kept (FR-3d, FR-4c).
- Partial unique index: one `pending` application per user.

**`farmer_application_details`**: `application_id PK, full_name, district_id, upazila_id, farm_address, farmer_card_number_enc bytea, farmer_card_last4`.

**`buyer_application_details`**: `application_id PK, business_name, business_type, contact_person, mobile, address_line, district_id, upazila_id`.

**`application_documents`**: `application_id, attachment_id, doc_type ('farmer_card_front'|'farmer_card_back'|'trade_license'|'other')`. The files sit in the private bucket and only staff with `approvals` permission can open them (FR-3e, FR-4e).

**On approval,** one transaction updates `users.role`, inserts the farmer or buyer profile, writes an audit entry, and creates a notification.

### D3 Crop & Location Master Data (FR-36g)

- **`districts`**: `id smallint, name_bn, name_en, division_name_en`. Seeded with all 64 districts.
- **`upazilas`**: `id, district_id, name_bn, name_en`. `UNIQUE (district_id, name_en)`.
- **`markets`**: `id, name_bn, name_en, district_id, upazila_id NULL, is_dhaka_reference bool, is_active`. FR-33b uses `is_dhaka_reference`.
- **`crops`**: `id, name_bn, name_en, is_active`.
- **`crop_aliases`**: `id, crop_id, alias, lang`. Trigram GIN index on `alias`, `crops.name_bn` and `crops.name_en` for partial-match search (FR-6a).
- **`units`**: `id, code UNIQUE, name_bn, name_en, kg_equivalent numeric(12,4) CHECK > 0, is_active`.

### D4 Listings and D5 Images (FR-8 to FR-12)

FR-12b requires the approved version to stay live while an edit waits for review. This splits a listing into two parts:

- **Operational fields** apply immediately: quantity, minimum purchase quantity, availability date, price, stock and status. They live on `listings`.
- **Reviewed content** needs approval: crop, variety, description, photos, location and packaging. It lives on `listing_revisions`.

**`listings`**: `id, farmer_id, status listing_status, live_revision_id NULL, pending_revision_id NULL, unit_id, available_quantity numeric CHECK >= 0, min_purchase_quantity CHECK > 0, availability_date, asking_price NULL CHECK > 0, farmer_grade grade NULL, admin_note, published_at`.
- `asking_price NULL` means the listing shows "Price negotiable" (FR-7b, FR-9g).
- Out of Stock is derived from `available_quantity = 0` and is not stored (FR-9i).
- `crop_id, district_id, upazila_id` are copied from the live revision into `listings` when it is approved, so search and aggregation can filter without a join.

**`listing_revisions`**: `id, listing_id, revision_no, status revision_status, crop_id, variety, description (masked), district_id, upazila_id, pickup_area, submitted_at, reviewed_by, reviewed_at, review_reason, ai_check_summary ('ok'|'flagged'|'check_failed')`.

**`revision_packaging`**: `revision_id, packaging_type ('sack'|'crate'|'bag'|...), weight_kg CHECK > 0` (FR-9h).

**`listing_photos`** (D5): `id, listing_id, storage_key, width, height, byte_size, capture_source ('camera'|'gallery'), captured_at NULL, gps_lat NULL, gps_lng NULL, ai_result ai_check_result, ai_checked_at, ai_crop_name_checked, ai_raw jsonb, farmer_sent_to_review bool, admin_image_decision ('approved'|'replacement_required'|'rejected') NULL, uploaded_at`.
- Missing GPS is visible to admins as `gps_lat IS NULL` (FR-10g).
- A failed AI check does not block submission (FR-11f).

**`revision_photos`**: `revision_id, photo_id, position`. Unchanged photos are reused across revisions. The API checks that a revision has at least one photo and no more than the configured maximum (FR-10f).

**Drafts survive upload failures (FR-10e).** The draft revision row exists before any upload, and failed uploads never touch it.

**`listing_stock_movements`** (append-only): `id, listing_id, delta, reason ('manual'|'reserve'|'release'|'pickup_adjustment'), order_id NULL, actor_id NULL, created_at`.

### D6 Conversations & Messages (FR-13)

**`conversations`**: `id, buyer_id, farmer_id, listing_id NULL, offer_id NULL, created_at, last_message_at, buyer_last_read_at, farmer_last_read_at`.
- `CHECK (num_nonnulls(listing_id, offer_id) = 1)`, because a conversation starts from either a listing or an offer (FR-13a).
- `UNIQUE (buyer_id, listing_id)` and `UNIQUE (buyer_id, offer_id)`, so each buyer gets one thread per listing or offer.
- Only buyers can create conversations (FR-13b). The API checks that `buyer_id` is the creator.

**`messages`**: `id bigint, conversation_id, sender_id, body (masked), was_masked bool, created_at`. Index `(conversation_id, id)`.

Admin access to a chat (FR-13f) is allowed only when a report, complaint or support case links to that conversation. Every read writes an `audit_entries` row with `action = 'chat.read'`.

### D7 Reports, Blocks, Masking (FR-14, FR-15)

**`reports`**: `id, reporter_id, target_listing_id, target_message_id, target_user_id, target_demand_id, target_offer_id, reason ('misleading'|'abusive'|'suspicious'|'spam'|'other'), note, status report_status, outcome, handled_by, handled_at`.
- `CHECK (num_nonnulls(target_*) = 1)`.

**`user_blocks`**: PK `(blocker_id, blocked_id)`, plus `created_at`. `CHECK (blocker_id <> blocked_id)`. Unblocking deletes the row. Blocks affect chat only (FR-15d).

**`masking_events`**: `id bigint, user_id, context ('message'|'listing_description'|'demand'|'offer'|'order_note'), source_id, matched_kinds text[] ('phone'|'url'|'email'), created_at`. Index `(user_id, created_at)` so FR-14e can count repeat offenders.

### D8 Thresholds & Aggregation (FR-16 to FR-18)

**`aggregation_thresholds`**: `id, district_id, crop_id, min_kg CHECK > 0, is_active, set_by, created_at, deactivated_at`.
- Partial unique index on `(district_id, crop_id) WHERE is_active`.
- Changing a threshold deactivates the old row and inserts a new one, so the history is kept and audited (FR-16c).

**`aggregation_pools`**: `id, district_id, crop_id, status ('collecting'|'reached'|'closed'), total_kg numeric DEFAULT 0, opened_at, deadline_at, reached_at, closed_at, closed_by`.
- Partial unique index: one pool per `(district_id, crop_id)` with status `collecting` or `reached`.
- Each pool reads the **current** active threshold, so a threshold change applies to orders that are not yet confirmed (FR-16c).
- An order accepted while the pool is `reached` is confirmed immediately (FR-17e). Operations staff close the pool when the run is dispatched.
- With no active threshold, the order skips the pool entirely (FR-16d).

**Aggregation columns on `orders`:** `aggregation_pool_id NULL, counted_kg, counted_at, shortfall_choice ('wait'|'cancel') NULL, wait_until NULL`.

**Atomic confirmation (FR-17d).** In one transaction:
1. Lock the pool row with `SELECT ... FOR UPDATE`.
2. Add the order's kg to `total_kg`.
3. If the total meets the threshold, set every counted `awaiting_aggregation` order in the pool to `awaiting_payment` with a `payment_deadline_at`.

The pool row lock means no order is counted or confirmed twice.

**Progress (FR-18a)** reads `total_kg` and the threshold only. It never returns other buyers' rows.

### D9 Orders & Reservations (FR-19 to FR-22, FR-28, FR-30)

**`orders`**: `id, order_number text UNIQUE (e.g. HX-2026-000123), buyer_id, farmer_id, listing_id, source ('listing'|'chat'|'offer'), conversation_id NULL, offer_id NULL, current_snapshot_id, buyer_note (masked)`, plus:
- **Status columns, tracked separately (FR-21b):** `order_status, payment_status, delivery_status, acceptance_status`. Refund and payout status come from their own tables (D11, D14) and are mirrored here only as `refund_total` and `payout_state` for dashboards.
- **Deadlines** for the scheduler (§5): `acceptance_deadline_at, change_confirm_deadline_at, aggregation_deadline_at, wait_until, payment_deadline_at, inspection_ends_at`.
- **Milestones:** `accepted_by_farmer_at, confirmed_at, paid_at, delivered_at, buyer_accepted_at`. `delivered_at` and `buyer_accepted_at` are separate (FR-30g).

**`order_snapshots`** (versioned, append-only; FR-21a): `id, order_id, version, is_current`, plus copied terms:
- **Product:** crop names (bn/en), variety, description, farmer grade, photo key, packaging.
- **Quantity and price:** `unit_code, unit_kg_equivalent, quantity, quantity_kg, unit_price, subtotal`.
- **Charges:** `delivery_charge, platform_charge, discount, promotion_id, total_payable, commission_rate`.
- **Delivery:** address (jsonb copy), requested delivery date.
- **Policies:** `cancellation_policy_version, adjustment_policy_version, settlement_policy_version, quantity_tolerance_pct`.
- **Settings used:** the business-setting values in force when the order was created (FR-38b), as jsonb.

A new version is created only when agreed changes are confirmed, or when operations set the delivery charge. Partial unique index: one `is_current` per order.

**`order_change_proposals`**: `id, order_id, proposed_by, quantity, unit_price, delivery_date, status ('pending'|'confirmed'|'declined'|'expired'), deadline_at, responded_at` (FR-20b, FR-20d).

**`order_status_history`** (append-only; FR-21c, FR-21d): `id bigint, order_id, status_kind ('order'|'payment'|'delivery'|'acceptance'|'refund'|'payout'), from_value, to_value, actor_type, actor_id NULL, reason, created_at`. Index `(order_id, id)`.

**`stock_reservations`** (FR-20e to 20g): `id, order_id, listing_id, quantity, quantity_kg, status ('active'|'released'|'consumed'), expires_at, released_at, release_reason`.
- Partial unique index: one `active` reservation per order.
- **Atomicity (FR-20f):** the reservation is one statement: `UPDATE listings SET available_quantity = available_quantity - q WHERE id = ? AND available_quantity >= q`. If no row is updated, the order loses the race. Together with `CHECK (available_quantity >= 0)`, this means stock can never be over-allocated, and the first order accepted wins.
- Releasing a reservation adds the quantity back and writes a `listing_stock_movements` row in the same transaction.

**`cancellation_requests`** (requests after payment; FR-22b, FR-22c): `id, order_id, requested_by, reason, order_stage, status ('pending'|'approved'|'rejected'), decided_by, decided_at, decision_note, refund_id NULL`.

**`quantity_adjustments`** (FR-28d to 28f): `id, order_id, pickup_record_id, ordered_qty, actual_qty, kind ('shortage'|'excess'), within_tolerance bool, extra_charge NULL, buyer_decision ('pending'|'approved'|'declined') NULL, price_adjustment, refund_id NULL, created_at`.

**`policy_acknowledgements`** (FR-22a, FR-28g, FR-31f): `user_id, order_id NULL, policy_kind ('cancellation'|'adjustment'|'settlement'), policy_version, acknowledged_at`. This records that the farmer saw the policy before accepting and that the buyer saw it before paying.

### D10 Payments & Invoices (FR-23, FR-24)

**`payments`**: `id, order_id, attempt_no, gateway, merchant_ref text UNIQUE, provider_txn_id text UNIQUE NULL, amount, currency, status payment_txn_status, initiated_at, verified_at, is_late bool, late_resolution ('reinstated'|'refund_required'|'refunded') NULL, raw_verification jsonb`.
- Partial unique index: one `initiated` or `pending` payment per order. Starting a new payment fails while one is still open (FR-24c).
- A payment is verified only when the provider response matches `merchant_ref`, `amount` and `currency` (FR-24a).

**`payment_webhook_events`**: `id, provider, provider_event_id UNIQUE, payment_id NULL, payload jsonb, received_at, processed_at, processing_error`. Because `provider_event_id` is unique, a callback is applied once even if the gateway sends it twice (FR-24b).

**`invoices`**: `id, order_id, payment_id, kind ('invoice'|'receipt'), document_number UNIQUE, amounts jsonb, issued_at, storage_key NULL`. The PDF can be generated on demand (FR-24e).

No card or wallet credentials are stored anywhere (FR-40f).

### D11 Refunds (FR-25)

**`refunds`**: `id, payment_id, order_id, amount CHECK > 0, reason, category ('cancellation'|'shortage'|'complaint'|'late_payment'|'other'), affects_product_value bool, complaint_id NULL, cancellation_request_id NULL, status refund_status, provider_refund_ref, requested_by, approved_by, processed_at, failure_reason`.
- **Cap (FR-25c):** lock the `payments` row, then check that existing non-failed refunds plus the new amount are no more than `payments.amount`, all in one transaction. A trigger enforces the same check.
- Refunds with `affects_product_value = true` reduce the farmer's net payable (FR-25e, FR-31d).

### D12 Delivery & Shipments (FR-26 to FR-29)

- **`service_areas`**: `id, district_id, upazila_id NULL, supports_pickup, supports_delivery, is_active` (FR-26a).
- **`delivery_routes`**: `id, origin_district_id, destination_district_id, is_active, base_fee NULL`. `UNIQUE (origin, destination)`. The route check runs when the order is created (FR-26b).
- **`order_delivery_plans`**: `order_id PK, delivery_charge, pickup_window_start, pickup_window_end, delivery_window_start, delivery_window_end, set_by, set_at`. Checkout is enabled only once this row exists (FR-26c, FR-23a).
- **`pickup_preparations`**: `order_id PK, pickup_location, pickup_window_start, pickup_window_end, packaging_details, package_count, ready_at` (FR-27c to 27e).
- **`delivery_partners`**: `id, name, contact_phone, vehicle_type, vehicle_reg, notes, is_active, created_by`. Partners are records, not users (FR-27b).
- **`delivery_runs`**: `id, partner_id, vehicle_reg, run_date, district_id, status, created_by`. One run carries one or more orders (FR-27a).
- **`shipments`**: `id, order_id UNIQUE, run_id, partner_id, status shipment_status, confirmation_code_hash, failed_attempts int DEFAULT 0, scheduled_at, delivered_at`. The API only creates a shipment for an order with `payment_status = 'paid'` (FR-23f).
- **`shipment_events`** (append-only timeline; FR-29b): `id bigint, shipment_id, status, reason NULL, notes, recorded_by, occurred_at`. `CHECK (status NOT IN ('delivery_attempted','delivery_exception') OR reason IS NOT NULL)`.
- **`delivery_attempts`** (FR-22d, FR-22e): `id, shipment_id, kind ('pickup'|'delivery'), attempted_at, reason, parties_notified, evidence_attachment_id NULL, rescheduled_to`. When `failed_attempts` reaches the configured maximum, the shipment moves to `delivery_exception`.
- **`pickup_records`** (FR-28a to 28c): `id, shipment_id UNIQUE, picked_up_at, package_count, actual_quantity, actual_kg, operator_grade grade, farmer_acknowledged bool, recorded_by`. Evidence goes through `pickup_record_attachments`.
- **`receipt_proofs`** (FR-29d, FR-29e): `id, shipment_id, method ('confirmation_code'|'signature'|'photo'|'recipient_confirmation'), attachment_id NULL, recorded_by, recorded_at`. A trigger blocks `shipments.status = 'delivered'` unless a proof row exists.

### D13 Complaints (FR-30)

**`complaints`**: `id, order_id, buyer_id, type complaint_type, description, affected_quantity, status ('open'|'farmer_responded'|'resolved'), resolution complaint_resolution NULL, resolution_reason, refund_id NULL, resolved_by, resolved_at, created_at`.
- The API allows a complaint only before `orders.inspection_ends_at`.
- Partial index on open complaints per order. Payout eligibility checks it (FR-30h).

**`complaint_responses`**: `id, complaint_id, author_id, author_role ('buyer'|'farmer'|'admin'), body, created_at`. Evidence goes through `complaint_attachments` (complaint or response, attachment).

### D14 Payout Details & Settlements (FR-31, FR-32)

**`payout_methods`**: `id, farmer_id, kind ('mfs'|'bank'), provider (bKash, Nagad, Rocket, or bank name), account_name, account_number_enc bytea, account_last4, branch, routing_number, status ('pending_verification'|'verified'|'rejected'|'superseded'), verified_by, verified_at`.
- Partial unique index: one non-superseded method per farmer.
- Any change creates a new row that needs verification again (FR-31b).

**`settlements`** (one statement per order, versioned; FR-31h): `id, order_id, version, is_current, quantity_basis ('accepted'|'actual'), quantity, unit_price, product_value, commission_rate, commission_amount, refunds_deducted, adjustments_deducted, net_payable, eligibility ('held'|'eligible'), hold_reason, computed_at`.
- `net_payable = product_value - commission - refunds - adjustments`. There is no transport deduction (FR-31e).
- A new version is written when a refund or adjustment changes the amounts.

**`payouts`**: `id, settlement_id, order_id, farmer_id, payout_method_id, amount CHECK > 0, status payout_status, channel, reference, paid_on date, attempt_no, retry_of_id NULL, reason, recorded_by, created_at`. Every attempt is kept (FR-32c).
- **Cap (FR-32d):** lock the settlement row, then check that `paid` payouts plus the new amount are no more than `net_payable`.
- The API refuses a payout if the payout method is not `verified` or the settlement is not `eligible`.

### D15 Price Entries (FR-33, FR-34, FR-42e)

**`price_entries`**: `id, price_type, crop_id, market_id, price, unit_id, price_per_kg (stored, derived from the unit table), observed_on date, source, is_expired bool, expired_at, expired_reason ('manual'|'auto'), created_by`.
- "Current" means `NOT is_expired AND observed_on >= today_dhaka - freshness_window`. Applying the window when reading means stale data never shows as current, even before the job runs (FR-34d).
- Index `(price_type, crop_id, observed_on DESC)`.

**`price_entry_revisions`** (append-only; FR-34b): `id, price_entry_id, old_values jsonb, new_values jsonb, changed_by, reason, changed_at`.

### D16 Demand Requests & Offers (FR-41)

**`demand_requests`**: `id, buyer_id, crop_id, quantity, unit_id, district_id, upazila_id, required_by date, max_price_per_unit NULL, notes (masked), status demand_status, closed_at, removed_by`.
- Index `(status, district_id, crop_id)` for the farmer filters (FR-41b).

**`demand_offers`**: `id, demand_id, farmer_id, quantity, unit_id, price_per_unit, available_on, listing_id NULL, note (masked), status offer_status, locked_at, created_at, updated_at`.
- Partial unique index on `(demand_id, farmer_id)` for `active` or `locked` offers, so a farmer has one live offer per request (FR-41c).
- The offer becomes `locked` when the buyer starts a chat or an order from it.
- The API checks that `listing_id` belongs to the offering farmer and is approved.

### D17 Notifications & Support (FR-37)

**`notifications`**: `id bigint, user_id, type text, params jsonb, entity_type, entity_id, read_at NULL, created_at`.
- The text is built in the UI from `type` and `params`, so notifications appear in either language (FR-39a).
- Partial index `(user_id, created_at DESC) WHERE read_at IS NULL`.
- Notices for staff roles, such as the threshold-reached notice, go as one row to each staff user with the relevant permission.

**`support_requests`**: `id, requester_id, order_id NULL, subject, status support_status, assigned_to NULL, created_at, updated_at`.

**`support_messages`**: `id, support_request_id, author_id, body, is_staff bool, created_at`.

### D18 Business Settings (FR-38, FR-42d)

**`business_settings`** (versioned key/value): `id, key, value jsonb, version, effective_from, set_by, reason`.
- Unique `(key, version)`. The current value is the highest version.
- **Keys:**
  - **Fees:** `platform_charge`, `commission_rate`.
  - **Order periods:** `acceptance_period_hours`, `change_confirm_period_hours`, `payment_period_hours`.
  - **Aggregation:** `aggregation_deadline_hours`, `aggregation_wait_hours`.
  - **Delivery and inspection:** `inspection_period_hours`, `quantity_tolerance_pct`, `max_failed_delivery_attempts`.
  - **Prices:** `price_freshness_days`.
  - **Uploads:** `image_max_bytes`, `image_max_count`, `image_allowed_types`.
  - **Savings view:** `savings.default_sample_kg`, `savings.min_listings`, `savings.weight_deduction_pct`, `savings.traditional_commission_pct`, `savings.traditional_transport_per_kg`, `savings.harvestx_commission_pct` (defaults to `commission_rate`).
- Each change writes an audit row and applies only to new orders through the snapshot (FR-38b).

**`policy_documents`**: `id, kind ('cancellation'|'adjustment'|'settlement'), version, body_bn, body_en, effective_from`. Orders and acknowledgements reference `(kind, version)`.

**`promotions`**: `id, name, kind ('percent'|'fixed'), value, starts_at, ends_at, district_id NULL, crop_id NULL, min_subtotal NULL, is_active, created_by` (FR-23c).

**`reconciliation_items`** (FR-38c): `id, record_type ('payment'|'refund'|'payout'), record_id, provider_ref, system_amount, provider_amount, discrepancy, status ('open'|'resolved'), resolution_note, resolved_by, resolved_at`.

### D19 Audit History (FR-36h)

**`audit_entries`** (append-only, no update or delete): `id bigint, actor_id NULL, actor_type, action text (e.g. 'application.approve', 'threshold.update', 'refund.process', 'chat.read'), entity_type, entity_id, reason, old_values jsonb, new_values jsonb, ip inet NULL, created_at`.
- Index `(entity_type, entity_id, created_at)` and `(actor_id, created_at)`.
- Only users with the `audit_view` permission can read it.

## 4. Access control and data protection

1. **Enforced in the API (FR-2b).** Each request loads the role, the account status and the staff permissions, then checks them. The guard rules are:
   - **Suspended users** can't create listings, conversations, orders, demands or offers (FR-2e).
   - **Unapproved buyers** can't create conversations, orders or demands (FR-4d).
   - **Blocks** stop new messages in either direction (FR-15c).
2. **Ownership checks (FR-40g).** The API does not use RLS. The policies in `schema_extras.sql` are kept but disabled.
   - Express middleware checks role and permission, and every model query on user-owned data filters by the owner id from `req.user`.
   - The rules are: participants see their own rows; staff see rows for their permissions; jobs and webhooks have no user and select rows by verified values.
3. **Sensitive columns.** These are never returned by public queries:
   - `users.mobile_number` (FR-1f).
   - Encrypted card and account numbers.
   - The verification document bucket.

   Buyer-facing and farmer-facing views exclude them.

### 4.1 The "live listing" rule

It is used by browse, search, the retail-price sidebar crops, and the savings median (FR-5c, FR-6d, FR-42b). A listing is live when all of the following hold:
- `listings.status = 'live'`
- `live_revision_id IS NOT NULL`
- `available_quantity > 0`
- the owner's `account_status = 'active'`

This should be a SQL view (`live_listings`) so every reader uses the same rule. Supporting indexes: `(upazila_id) WHERE status='live'`, `(crop_id, district_id) WHERE status='live'`.

## 5. Scheduled jobs (timer-driven state changes)

Each job reads an indexed deadline column, locks rows with `FOR UPDATE SKIP LOCKED`, and writes status history plus notifications.

| Job | Reads | Effect | FR |
|---|---|---|---|
| Expire unanswered orders | `orders.acceptance_deadline_at` | requested → expired | 20c |
| Expire unconfirmed changes | `order_change_proposals.deadline_at` | order ends | 20d |
| Aggregation shortfall | `orders.aggregation_deadline_at`, `wait_until` | prompt wait or cancel; release stock on cancel or end of wait | 18b, 18c |
| Expire unpaid orders | `orders.payment_deadline_at` | awaiting_payment → expired, reservation released, operations told of the reduced pool total | 23g, 17f |
| Auto-accept delivery | `orders.inspection_ends_at` with no open complaint | acceptance → auto_accepted, settlement becomes eligible | 30d, 31g |
| Expire demand requests | `demand_requests.required_by` | open → expired | 41g |
| Auto-expire prices | `price_entries.observed_on` | is_expired = true, reason auto | 34d |
| Purge tokens | `auth_tokens.expires_at` | delete | — |

## 6. Concurrency invariants (must hold under parallel requests)

| Invariant | Mechanism |
|---|---|
| Reserved stock never exceeds what is available | Conditional `UPDATE ... WHERE available_quantity >= q` plus `CHECK >= 0` |
| Each order is confirmed once at the threshold | `FOR UPDATE` lock on the `aggregation_pools` row |
| A provider transaction is applied once | `UNIQUE provider_event_id`, `UNIQUE provider_txn_id` |
| One open payment attempt per order | Partial unique index on `payments` |
| Refunds stay within the amount paid | Lock the payment row, then check the sum (plus a trigger) |
| Payouts stay within net payable | Lock the settlement row, then check the sum |
| One active offer per farmer per request | Partial unique index |
| One open application per user | Partial unique index |

## 7. Core relationships (orders path)

```mermaid
erDiagram
  users ||--o| farmer_profiles : has
  users ||--o| buyer_profiles : has
  users ||--o{ listings : "farmer owns"
  listings ||--o{ listing_revisions : versions
  listing_revisions }o--o{ listing_photos : revision_photos
  listings ||--o{ conversations : about
  demand_requests ||--o{ demand_offers : receives
  demand_offers ||--o{ conversations : about
  listings ||--o{ orders : for
  orders ||--o{ order_snapshots : terms
  orders ||--o{ order_status_history : history
  orders ||--o| stock_reservations : holds
  aggregation_pools ||--o{ orders : counts
  orders ||--o{ payments : paid_by
  payments ||--o{ refunds : refunded_by
  orders ||--o| order_delivery_plans : priced
  orders ||--o| shipments : shipped
  delivery_runs ||--o{ shipments : carries
  shipments ||--o{ shipment_events : timeline
  orders ||--o{ complaints : disputes
  orders ||--o| settlements : settles
  settlements ||--o{ payouts : paid_by
```

## 8. Migration order

1. Extensions, enum types, the `attachments` table, and append-only trigger functions.
2. D3 master data. Seed the 64 districts, the upazilas, the base units with kg factors, and a starter crop list in Bengali and English.
3. D1 users, sessions, tokens, permissions, addresses, and profiles. D2 applications and documents.
4. D18 settings, policies and promotions, with default values seeded.
5. D4/D5 listings, revisions, photos and stock movements. Then the `live_listings` view.
6. D16 demand and offers. D6 conversations and messages. D7 reports, blocks and masking events.
7. D8 thresholds and pools. D9 orders, snapshots, history, reservations, proposals, cancellations and acknowledgements.
8. D10 payments, webhooks and invoices. D11 refunds.
9. D12 delivery tables. D13 complaints. Then `quantity_adjustments`, which depends on pickup records and refunds.
10. D14 payout methods, settlements and payouts. D15 price entries and revisions.
11. D17 notifications and support. D19 audit entries. `reconciliation_items`.
12. RLS policies (disabled; the API does not use RLS), grants (the API uses only the app role), and the remaining indexes.

## 9. Open decisions (defaults chosen; confirm before migrations)

1. **Payment gateway.** The schema is gateway-neutral (SSLCommerz, bKash or another). Gateway-specific fields stay in `raw_verification` jsonb.
2. **Encryption.** Encryption at the application level (default) or `pgcrypto` in the database. The application level keeps keys out of the database.
3. **Order status granularity.** `confirmed` covers everything from paid to delivered, and the delivery detail lives in `delivery_status`. Split it if dashboards need finer order states.
4. **Report and support status values** are proposals. The FR list does not fix them.
5. **Platform charge model.** A flat amount or a percentage per order. It is stored as a jsonb setting so either works.

## 10. Module to table map

Each module from `TECHNICAL_FLOW.md`, with the tables it reads and writes. A table that a module writes is usually also read by it; it is listed under Reads only when the module reads it for another purpose. `live_listings` is the view from §4.1.

| # | Module | Reads | Writes |
|---|---|---|---|
| 1 | Authentication and Accounts | `users`, `auth_tokens`, `user_sessions`, `staff_permissions`, `role_applications`, `farmer_application_details`, `buyer_application_details`, `application_documents`, `attachments`, `districts`, `upazilas` | `users`, `auth_tokens`, `user_sessions`, `staff_permissions`, `account_restrictions`, `addresses`, `farmer_profiles`, `buyer_profiles`, `role_applications`, `farmer_application_details`, `buyer_application_details`, `application_documents`, `attachments`, `notifications`, `audit_entries` |
| 2 | Navigation and Discovery | `districts`, `upazilas`, `crops`, `crop_aliases`, `units`, `live_listings`, `listings`, `listing_revisions`, `revision_packaging`, `listing_photos`, `revision_photos`, `users`, `farmer_profiles`, `price_entries`, `markets`, `business_settings` | none |
| 3 | Crop Listings | `crops`, `units`, `districts`, `upazilas`, `stock_reservations`, `business_settings`, `farmer_profiles` | `listings`, `listing_revisions`, `revision_packaging`, `listing_photos`, `revision_photos`, `listing_stock_movements`, `masking_events`, `notifications`, `audit_entries` |
| 4 | Communication | `users`, `buyer_profiles`, `listings`, `demand_offers`, `user_blocks`, `complaints`, `support_requests` | `conversations`, `messages`, `masking_events`, `reports`, `user_blocks`, `demand_offers` (lock on chat start), `notifications`, `audit_entries` (`chat.read`) |
| 5 | Aggregation / Minimum Quantity Engine | `aggregation_thresholds`, `aggregation_pools`, `orders`, `order_snapshots`, `units`, `districts`, `crops`, `business_settings`, `staff_permissions` | `aggregation_thresholds`, `aggregation_pools`, `orders`, `order_status_history`, `stock_reservations`, `listings` (stock release), `listing_stock_movements`, `notifications`, `audit_entries` |
| 6 | Orders | `listings`, `listing_revisions`, `listing_photos`, `revision_packaging`, `units`, `users`, `buyer_profiles`, `addresses`, `service_areas`, `delivery_routes`, `conversations`, `demand_offers`, `business_settings`, `policy_documents` | `orders`, `order_snapshots`, `order_change_proposals`, `order_status_history`, `stock_reservations`, `listings` (stock), `listing_stock_movements`, `cancellation_requests`, `policy_acknowledgements`, `demand_offers` (lock on order), `masking_events`, `notifications` |
| 7 | Checkout and Payment | `orders`, `order_snapshots`, `order_delivery_plans`, `business_settings`, `promotions`, `policy_documents`, `listings`, `cancellation_requests`, `quantity_adjustments`, `complaints` | `payments`, `payment_webhook_events`, `invoices`, `refunds`, `orders`, `order_status_history`, `stock_reservations` (late-payment reinstate), `listings`, `listing_stock_movements`, `policy_acknowledgements`, `notifications`, `audit_entries` |
| 8 | Delivery and Logistics | `orders`, `order_snapshots`, `payments`, `districts`, `upazilas`, `business_settings` | `service_areas`, `delivery_routes`, `order_delivery_plans`, `order_snapshots` (delivery charge version), `pickup_preparations`, `delivery_partners`, `delivery_runs`, `shipments`, `shipment_events`, `delivery_attempts`, `pickup_records`, `pickup_record_attachments`, `receipt_proofs`, `quantity_adjustments`, `complaints`, `complaint_responses`, `complaint_attachments`, `attachments`, `orders`, `order_status_history`, `notifications`, `audit_entries` |
| 9 | Farmer Payout | `orders`, `order_snapshots`, `refunds`, `quantity_adjustments`, `complaints`, `business_settings` | `payout_methods`, `settlements`, `payouts`, `orders` (`payout_state`), `order_status_history`, `notifications`, `audit_entries` |
| 10 | Retail Price Information | `crops`, `markets`, `units`, `live_listings`, `business_settings` | `price_entries`, `price_entry_revisions`, `audit_entries` |
| 11 | Administration and Operations | `listings`, `orders`, `shipments`, `settlements`, `payouts`, `payments`, `refunds`, `audit_entries`, `staff_permissions` | `districts`, `upazilas`, `markets`, `crops`, `crop_aliases`, `units`, `business_settings`, `policy_documents`, `promotions`, `reconciliation_items`, `support_requests`, `support_messages`, `attachments`, `notifications`, `audit_entries` |
| 12 | Cross-Cutting Requirements | `users`, `staff_permissions` (access checks, §4) | none of its own. Its rules shape every table through §1 and §4 |
| 13 | Demand and Savings Insight | `users`, `buyer_profiles`, `crops`, `units`, `districts`, `upazilas`, `listings`, `live_listings`, `price_entries`, `business_settings` | `demand_requests`, `demand_offers`, `masking_events`, `business_settings` (`savings.*`), `audit_entries` |

Notes:
- Module 1 does not write `listings` on suspension. Listings drop out of `live_listings` because the owner is no longer `active` (D1 note).
- The scheduled jobs in §5 belong to the module that owns the table they update (for example, unpaid-order expiry is Module 7, auto-accept is Module 8).
