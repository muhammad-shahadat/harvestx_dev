-- =============================================================================
-- HarvestX PostgreSQL schema: tables (file 1 of 3)
-- -----------------------------------------------------------------------------
--   Run order: schema.sql, then schema_extras.sql, then seed.sql.
--   Source:    SCHEMA_PLAN.md (tables, constraints, invariants).
--   Target:    PostgreSQL 16 or later.
--   Scope:     This file runs in one transaction. Besides types and tables it
--              holds the extensions and the order number sequence, because
--              tables depend on them.
--
-- Conventions (SCHEMA_PLAN §1):
--   * uuid PKs for records exposed in URLs/API, bigint identity for
--     high-volume append-only tables.
--   * timestamptz for instants (stored UTC, shown Asia/Dhaka); date for
--     calendar dates read as Dhaka dates.
--   * Money numeric(14,2) in BDT; quantities numeric(14,3).
--   * Free-text columns from users hold MASKED text only (FR-14d).
--   * *_enc bytea columns hold application-side AES-GCM ciphertext.
-- =============================================================================

-- =============================================================================
-- TABLE OF CONTENTS
-- =============================================================================
-- No.  Table                        Module
--   1  attachments                  12  Cross-Cutting Requirements
--   2  districts                    11  Administration and Operations
--   3  upazilas                     11  Administration and Operations
--   4  markets                      11  Administration and Operations
--   5  crops                        11  Administration and Operations
--   6  crop_aliases                 11  Administration and Operations
--   7  units                        11  Administration and Operations
--   8  users                         1  Authentication and Accounts
--   9  auth_tokens                   1  Authentication and Accounts
--  10  user_sessions                 1  Authentication and Accounts
--  11  staff_permissions             1  Authentication and Accounts
--  12  account_restrictions          1  Authentication and Accounts
--  13  addresses                     1  Authentication and Accounts
--  14  farmer_profiles               1  Authentication and Accounts
--  15  buyer_profiles                1  Authentication and Accounts
--  16  role_applications             1  Authentication and Accounts
--  17  farmer_application_details    1  Authentication and Accounts
--  18  buyer_application_details     1  Authentication and Accounts
--  19  application_documents         1  Authentication and Accounts
--  20  business_settings            11  Administration and Operations
--  21  policy_documents             11  Administration and Operations
--  22  promotions                   11  Administration and Operations
--  23  listings                      3  Crop Listings
--  24  listing_revisions             3  Crop Listings
--  25  revision_packaging            3  Crop Listings
--  26  listing_photos                3  Crop Listings
--  27  revision_photos               3  Crop Listings
--  28  listing_stock_movements       3  Crop Listings
--  29  demand_requests              13  Demand and Savings Insight
--  30  demand_offers                13  Demand and Savings Insight
--  31  conversations                 4  Communication
--  32  messages                      4  Communication
--  33  reports                       4  Communication
--  34  user_blocks                   4  Communication
--  35  masking_events                4  Communication
--  36  aggregation_thresholds        5  Aggregation / Minimum Quantity Engine
--  37  aggregation_pools             5  Aggregation / Minimum Quantity Engine
--  38  orders                        6  Orders
--  39  order_snapshots               6  Orders
--  40  order_change_proposals        6  Orders
--  41  order_status_history          6  Orders
--  42  stock_reservations            6  Orders
--  43  cancellation_requests         6  Orders
--  44  policy_acknowledgements       6  Orders
--  45  payments                      7  Checkout and Payment
--  46  payment_webhook_events        7  Checkout and Payment
--  47  invoices                      7  Checkout and Payment
--  48  refunds                       7  Checkout and Payment
--  49  service_areas                 8  Delivery and Logistics
--  50  delivery_routes               8  Delivery and Logistics
--  51  order_delivery_plans          8  Delivery and Logistics
--  52  pickup_preparations           8  Delivery and Logistics
--  53  delivery_partners             8  Delivery and Logistics
--  54  delivery_runs                 8  Delivery and Logistics
--  55  shipments                     8  Delivery and Logistics
--  56  shipment_events               8  Delivery and Logistics
--  57  delivery_attempts             8  Delivery and Logistics
--  58  pickup_records                8  Delivery and Logistics
--  59  pickup_record_attachments     8  Delivery and Logistics
--  60  receipt_proofs                8  Delivery and Logistics
--  61  complaints                    8  Delivery and Logistics
--  62  complaint_responses           8  Delivery and Logistics
--  63  complaint_attachments         8  Delivery and Logistics
--  64  quantity_adjustments          8  Delivery and Logistics
--  65  payout_methods                9  Farmer Payout
--  66  settlements                   9  Farmer Payout
--  67  payouts                       9  Farmer Payout
--  68  price_entries                10  Retail Price Information
--  69  price_entry_revisions        10  Retail Price Information
--  70  notifications                11  Administration and Operations
--  71  support_requests             11  Administration and Operations
--  72  support_messages             11  Administration and Operations
--  73  support_message_attachments  11  Administration and Operations
--  74  audit_entries                11  Administration and Operations
--  75  reconciliation_items         11  Administration and Operations
-- =============================================================================

BEGIN;

-- =============================================================================
-- STEP 1. Extensions, enum types, attachments
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1.1 Extensions
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid(), hashing
CREATE EXTENSION IF NOT EXISTS citext;     -- case-insensitive email
CREATE EXTENSION IF NOT EXISTS pg_trgm;    -- partial crop-name search (FR-6a)

-- -----------------------------------------------------------------------------
-- 1.2 Enum types (SCHEMA_PLAN §2.3)
-- Native enums are used for fixed lifecycles only. Anything administrators
-- maintain is a lookup table instead.
-- -----------------------------------------------------------------------------
CREATE TYPE user_role AS ENUM
  ('general_user', 'farmer', 'buyer', 'admin', 'logistics_operator');           -- FR-2a

CREATE TYPE account_status AS ENUM
  ('pending_email_verification', 'active', 'suspended', 'banned', 'deactivated'); -- FR-1b, 2e, 36e

CREATE TYPE application_kind AS ENUM ('farmer', 'buyer');                         -- FR-3, FR-4

CREATE TYPE application_status AS ENUM
  ('pending', 'approved', 'rejected', 'correction_requested');                    -- FR-3c

CREATE TYPE staff_permission AS ENUM
  ('approvals', 'listing_moderation', 'reports', 'refunds', 'payouts',
   'price_entries', 'master_data', 'settings', 'reconciliation', 'logistics',
   'user_management', 'audit_view');                                              -- FR-2d, 36f

CREATE TYPE listing_status AS ENUM
  ('draft', 'pending_approval', 'live', 'rejected', 'changes_requested',
   'paused', 'archived', 'removed');                                              -- FR-8, 12, 36d

CREATE TYPE revision_status AS ENUM
  ('draft', 'pending', 'approved', 'rejected', 'changes_requested', 'superseded'); -- FR-12b

CREATE TYPE grade AS ENUM ('A', 'B', 'C');                                        -- FR-9f, 28b

CREATE TYPE ai_check_result AS ENUM
  ('pending', 'match', 'mismatch', 'uncertain', 'failed');                        -- FR-11a

CREATE TYPE order_status AS ENUM
  ('requested', 'changes_proposed', 'awaiting_aggregation', 'awaiting_payment',
   'confirmed', 'completed', 'cancellation_requested', 'cancelled', 'rejected',
   'expired');                                                                    -- FR-17 to 22

CREATE TYPE payment_status AS ENUM
  ('unpaid', 'pending', 'paid', 'partially_refunded', 'refunded');                -- FR-21b (on order)

CREATE TYPE delivery_status AS ENUM
  ('not_scheduled', 'scheduled', 'ready_for_pickup', 'picked_up', 'in_transit',
   'delivery_attempted', 'delivered', 'delivery_exception');                      -- FR-27e, 29a (on order)

CREATE TYPE acceptance_status AS ENUM
  ('not_applicable', 'pending', 'accepted', 'auto_accepted', 'complained');       -- FR-30

CREATE TYPE payment_txn_status AS ENUM
  ('initiated', 'pending', 'succeeded', 'failed', 'cancelled');                   -- FR-24

CREATE TYPE refund_status AS ENUM ('requested', 'approved', 'processed', 'failed'); -- FR-25d

CREATE TYPE shipment_status AS ENUM
  ('scheduled', 'picked_up', 'in_transit', 'delivery_attempted', 'delivered',
   'delivery_exception');                                                         -- FR-29a

CREATE TYPE payout_status AS ENUM
  ('pending', 'processing', 'paid', 'failed', 'reversed');                        -- FR-32b

CREATE TYPE complaint_type AS ENUM
  ('missing_quantity', 'wrong_crop', 'damage', 'spoilage', 'spec_mismatch');      -- FR-30c

CREATE TYPE complaint_resolution AS ENUM
  ('rejected', 'adjustment', 'partial_refund', 'full_refund');                    -- FR-30f

CREATE TYPE price_type AS ENUM ('retail', 'farm_gate');                           -- FR-34a

CREATE TYPE demand_status AS ENUM ('open', 'expired', 'closed', 'removed');       -- FR-41g, 41i

CREATE TYPE offer_status AS ENUM ('active', 'locked', 'withdrawn', 'removed');    -- FR-41c

-- Report and support values are proposals (SCHEMA_PLAN §9.4).
CREATE TYPE report_status AS ENUM ('open', 'under_review', 'action_taken', 'dismissed');           -- FR-15b
CREATE TYPE support_status AS ENUM ('open', 'in_progress', 'waiting_on_user', 'resolved', 'closed'); -- FR-37d

CREATE TYPE actor_type AS ENUM ('user', 'system', 'gateway');                     -- FR-21c

-- Target kinds for polymorphic references (§2.1): notifications, audit.
CREATE TYPE entity_type AS ENUM
  ('user', 'role_application', 'listing', 'listing_revision', 'listing_photo',
   'conversation', 'message', 'report', 'aggregation_threshold',
   'aggregation_pool', 'order', 'order_change_proposal', 'cancellation_request',
   'payment', 'invoice', 'refund', 'shipment', 'delivery_run', 'complaint',
   'payout_method', 'settlement', 'payout', 'price_entry', 'demand_request',
   'demand_offer', 'support_request', 'business_setting', 'policy_document',
   'promotion', 'reconciliation_item', 'district', 'upazila', 'market', 'crop',
   'unit', 'service_area', 'delivery_route', 'delivery_partner');

-- -----------------------------------------------------------------------------
-- 1.4 attachments (§2.2)
-- Every uploaded file except listing photos: verification documents, pickup
-- evidence, proof of receipt, complaint evidence, support attachments.
-- Only the storage location is kept. Private-bucket files are served only
-- through signed URLs (FR-40d). FK to users is added after users exists.
-- -----------------------------------------------------------------------------
-- TABLE 1 | Module 12 | attachments
CREATE TABLE attachments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket       text NOT NULL CHECK (bucket IN ('public', 'private')),
  storage_key  text NOT NULL UNIQUE,
  mime_type    text NOT NULL,
  byte_size    bigint NOT NULL CHECK (byte_size > 0),
  uploaded_by  uuid,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- STEP 2. D3 Crop & location master data (FR-36g)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- districts: all 64 districts of Bangladesh (seeded in seed.sql).
-- -----------------------------------------------------------------------------
-- TABLE 2 | Module 11 | districts
CREATE TABLE districts (
  id                smallint PRIMARY KEY,
  name_bn           text NOT NULL,
  name_en           text NOT NULL UNIQUE,
  division_name_en  text NOT NULL
);

-- -----------------------------------------------------------------------------
-- upazilas: sub-districts. Loaded by a separate seed file (see the note
-- in seed.sql).
-- -----------------------------------------------------------------------------
-- TABLE 3 | Module 11 | upazilas
CREATE TABLE upazilas (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  district_id  smallint NOT NULL REFERENCES districts (id),
  name_bn      text NOT NULL,
  name_en      text NOT NULL,
  UNIQUE (district_id, name_en),
  UNIQUE (id, district_id)     -- target for composite FKs that pin an upazila to its district
);

-- -----------------------------------------------------------------------------
-- markets: price observation points. is_dhaka_reference marks the Dhaka
-- retail reference markets used by FR-33b.
-- -----------------------------------------------------------------------------
-- TABLE 4 | Module 11 | markets
CREATE TABLE markets (
  id                  integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name_bn             text NOT NULL,
  name_en             text NOT NULL,
  district_id         smallint NOT NULL REFERENCES districts (id),
  upazila_id          integer,
  is_dhaka_reference  boolean NOT NULL DEFAULT false,
  is_active           boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (district_id, name_en),
  FOREIGN KEY (upazila_id, district_id) REFERENCES upazilas (id, district_id)
);

-- -----------------------------------------------------------------------------
-- crops and crop_aliases: names in Bengali and English, plus aliases for
-- partial-match search (FR-6a).
-- -----------------------------------------------------------------------------
-- TABLE 5 | Module 11 | crops
CREATE TABLE crops (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name_bn     text NOT NULL,
  name_en     text NOT NULL UNIQUE,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- TABLE 6 | Module 11 | crop_aliases
CREATE TABLE crop_aliases (
  id       integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  crop_id  integer NOT NULL REFERENCES crops (id) ON DELETE CASCADE,
  alias    text NOT NULL,
  lang     text NOT NULL CHECK (lang IN ('bn', 'en')),
  UNIQUE (crop_id, alias)
);

CREATE INDEX crops_name_bn_trgm      ON crops        USING gin (name_bn gin_trgm_ops);
CREATE INDEX crops_name_en_trgm      ON crops        USING gin (name_en gin_trgm_ops);
CREATE INDEX crop_aliases_alias_trgm ON crop_aliases USING gin (alias   gin_trgm_ops);

-- -----------------------------------------------------------------------------
-- units: selling units and their kg factor. Orders copy the factor into
-- their snapshot, so changing a unit never rewrites old orders (§1).
-- -----------------------------------------------------------------------------
-- TABLE 7 | Module 11 | units
CREATE TABLE units (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code           text NOT NULL UNIQUE,
  name_bn        text NOT NULL,
  name_en        text NOT NULL,
  kg_equivalent  numeric(12,4) NOT NULL CHECK (kg_equivalent > 0),
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- STEP 3. D1 Users & accounts, D2 Verification records
-- =============================================================================

-- -----------------------------------------------------------------------------
-- users (FR-1, FR-2)
-- One email maps to one account (FR-1g). Google sign-in with an existing
-- email attaches google_sub to the same row. mobile_number has no OTP
-- (FR-1e) and is shown only to admin and logistics staff (FR-1f).
-- Buyer- and farmer-facing reads use the user_public_profiles view (schema_extras.sql).
-- -----------------------------------------------------------------------------
-- TABLE 8 | Module 1 | users
CREATE TABLE users (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email               citext NOT NULL UNIQUE,
  password_hash       text,
  google_sub          text UNIQUE,
  email_verified_at   timestamptz,
  role                user_role NOT NULL DEFAULT 'general_user',
  account_status      account_status NOT NULL DEFAULT 'pending_email_verification',
  full_name           text NOT NULL,
  mobile_number       text,
  preferred_language  text NOT NULL DEFAULT 'bn' CHECK (preferred_language IN ('bn', 'en')),
  last_login_at       timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_has_credential CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL)
);

ALTER TABLE attachments
  ADD CONSTRAINT attachments_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES users (id);
CREATE INDEX attachments_uploaded_by_idx ON attachments (uploaded_by);

-- -----------------------------------------------------------------------------
-- auth_tokens: email verification and password reset. Only the hash is
-- stored. Expired rows are purged by a scheduled job (§5).
-- -----------------------------------------------------------------------------
-- TABLE 9 | Module 1 | auth_tokens
CREATE TABLE auth_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  purpose     text NOT NULL CHECK (purpose IN ('email_verify', 'password_reset')),
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_tokens_user_idx    ON auth_tokens (user_id);
CREATE INDEX auth_tokens_expires_idx ON auth_tokens (expires_at);

-- -----------------------------------------------------------------------------
-- user_sessions: refresh tokens. Used for logout (FR-1c) and to revoke
-- all sessions on a ban.
-- -----------------------------------------------------------------------------
-- TABLE 10 | Module 1 | user_sessions
CREATE TABLE user_sessions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  refresh_token_hash  text NOT NULL UNIQUE,
  user_agent          text,
  ip                  inet,
  created_at          timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL,
  revoked_at          timestamptz
);
CREATE INDEX user_sessions_active_idx ON user_sessions (user_id) WHERE revoked_at IS NULL;

-- -----------------------------------------------------------------------------
-- staff_permissions: fine-grained permissions for admin and logistics
-- staff (FR-2d). The API grants these only to staff roles.
-- -----------------------------------------------------------------------------
-- TABLE 11 | Module 1 | staff_permissions
CREATE TABLE staff_permissions (
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  permission  staff_permission NOT NULL,
  granted_by  uuid REFERENCES users (id),
  granted_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission)
);
CREATE INDEX staff_permissions_permission_idx ON staff_permissions (permission);

-- -----------------------------------------------------------------------------
-- account_restrictions: append-only history of suspensions, bans and
-- reinstatements. users.account_status holds the current state.
-- -----------------------------------------------------------------------------
-- TABLE 12 | Module 1 | account_restrictions
CREATE TABLE account_restrictions (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users (id),
  action      text NOT NULL CHECK (action IN ('suspend', 'ban', 'reinstate')),
  reason      text NOT NULL,
  actor_id    uuid REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_restrictions_user_idx ON account_restrictions (user_id, created_at);

-- -----------------------------------------------------------------------------
-- addresses: pickup and delivery addresses. Orders copy the address into
-- their snapshot, so archiving one never breaks history.
-- -----------------------------------------------------------------------------
-- TABLE 13 | Module 1 | addresses
CREATE TABLE addresses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users (id),
  label         text,
  district_id   smallint NOT NULL REFERENCES districts (id),
  upazila_id    integer NOT NULL,
  address_line  text NOT NULL,
  landmark      text,
  purpose       text NOT NULL DEFAULT 'both' CHECK (purpose IN ('pickup', 'delivery', 'both')),
  is_default    boolean NOT NULL DEFAULT false,
  archived_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (upazila_id, district_id) REFERENCES upazilas (id, district_id)
);
CREATE INDEX addresses_user_idx ON addresses (user_id) WHERE archived_at IS NULL;

CREATE UNIQUE INDEX addresses_one_default ON addresses (user_id)
  WHERE is_default AND archived_at IS NULL;

-- -----------------------------------------------------------------------------
-- farmer_profiles: exists only once the farmer is approved. "Verified"
-- means users.role = 'farmer' and this row exists (FR-7d).
-- application_id FK is added after role_applications.
-- -----------------------------------------------------------------------------
-- TABLE 14 | Module 1 | farmer_profiles
CREATE TABLE farmer_profiles (
  user_id         uuid PRIMARY KEY REFERENCES users (id),
  district_id     smallint NOT NULL REFERENCES districts (id),
  upazila_id      integer NOT NULL,
  verified_at     timestamptz NOT NULL DEFAULT now(),
  application_id  uuid NOT NULL UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (upazila_id, district_id) REFERENCES upazilas (id, district_id)
);

-- -----------------------------------------------------------------------------
-- buyer_profiles: approved business buyers (FR-4).
-- -----------------------------------------------------------------------------
-- TABLE 15 | Module 1 | buyer_profiles
CREATE TABLE buyer_profiles (
  user_id          uuid PRIMARY KEY REFERENCES users (id),
  business_name    text NOT NULL,
  business_type    text NOT NULL CHECK (business_type IN ('wholesaler', 'retailer', 'restaurant', 'hotel', 'other')),
  contact_person   text NOT NULL,
  business_mobile  text NOT NULL,
  address_id       uuid NOT NULL REFERENCES addresses (id),
  approved_at      timestamptz NOT NULL DEFAULT now(),
  application_id   uuid NOT NULL UNIQUE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- role_applications (D2): farmer and buyer applications. Each resubmission
-- is a new row linked by supersedes_id, so history is kept (FR-3d, FR-4c).
-- On approval, one transaction updates users.role, inserts the profile,
-- writes an audit entry and creates a notification.
-- -----------------------------------------------------------------------------
-- TABLE 16 | Module 1 | role_applications
CREATE TABLE role_applications (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users (id),
  kind             application_kind NOT NULL,
  status           application_status NOT NULL DEFAULT 'pending',
  submitted_at     timestamptz NOT NULL DEFAULT now(),
  decided_by       uuid REFERENCES users (id),
  decided_at       timestamptz,
  decision_reason  text,
  supersedes_id    uuid UNIQUE REFERENCES role_applications (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT role_applications_decision_ck CHECK (
    status = 'pending' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CONSTRAINT role_applications_reason_ck CHECK (
    status NOT IN ('rejected', 'correction_requested') OR decision_reason IS NOT NULL)
);
CREATE UNIQUE INDEX role_applications_one_pending ON role_applications (user_id) WHERE status = 'pending';
CREATE INDEX role_applications_queue_idx ON role_applications (status, submitted_at);

ALTER TABLE farmer_profiles
  ADD CONSTRAINT farmer_profiles_application_fkey FOREIGN KEY (application_id) REFERENCES role_applications (id);

ALTER TABLE buyer_profiles
  ADD CONSTRAINT buyer_profiles_application_fkey FOREIGN KEY (application_id) REFERENCES role_applications (id);

-- -----------------------------------------------------------------------------
-- farmer_application_details: farmer card number is encrypted in the
-- application (FR-40a); only the last 4 digits are kept in clear.
-- -----------------------------------------------------------------------------
-- TABLE 17 | Module 1 | farmer_application_details
CREATE TABLE farmer_application_details (
  application_id          uuid PRIMARY KEY REFERENCES role_applications (id) ON DELETE CASCADE,
  full_name               text NOT NULL,
  district_id             smallint NOT NULL REFERENCES districts (id),
  upazila_id              integer NOT NULL,
  farm_address            text NOT NULL,
  farmer_card_number_enc  bytea NOT NULL,
  farmer_card_last4       char(4) NOT NULL CHECK (farmer_card_last4 ~ '^[0-9]{4}$'),
  FOREIGN KEY (upazila_id, district_id) REFERENCES upazilas (id, district_id)
);

-- -----------------------------------------------------------------------------
-- buyer_application_details (FR-4a).
-- -----------------------------------------------------------------------------
-- TABLE 18 | Module 1 | buyer_application_details
CREATE TABLE buyer_application_details (
  application_id  uuid PRIMARY KEY REFERENCES role_applications (id) ON DELETE CASCADE,
  business_name   text NOT NULL,
  business_type   text NOT NULL CHECK (business_type IN ('wholesaler', 'retailer', 'restaurant', 'hotel', 'other')),
  contact_person  text NOT NULL,
  mobile          text NOT NULL,
  address_line    text NOT NULL,
  district_id     smallint NOT NULL REFERENCES districts (id),
  upazila_id      integer NOT NULL,
  FOREIGN KEY (upazila_id, district_id) REFERENCES upazilas (id, district_id)
);

-- -----------------------------------------------------------------------------
-- application_documents: links applications to files in the PRIVATE
-- bucket. Only staff with the `approvals` permission can open them
-- (FR-3e, FR-4e).
-- -----------------------------------------------------------------------------
-- TABLE 19 | Module 1 | application_documents
CREATE TABLE application_documents (
  application_id  uuid NOT NULL REFERENCES role_applications (id) ON DELETE CASCADE,
  attachment_id   uuid NOT NULL REFERENCES attachments (id),
  doc_type        text NOT NULL CHECK (doc_type IN ('farmer_card_front', 'farmer_card_back', 'trade_license', 'other')),
  PRIMARY KEY (application_id, attachment_id)
);
CREATE INDEX application_documents_attachment_idx ON application_documents (attachment_id);

-- =============================================================================
-- STEP 4. D18 Business settings, policies, promotions
-- =============================================================================

-- -----------------------------------------------------------------------------
-- business_settings: versioned key/value. The current value of a key is
-- its highest version (current_business_settings view, schema_extras.sql).
-- Changes apply to new orders only, through the order snapshot (FR-38b).
-- -----------------------------------------------------------------------------
-- TABLE 20 | Module 11 | business_settings
CREATE TABLE business_settings (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key             text NOT NULL,
  value           jsonb NOT NULL,
  version         integer NOT NULL CHECK (version >= 1),
  effective_from  timestamptz NOT NULL DEFAULT now(),
  set_by          uuid REFERENCES users (id),
  reason          text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (key, version)
);

-- -----------------------------------------------------------------------------
-- policy_documents: versioned cancellation, adjustment and settlement
-- policies. Orders and acknowledgements reference (kind, version).
-- -----------------------------------------------------------------------------
-- TABLE 21 | Module 11 | policy_documents
CREATE TABLE policy_documents (
  id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind            text NOT NULL CHECK (kind IN ('cancellation', 'adjustment', 'settlement')),
  version         integer NOT NULL CHECK (version >= 1),
  body_bn         text NOT NULL,
  body_en         text NOT NULL,
  effective_from  timestamptz NOT NULL DEFAULT now(),
  created_by      uuid REFERENCES users (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, version)
);

-- -----------------------------------------------------------------------------
-- promotions: discounts applied at checkout (FR-23c). Optionally scoped to
-- a district and/or crop.
-- -----------------------------------------------------------------------------
-- TABLE 22 | Module 11 | promotions
CREATE TABLE promotions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('percent', 'fixed')),
  value         numeric(14,2) NOT NULL CHECK (value > 0),
  starts_at     timestamptz NOT NULL,
  ends_at       timestamptz NOT NULL,
  district_id   smallint REFERENCES districts (id),
  crop_id       integer REFERENCES crops (id),
  min_subtotal  numeric(14,2) CHECK (min_subtotal >= 0),
  is_active     boolean NOT NULL DEFAULT true,
  created_by    uuid NOT NULL REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (kind <> 'percent' OR value <= 100)
);
CREATE INDEX promotions_active_idx ON promotions (starts_at, ends_at) WHERE is_active;



-- =============================================================================
-- STEP 5. D4/D5 Listings, revisions, photos, stock movements
-- =============================================================================
-- FR-12b: the approved version stays live while an edit waits for review.
--   * Operational fields (quantity, price, dates, status) live on `listings`
--     and apply immediately.
--   * Reviewed content (crop, variety, description, photos, location,
--     packaging) lives on `listing_revisions` and needs approval.

-- -----------------------------------------------------------------------------
-- listings
-- asking_price NULL = "Price negotiable" (FR-7b, FR-9g).
-- Out of Stock is derived from available_quantity = 0, not stored (FR-9i).
-- crop_id / district_id / upazila_id are copied from the live revision on
-- approval, so search and aggregation filter without a join.
-- -----------------------------------------------------------------------------
-- TABLE 23 | Module 3 | listings
CREATE TABLE listings (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farmer_id              uuid NOT NULL REFERENCES farmer_profiles (user_id),
  status                 listing_status NOT NULL DEFAULT 'draft',
  live_revision_id       uuid,
  pending_revision_id    uuid,
  crop_id                integer REFERENCES crops (id),
  district_id            smallint REFERENCES districts (id),
  upazila_id             integer,
  unit_id                integer NOT NULL REFERENCES units (id),
  available_quantity     numeric(14,3) NOT NULL DEFAULT 0 CHECK (available_quantity >= 0),
  min_purchase_quantity  numeric(14,3) NOT NULL CHECK (min_purchase_quantity > 0),
  availability_date      date NOT NULL,
  asking_price           numeric(14,2) CHECK (asking_price > 0),
  farmer_grade           grade,
  admin_note             text,
  published_at           timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (upazila_id, district_id) REFERENCES upazilas (id, district_id),
  CONSTRAINT listings_live_has_revision CHECK (status <> 'live' OR live_revision_id IS NOT NULL)
);
CREATE INDEX listings_farmer_idx            ON listings (farmer_id, status);
CREATE INDEX listings_live_upazila_idx      ON listings (upazila_id)            WHERE status = 'live';
CREATE INDEX listings_live_crop_district_idx ON listings (crop_id, district_id) WHERE status = 'live';

CREATE INDEX listings_moderation_idx        ON listings (status, updated_at)
  WHERE status IN ('pending_approval', 'changes_requested');

-- -----------------------------------------------------------------------------
-- listing_revisions: versions of reviewed content. description is MASKED.
-- -----------------------------------------------------------------------------
-- TABLE 24 | Module 3 | listing_revisions
CREATE TABLE listing_revisions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id        uuid NOT NULL REFERENCES listings (id),
  revision_no       integer NOT NULL CHECK (revision_no >= 1),
  status            revision_status NOT NULL DEFAULT 'draft',
  crop_id           integer NOT NULL REFERENCES crops (id),
  variety           text,
  description       text,
  district_id       smallint NOT NULL REFERENCES districts (id),
  upazila_id        integer NOT NULL,
  pickup_area       text,
  submitted_at      timestamptz,
  reviewed_by       uuid REFERENCES users (id),
  reviewed_at       timestamptz,
  review_reason     text,
  ai_check_summary  text CHECK (ai_check_summary IN ('ok', 'flagged', 'check_failed')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (listing_id, revision_no),
  UNIQUE (id, listing_id),
  FOREIGN KEY (upazila_id, district_id) REFERENCES upazilas (id, district_id),
  CONSTRAINT listing_revisions_reason_ck CHECK (
    status NOT IN ('rejected', 'changes_requested') OR review_reason IS NOT NULL)
);
CREATE INDEX listing_revisions_queue_idx ON listing_revisions (status, submitted_at) WHERE status = 'pending';

-- The live and pending revisions must belong to this listing.
ALTER TABLE listings
  ADD CONSTRAINT listings_live_revision_fkey
    FOREIGN KEY (live_revision_id, id) REFERENCES listing_revisions (id, listing_id),
  ADD CONSTRAINT listings_pending_revision_fkey
    FOREIGN KEY (pending_revision_id, id) REFERENCES listing_revisions (id, listing_id);

-- -----------------------------------------------------------------------------
-- revision_packaging: packaging per revision (FR-9h).
-- -----------------------------------------------------------------------------
-- TABLE 25 | Module 3 | revision_packaging
CREATE TABLE revision_packaging (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  revision_id     uuid NOT NULL REFERENCES listing_revisions (id) ON DELETE CASCADE,
  packaging_type  text NOT NULL CHECK (packaging_type IN ('sack', 'crate', 'bag', 'carton', 'bundle', 'loose', 'other')),
  weight_kg       numeric(14,3) NOT NULL CHECK (weight_kg > 0)
);
CREATE INDEX revision_packaging_revision_idx ON revision_packaging (revision_id);

-- -----------------------------------------------------------------------------
-- listing_photos (D5). Missing GPS is visible to admins as gps_lat IS NULL
-- (FR-10g). A failed AI check does not block submission (FR-11f).
-- -----------------------------------------------------------------------------
-- TABLE 26 | Module 3 | listing_photos
CREATE TABLE listing_photos (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id             uuid NOT NULL REFERENCES listings (id),
  storage_key            text NOT NULL UNIQUE,
  width                  integer CHECK (width > 0),
  height                 integer CHECK (height > 0),
  byte_size              bigint NOT NULL CHECK (byte_size > 0),
  capture_source         text NOT NULL CHECK (capture_source IN ('camera', 'gallery')),
  captured_at            timestamptz,
  gps_lat                numeric(9,6) CHECK (gps_lat BETWEEN -90 AND 90),
  gps_lng                numeric(9,6) CHECK (gps_lng BETWEEN -180 AND 180),
  ai_result              ai_check_result NOT NULL DEFAULT 'pending',
  ai_checked_at          timestamptz,
  ai_crop_name_checked   text,
  ai_raw                 jsonb,
  farmer_sent_to_review  boolean NOT NULL DEFAULT false,
  admin_image_decision   text CHECK (admin_image_decision IN ('approved', 'replacement_required', 'rejected')),
  uploaded_at            timestamptz NOT NULL DEFAULT now(),
  CHECK ((gps_lat IS NULL) = (gps_lng IS NULL))
);
CREATE INDEX listing_photos_listing_idx ON listing_photos (listing_id);

-- -----------------------------------------------------------------------------
-- revision_photos: which photos a revision shows, in order. Unchanged
-- photos are reused across revisions. The API enforces min 1 / max
-- image_max_count (FR-10f). Draft revisions exist before any upload, so a
-- failed upload never touches the draft (FR-10e).
-- -----------------------------------------------------------------------------
-- TABLE 27 | Module 3 | revision_photos
CREATE TABLE revision_photos (
  revision_id  uuid NOT NULL REFERENCES listing_revisions (id) ON DELETE CASCADE,
  photo_id     uuid NOT NULL REFERENCES listing_photos (id),
  position     smallint NOT NULL CHECK (position >= 1),
  PRIMARY KEY (revision_id, photo_id),
  UNIQUE (revision_id, position)
);
CREATE INDEX revision_photos_photo_idx ON revision_photos (photo_id);

-- -----------------------------------------------------------------------------
-- listing_stock_movements: append-only stock ledger. order_id FK is added
-- once orders exists (step 7).
-- -----------------------------------------------------------------------------
-- TABLE 28 | Module 3 | listing_stock_movements
CREATE TABLE listing_stock_movements (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id  uuid NOT NULL REFERENCES listings (id),
  delta       numeric(14,3) NOT NULL CHECK (delta <> 0),
  reason      text NOT NULL CHECK (reason IN ('manual', 'reserve', 'release', 'pickup_adjustment')),
  order_id    uuid,
  actor_id    uuid REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (reason = 'manual' OR order_id IS NOT NULL)
);
CREATE INDEX listing_stock_movements_listing_idx ON listing_stock_movements (listing_id, id);
CREATE INDEX listing_stock_movements_order_idx   ON listing_stock_movements (order_id) WHERE order_id IS NOT NULL;

-- =============================================================================
-- STEP 6. D16 Demand & offers, D6 Conversations & messages, D7 Reports,
--         blocks, masking
-- =============================================================================

-- -----------------------------------------------------------------------------
-- demand_requests (FR-41): buyers post what they need. notes is MASKED.
-- Only approved buyers can post (FK to buyer_profiles, FR-4d).
-- -----------------------------------------------------------------------------
-- TABLE 29 | Module 13 | demand_requests
CREATE TABLE demand_requests (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id            uuid NOT NULL REFERENCES buyer_profiles (user_id),
  crop_id             integer NOT NULL REFERENCES crops (id),
  quantity            numeric(14,3) NOT NULL CHECK (quantity > 0),
  unit_id             integer NOT NULL REFERENCES units (id),
  district_id         smallint NOT NULL REFERENCES districts (id),
  upazila_id          integer,
  required_by         date NOT NULL,
  max_price_per_unit  numeric(14,2) CHECK (max_price_per_unit > 0),
  notes               text,
  status              demand_status NOT NULL DEFAULT 'open',
  closed_at           timestamptz,
  removed_by          uuid REFERENCES users (id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (upazila_id, district_id) REFERENCES upazilas (id, district_id)
);
CREATE INDEX demand_requests_filter_idx  ON demand_requests (status, district_id, crop_id);
CREATE INDEX demand_requests_buyer_idx   ON demand_requests (buyer_id, created_at DESC);
CREATE INDEX demand_requests_expiry_idx  ON demand_requests (required_by) WHERE status = 'open';

-- -----------------------------------------------------------------------------
-- demand_offers: a farmer's response to a request. One live (active or
-- locked) offer per farmer per request (FR-41c). Becomes `locked` when the
-- buyer starts a chat or order from it. The API checks that listing_id
-- belongs to the farmer and is approved. note is MASKED.
-- -----------------------------------------------------------------------------
-- TABLE 30 | Module 13 | demand_offers
CREATE TABLE demand_offers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demand_id       uuid NOT NULL REFERENCES demand_requests (id),
  farmer_id       uuid NOT NULL REFERENCES farmer_profiles (user_id),
  quantity        numeric(14,3) NOT NULL CHECK (quantity > 0),
  unit_id         integer NOT NULL REFERENCES units (id),
  price_per_unit  numeric(14,2) NOT NULL CHECK (price_per_unit > 0),
  available_on    date NOT NULL,
  listing_id      uuid REFERENCES listings (id),
  note            text,
  status          offer_status NOT NULL DEFAULT 'active',
  locked_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'locked' OR locked_at IS NOT NULL)
);

CREATE UNIQUE INDEX demand_offers_one_live ON demand_offers (demand_id, farmer_id)
  WHERE status IN ('active', 'locked');
CREATE INDEX demand_offers_farmer_idx  ON demand_offers (farmer_id, created_at DESC);
CREATE INDEX demand_offers_listing_idx ON demand_offers (listing_id) WHERE listing_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- conversations (D6, FR-13). A conversation starts from exactly one
-- listing or one offer (FR-13a). Only buyers create them (FR-13b); the API
-- checks that buyer_id is the creator. One thread per buyer per listing or
-- offer.
-- -----------------------------------------------------------------------------
-- TABLE 31 | Module 4 | conversations
CREATE TABLE conversations (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id             uuid NOT NULL REFERENCES buyer_profiles (user_id),
  farmer_id            uuid NOT NULL REFERENCES farmer_profiles (user_id),
  listing_id           uuid REFERENCES listings (id),
  offer_id             uuid REFERENCES demand_offers (id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  last_message_at      timestamptz,
  buyer_last_read_at   timestamptz,
  farmer_last_read_at  timestamptz,
  CHECK (num_nonnulls(listing_id, offer_id) = 1),
  CHECK (buyer_id <> farmer_id),
  UNIQUE (buyer_id, listing_id),
  UNIQUE (buyer_id, offer_id)
);
CREATE INDEX conversations_buyer_idx  ON conversations (buyer_id,  last_message_at DESC);
CREATE INDEX conversations_farmer_idx ON conversations (farmer_id, last_message_at DESC);
CREATE INDEX conversations_listing_idx ON conversations (listing_id) WHERE listing_id IS NOT NULL;
CREATE INDEX conversations_offer_idx   ON conversations (offer_id)   WHERE offer_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- messages: body is MASKED (FR-14d). Admin reads are allowed only through a
-- linked report, complaint or support case, and each read writes an
-- audit_entries row with action 'chat.read' (FR-13f).
-- -----------------------------------------------------------------------------
-- TABLE 32 | Module 4 | messages
CREATE TABLE messages (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id  uuid NOT NULL REFERENCES conversations (id),
  sender_id        uuid NOT NULL REFERENCES users (id),
  body             text NOT NULL,
  was_masked       boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_conversation_idx ON messages (conversation_id, id);

-- -----------------------------------------------------------------------------
-- reports (D7, FR-15). Explicit nullable FKs with exactly one target, so
-- reports keep referential integrity (§2.1).
-- -----------------------------------------------------------------------------
-- TABLE 33 | Module 4 | reports
CREATE TABLE reports (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id        uuid NOT NULL REFERENCES users (id),
  target_listing_id  uuid   REFERENCES listings (id),
  target_message_id  bigint REFERENCES messages (id),
  target_user_id     uuid   REFERENCES users (id),
  target_demand_id   uuid   REFERENCES demand_requests (id),
  target_offer_id    uuid   REFERENCES demand_offers (id),
  reason             text NOT NULL CHECK (reason IN ('misleading', 'abusive', 'suspicious', 'spam', 'other')),
  note               text,
  status             report_status NOT NULL DEFAULT 'open',
  outcome            text,
  handled_by         uuid REFERENCES users (id),
  handled_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(target_listing_id, target_message_id, target_user_id,
                      target_demand_id, target_offer_id) = 1)
);
CREATE INDEX reports_queue_idx    ON reports (status, created_at) WHERE status IN ('open', 'under_review');
CREATE INDEX reports_reporter_idx ON reports (reporter_id);
CREATE INDEX reports_listing_idx  ON reports (target_listing_id) WHERE target_listing_id IS NOT NULL;
CREATE INDEX reports_message_idx  ON reports (target_message_id) WHERE target_message_id IS NOT NULL;
CREATE INDEX reports_user_idx     ON reports (target_user_id)    WHERE target_user_id IS NOT NULL;
CREATE INDEX reports_demand_idx   ON reports (target_demand_id)  WHERE target_demand_id IS NOT NULL;
CREATE INDEX reports_offer_idx    ON reports (target_offer_id)   WHERE target_offer_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- user_blocks: blocks affect chat only (FR-15d). Unblocking deletes the row.
-- -----------------------------------------------------------------------------
-- TABLE 34 | Module 4 | user_blocks
CREATE TABLE user_blocks (
  blocker_id  uuid NOT NULL REFERENCES users (id),
  blocked_id  uuid NOT NULL REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX user_blocks_blocked_idx ON user_blocks (blocked_id);

-- -----------------------------------------------------------------------------
-- masking_events: one row per masked submission, so repeat offenders can
-- be counted (FR-14e). source_id is text because sources mix uuid and
-- bigint keys.
-- -----------------------------------------------------------------------------
-- TABLE 35 | Module 4 | masking_events
CREATE TABLE masking_events (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES users (id),
  context        text NOT NULL CHECK (context IN ('message', 'listing_description', 'demand', 'offer', 'order_note')),
  source_id      text NOT NULL,
  matched_kinds  text[] NOT NULL CHECK (cardinality(matched_kinds) > 0
                                        AND matched_kinds <@ ARRAY['phone', 'url', 'email']),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX masking_events_user_idx ON masking_events (user_id, created_at);

-- =============================================================================
-- STEP 7. D8 Thresholds & aggregation, D9 Orders & reservations
-- =============================================================================

-- -----------------------------------------------------------------------------
-- aggregation_thresholds (FR-16). A change deactivates the old row and
-- inserts a new one, so history is kept and audited (FR-16c). With no
-- active threshold for a district/crop, orders skip pooling (FR-16d).
-- -----------------------------------------------------------------------------
-- TABLE 36 | Module 5 | aggregation_thresholds
CREATE TABLE aggregation_thresholds (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  district_id     smallint NOT NULL REFERENCES districts (id),
  crop_id         integer NOT NULL REFERENCES crops (id),
  min_kg          numeric(14,3) NOT NULL CHECK (min_kg > 0),
  is_active       boolean NOT NULL DEFAULT true,
  set_by          uuid NOT NULL REFERENCES users (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  deactivated_at  timestamptz,
  CHECK (is_active = (deactivated_at IS NULL))
);

CREATE UNIQUE INDEX aggregation_thresholds_one_active ON aggregation_thresholds (district_id, crop_id)
  WHERE is_active;
CREATE INDEX aggregation_thresholds_crop_idx ON aggregation_thresholds (crop_id);

-- -----------------------------------------------------------------------------
-- aggregation_pools (FR-17, FR-18). Each pool reads the CURRENT active
-- threshold. Confirmation is atomic (FR-17d): lock the pool row FOR UPDATE,
-- add the order's kg, and if the threshold is met move every counted
-- awaiting_aggregation order to awaiting_payment. An order accepted while
-- the pool is `reached` is confirmed at once (FR-17e).
-- -----------------------------------------------------------------------------
-- TABLE 37 | Module 5 | aggregation_pools
CREATE TABLE aggregation_pools (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  district_id  smallint NOT NULL REFERENCES districts (id),
  crop_id      integer NOT NULL REFERENCES crops (id),
  status       text NOT NULL DEFAULT 'collecting' CHECK (status IN ('collecting', 'reached', 'closed')),
  total_kg     numeric(14,3) NOT NULL DEFAULT 0 CHECK (total_kg >= 0),
  opened_at    timestamptz NOT NULL DEFAULT now(),
  deadline_at  timestamptz NOT NULL,
  reached_at   timestamptz,
  closed_at    timestamptz,
  closed_by    uuid REFERENCES users (id),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'reached' OR reached_at IS NOT NULL),
  CHECK (status <> 'closed'  OR closed_at  IS NOT NULL)
);

CREATE UNIQUE INDEX aggregation_pools_one_open ON aggregation_pools (district_id, crop_id)
  WHERE status IN ('collecting', 'reached');
CREATE INDEX aggregation_pools_crop_idx ON aggregation_pools (crop_id);

-- -----------------------------------------------------------------------------
-- orders (D9). Four lifecycles are tracked separately (FR-21b). Refund and
-- payout state are owned by D11/D14 and only mirrored here for dashboards.
-- buyer_note is MASKED. listing_id may be null only for an order built
-- from an offer that has no linked listing.
-- order_number defaults to HX-<Dhaka year>-<6-digit sequence>.
-- -----------------------------------------------------------------------------
CREATE SEQUENCE order_number_seq;

-- TABLE 38 | Module 6 | orders
CREATE TABLE orders (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number                text NOT NULL UNIQUE DEFAULT (
                                'HX-' || to_char(now() AT TIME ZONE 'Asia/Dhaka', 'YYYY') || '-' ||
                                lpad(nextval('order_number_seq')::text, 6, '0')),
  buyer_id                    uuid NOT NULL REFERENCES buyer_profiles (user_id),
  farmer_id                   uuid NOT NULL REFERENCES farmer_profiles (user_id),
  listing_id                  uuid REFERENCES listings (id),
  source                      text NOT NULL CHECK (source IN ('listing', 'chat', 'offer')),
  conversation_id             uuid REFERENCES conversations (id),
  offer_id                    uuid REFERENCES demand_offers (id),
  current_snapshot_id         uuid,
  buyer_note                  text,

  -- Separate lifecycles (FR-21b)
  order_status                order_status      NOT NULL DEFAULT 'requested',
  payment_status              payment_status    NOT NULL DEFAULT 'unpaid',
  delivery_status             delivery_status   NOT NULL DEFAULT 'not_scheduled',
  acceptance_status           acceptance_status NOT NULL DEFAULT 'not_applicable',
  refund_total                numeric(14,2)     NOT NULL DEFAULT 0 CHECK (refund_total >= 0),
  payout_state                payout_status,

  -- Aggregation (D8)
  aggregation_pool_id         uuid REFERENCES aggregation_pools (id),
  counted_kg                  numeric(14,3) CHECK (counted_kg > 0),
  counted_at                  timestamptz,
  shortfall_choice            text CHECK (shortfall_choice IN ('wait', 'cancel')),

  -- Deadlines read by scheduled jobs (§5)
  acceptance_deadline_at      timestamptz,
  change_confirm_deadline_at  timestamptz,
  aggregation_deadline_at     timestamptz,
  wait_until                  timestamptz,
  payment_deadline_at         timestamptz,
  inspection_ends_at          timestamptz,

  -- Milestones. delivered_at and buyer_accepted_at are separate (FR-30g).
  accepted_by_farmer_at       timestamptz,
  confirmed_at                timestamptz,
  paid_at                     timestamptz,
  delivered_at                timestamptz,
  buyer_accepted_at           timestamptz,

  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),

  CHECK (buyer_id <> farmer_id),
  CHECK (source <> 'listing' OR listing_id IS NOT NULL),
  CHECK (source <> 'chat'    OR conversation_id IS NOT NULL),
  CHECK (source <> 'offer'   OR offer_id IS NOT NULL),
  CHECK ((aggregation_pool_id IS NULL) = (counted_kg IS NULL)),
  CHECK (wait_until IS NULL OR shortfall_choice = 'wait')
);

CREATE INDEX orders_buyer_idx      ON orders (buyer_id,  created_at DESC);
CREATE INDEX orders_farmer_idx     ON orders (farmer_id, created_at DESC);
CREATE INDEX orders_listing_idx    ON orders (listing_id) WHERE listing_id IS NOT NULL;
CREATE INDEX orders_conversation_idx ON orders (conversation_id) WHERE conversation_id IS NOT NULL;
CREATE INDEX orders_offer_idx      ON orders (offer_id) WHERE offer_id IS NOT NULL;
CREATE INDEX orders_pool_idx       ON orders (aggregation_pool_id, order_status) WHERE aggregation_pool_id IS NOT NULL;

-- Scheduled-job indexes (§5)
CREATE INDEX orders_acceptance_due_idx  ON orders (acceptance_deadline_at)     WHERE order_status = 'requested';
CREATE INDEX orders_change_due_idx      ON orders (change_confirm_deadline_at) WHERE order_status = 'changes_proposed';
CREATE INDEX orders_aggregation_due_idx ON orders (aggregation_deadline_at)    WHERE order_status = 'awaiting_aggregation';
CREATE INDEX orders_wait_due_idx        ON orders (wait_until)                 WHERE order_status = 'awaiting_aggregation' AND wait_until IS NOT NULL;
CREATE INDEX orders_payment_due_idx     ON orders (payment_deadline_at)        WHERE order_status = 'awaiting_payment';
CREATE INDEX orders_inspection_due_idx  ON orders (inspection_ends_at)         WHERE acceptance_status = 'pending';

ALTER TABLE listing_stock_movements
  ADD CONSTRAINT listing_stock_movements_order_fkey FOREIGN KEY (order_id) REFERENCES orders (id);

-- -----------------------------------------------------------------------------
-- order_snapshots (FR-21a): versioned, append-only copy of agreed terms.
-- A new version is written only when agreed changes are confirmed or when
-- operations set the delivery charge. The only allowed update is retiring
-- the current version (guard_versioned_row, schema_extras.sql). Policy versions are stored
-- as integers; they match policy_documents (kind, version).
-- -----------------------------------------------------------------------------
-- TABLE 39 | Module 6 | order_snapshots
CREATE TABLE order_snapshots (
  id                           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id                     uuid NOT NULL REFERENCES orders (id),
  version                      integer NOT NULL CHECK (version >= 1),
  is_current                   boolean NOT NULL DEFAULT true,

  -- Product
  crop_id                      integer NOT NULL REFERENCES crops (id),
  crop_name_bn                 text NOT NULL,
  crop_name_en                 text NOT NULL,
  variety                      text,
  description                  text,
  farmer_grade                 grade,
  photo_storage_key            text,
  packaging                    jsonb,

  -- Quantity and price
  unit_code                    text NOT NULL,
  unit_kg_equivalent           numeric(12,4) NOT NULL CHECK (unit_kg_equivalent > 0),
  quantity                     numeric(14,3) NOT NULL CHECK (quantity > 0),
  quantity_kg                  numeric(14,3) NOT NULL CHECK (quantity_kg > 0),
  unit_price                   numeric(14,2) NOT NULL CHECK (unit_price > 0),
  subtotal                     numeric(14,2) NOT NULL CHECK (subtotal >= 0),

  -- Charges
  delivery_charge              numeric(14,2) CHECK (delivery_charge >= 0),
  platform_charge              numeric(14,2) NOT NULL DEFAULT 0 CHECK (platform_charge >= 0),
  discount                     numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  promotion_id                 uuid REFERENCES promotions (id),
  total_payable                numeric(14,2) NOT NULL CHECK (total_payable >= 0),
  commission_rate              numeric(6,4) NOT NULL CHECK (commission_rate >= 0 AND commission_rate < 1),

  -- Delivery
  delivery_address             jsonb NOT NULL,
  requested_delivery_date      date,

  -- Policies in force
  cancellation_policy_version  integer,
  adjustment_policy_version    integer,
  settlement_policy_version    integer,
  quantity_tolerance_pct       numeric(5,2) NOT NULL CHECK (quantity_tolerance_pct >= 0),

  -- Business-setting values used for this order (FR-38b)
  settings_used                jsonb NOT NULL,

  created_by                   uuid REFERENCES users (id),
  created_at                   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, version),
  UNIQUE (id, order_id)
);
CREATE UNIQUE INDEX order_snapshots_one_current ON order_snapshots (order_id) WHERE is_current;
CREATE INDEX order_snapshots_promotion_idx ON order_snapshots (promotion_id) WHERE promotion_id IS NOT NULL;

-- The current snapshot must belong to the same order.
ALTER TABLE orders
  ADD CONSTRAINT orders_current_snapshot_fkey
    FOREIGN KEY (current_snapshot_id, id) REFERENCES order_snapshots (id, order_id)
    DEFERRABLE INITIALLY DEFERRED;

-- -----------------------------------------------------------------------------
-- order_change_proposals (FR-20b, FR-20d).
-- -----------------------------------------------------------------------------
-- TABLE 40 | Module 6 | order_change_proposals
CREATE TABLE order_change_proposals (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id       uuid NOT NULL REFERENCES orders (id),
  proposed_by    uuid NOT NULL REFERENCES users (id),
  quantity       numeric(14,3) CHECK (quantity > 0),
  unit_price     numeric(14,2) CHECK (unit_price > 0),
  delivery_date  date,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'declined', 'expired')),
  deadline_at    timestamptz NOT NULL,
  responded_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(quantity, unit_price, delivery_date) >= 1),
  CHECK (status = 'pending' OR responded_at IS NOT NULL)
);
CREATE UNIQUE INDEX order_change_proposals_one_pending ON order_change_proposals (order_id) WHERE status = 'pending';
CREATE INDEX order_change_proposals_due_idx ON order_change_proposals (deadline_at) WHERE status = 'pending';

-- -----------------------------------------------------------------------------
-- order_status_history (FR-21c, FR-21d): append-only timeline of every
-- lifecycle change, including refund and payout.
-- -----------------------------------------------------------------------------
-- TABLE 41 | Module 6 | order_status_history
CREATE TABLE order_status_history (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id     uuid NOT NULL REFERENCES orders (id),
  status_kind  text NOT NULL CHECK (status_kind IN ('order', 'payment', 'delivery', 'acceptance', 'refund', 'payout')),
  from_value   text,
  to_value     text NOT NULL,
  actor_type   actor_type NOT NULL,
  actor_id     uuid REFERENCES users (id),
  reason       text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (actor_type <> 'user' OR actor_id IS NOT NULL)
);
CREATE INDEX order_status_history_order_idx ON order_status_history (order_id, id);

-- -----------------------------------------------------------------------------
-- stock_reservations (FR-20e to 20g). Reserving is one conditional
-- statement:
--   UPDATE listings SET available_quantity = available_quantity - q
--    WHERE id = ? AND available_quantity >= q;
-- If no row is updated, the order lost the race. With CHECK
-- (available_quantity >= 0), stock can never be over-allocated (FR-20f).
-- Releasing adds the quantity back and writes a listing_stock_movements
-- row in the same transaction.
-- -----------------------------------------------------------------------------
-- TABLE 42 | Module 6 | stock_reservations
CREATE TABLE stock_reservations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES orders (id),
  listing_id      uuid NOT NULL REFERENCES listings (id),
  quantity        numeric(14,3) NOT NULL CHECK (quantity > 0),
  quantity_kg     numeric(14,3) NOT NULL CHECK (quantity_kg > 0),
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released', 'consumed')),
  expires_at      timestamptz,
  released_at     timestamptz,
  release_reason  text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'released' OR (released_at IS NOT NULL AND release_reason IS NOT NULL))
);
CREATE UNIQUE INDEX stock_reservations_one_active ON stock_reservations (order_id) WHERE status = 'active';
CREATE INDEX stock_reservations_listing_idx ON stock_reservations (listing_id) WHERE status = 'active';
CREATE INDEX stock_reservations_order_idx   ON stock_reservations (order_id);

-- -----------------------------------------------------------------------------
-- cancellation_requests (FR-22b, FR-22c): cancellations requested after
-- payment. refund_id FK is added once refunds exists (step 8).
-- -----------------------------------------------------------------------------
-- TABLE 43 | Module 6 | cancellation_requests
CREATE TABLE cancellation_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id       uuid NOT NULL REFERENCES orders (id),
  requested_by   uuid NOT NULL REFERENCES users (id),
  reason         text NOT NULL,
  order_stage    text NOT NULL,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by     uuid REFERENCES users (id),
  decided_at     timestamptz,
  decision_note  text,
  refund_id      uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'pending' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE UNIQUE INDEX cancellation_requests_one_pending ON cancellation_requests (order_id) WHERE status = 'pending';
CREATE INDEX cancellation_requests_queue_idx ON cancellation_requests (status, created_at) WHERE status = 'pending';

-- -----------------------------------------------------------------------------
-- policy_acknowledgements (FR-22a, FR-28g, FR-31f): proves the farmer saw
-- the policy before accepting and the buyer before paying.
-- -----------------------------------------------------------------------------
-- TABLE 44 | Module 6 | policy_acknowledgements
CREATE TABLE policy_acknowledgements (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id          uuid NOT NULL REFERENCES users (id),
  order_id         uuid REFERENCES orders (id),
  policy_kind      text NOT NULL,
  policy_version   integer NOT NULL,
  acknowledged_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (policy_kind, policy_version) REFERENCES policy_documents (kind, version),
  UNIQUE NULLS NOT DISTINCT (user_id, order_id, policy_kind, policy_version)
);
CREATE INDEX policy_acknowledgements_order_idx ON policy_acknowledgements (order_id) WHERE order_id IS NOT NULL;

-- =============================================================================
-- STEP 8. D10 Payments, webhooks, invoices; D11 Refunds
-- =============================================================================

-- -----------------------------------------------------------------------------
-- payments (FR-23, FR-24). Gateway-neutral (§9.1); gateway-specific data
-- goes in raw_verification. A payment is verified only when the provider
-- response matches merchant_ref, amount and currency (FR-24a). One open
-- (initiated/pending) attempt per order (FR-24c). No card or wallet
-- credentials are stored anywhere (FR-40f).
-- -----------------------------------------------------------------------------
-- TABLE 45 | Module 7 | payments
CREATE TABLE payments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id          uuid NOT NULL REFERENCES orders (id),
  attempt_no        integer NOT NULL CHECK (attempt_no >= 1),
  gateway           text NOT NULL,
  merchant_ref      text NOT NULL UNIQUE,
  provider_txn_id   text UNIQUE,
  amount            numeric(14,2) NOT NULL CHECK (amount > 0),
  currency          char(3) NOT NULL DEFAULT 'BDT' CHECK (currency = 'BDT'),
  status            payment_txn_status NOT NULL DEFAULT 'initiated',
  initiated_at      timestamptz NOT NULL DEFAULT now(),
  verified_at       timestamptz,
  is_late           boolean NOT NULL DEFAULT false,
  late_resolution   text CHECK (late_resolution IN ('reinstated', 'refund_required', 'refunded')),
  raw_verification  jsonb,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, attempt_no),
  CHECK (status <> 'succeeded' OR (verified_at IS NOT NULL AND provider_txn_id IS NOT NULL)),
  CHECK (late_resolution IS NULL OR is_late)
);
CREATE UNIQUE INDEX payments_one_open ON payments (order_id) WHERE status IN ('initiated', 'pending');
CREATE INDEX payments_late_idx ON payments (is_late) WHERE is_late AND late_resolution IS DISTINCT FROM 'refunded';

-- -----------------------------------------------------------------------------
-- payment_webhook_events: provider callbacks. UNIQUE provider_event_id
-- applies a callback once even if the gateway resends it (FR-24b).
-- -----------------------------------------------------------------------------
-- TABLE 46 | Module 7 | payment_webhook_events
CREATE TABLE payment_webhook_events (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider           text NOT NULL,
  provider_event_id  text NOT NULL UNIQUE,
  payment_id         uuid REFERENCES payments (id),
  payload            jsonb NOT NULL,
  received_at        timestamptz NOT NULL DEFAULT now(),
  processed_at       timestamptz,
  processing_error   text
);
CREATE INDEX payment_webhook_events_payment_idx ON payment_webhook_events (payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX payment_webhook_events_unprocessed_idx ON payment_webhook_events (received_at) WHERE processed_at IS NULL;

-- -----------------------------------------------------------------------------
-- invoices: invoice and receipt documents. The PDF can be generated on
-- demand, so storage_key is optional (FR-24e).
-- -----------------------------------------------------------------------------
-- TABLE 47 | Module 7 | invoices
CREATE TABLE invoices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id         uuid NOT NULL REFERENCES orders (id),
  payment_id       uuid NOT NULL REFERENCES payments (id),
  kind             text NOT NULL CHECK (kind IN ('invoice', 'receipt')),
  document_number  text NOT NULL UNIQUE,
  amounts          jsonb NOT NULL,
  issued_at        timestamptz NOT NULL DEFAULT now(),
  storage_key      text,
  UNIQUE (payment_id, kind)
);
CREATE INDEX invoices_order_idx ON invoices (order_id);

-- -----------------------------------------------------------------------------
-- refunds (FR-25). Cap (FR-25c): non-failed refunds on a payment never
-- exceed payments.amount. The API locks the payment row and checks; the
-- trigger in schema_extras.sql enforces the same rule. affects_product_value = true
-- reduces the farmer's net payable (FR-25e, FR-31d). complaint_id FK is
-- added once complaints exists (step 9).
-- -----------------------------------------------------------------------------
-- TABLE 48 | Module 7 | refunds
CREATE TABLE refunds (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id               uuid NOT NULL REFERENCES payments (id),
  order_id                 uuid NOT NULL REFERENCES orders (id),
  amount                   numeric(14,2) NOT NULL CHECK (amount > 0),
  currency                 char(3) NOT NULL DEFAULT 'BDT' CHECK (currency = 'BDT'),
  reason                   text NOT NULL,
  category                 text NOT NULL CHECK (category IN ('cancellation', 'shortage', 'complaint', 'late_payment', 'other')),
  affects_product_value    boolean NOT NULL,
  complaint_id             uuid,
  cancellation_request_id  uuid REFERENCES cancellation_requests (id),
  status                   refund_status NOT NULL DEFAULT 'requested',
  provider_refund_ref      text UNIQUE,
  requested_by             uuid REFERENCES users (id),
  approved_by              uuid REFERENCES users (id),
  processed_at             timestamptz,
  failure_reason           text,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'processed' OR processed_at IS NOT NULL),
  CHECK (status <> 'failed'    OR failure_reason IS NOT NULL),
  CHECK (category <> 'complaint'    OR complaint_id IS NOT NULL),
  CHECK (category <> 'cancellation' OR cancellation_request_id IS NOT NULL)
);
CREATE INDEX refunds_payment_idx ON refunds (payment_id);
CREATE INDEX refunds_order_idx   ON refunds (order_id);
CREATE INDEX refunds_queue_idx   ON refunds (status, created_at) WHERE status IN ('requested', 'approved');
CREATE INDEX refunds_cancellation_idx ON refunds (cancellation_request_id) WHERE cancellation_request_id IS NOT NULL;

ALTER TABLE cancellation_requests
  ADD CONSTRAINT cancellation_requests_refund_fkey FOREIGN KEY (refund_id) REFERENCES refunds (id);

-- =============================================================================
-- STEP 9. D12 Delivery & shipments, D13 Complaints, quantity_adjustments
-- =============================================================================

-- -----------------------------------------------------------------------------
-- service_areas (FR-26a): where pickup and delivery are offered. A null
-- upazila means the whole district.
-- -----------------------------------------------------------------------------
-- TABLE 49 | Module 8 | service_areas
CREATE TABLE service_areas (
  id                 integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  district_id        smallint NOT NULL REFERENCES districts (id),
  upazila_id         integer,
  supports_pickup    boolean NOT NULL DEFAULT true,
  supports_delivery  boolean NOT NULL DEFAULT true,
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (upazila_id, district_id) REFERENCES upazilas (id, district_id),
  UNIQUE NULLS NOT DISTINCT (district_id, upazila_id)
);

-- -----------------------------------------------------------------------------
-- delivery_routes (FR-26b): district-to-district routes. Checked when an
-- order is created.
-- -----------------------------------------------------------------------------
-- TABLE 50 | Module 8 | delivery_routes
CREATE TABLE delivery_routes (
  id                       integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  origin_district_id       smallint NOT NULL REFERENCES districts (id),
  destination_district_id  smallint NOT NULL REFERENCES districts (id),
  is_active                boolean NOT NULL DEFAULT true,
  base_fee                 numeric(14,2) CHECK (base_fee >= 0),
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (origin_district_id, destination_district_id)
);
CREATE INDEX delivery_routes_destination_idx ON delivery_routes (destination_district_id);

-- -----------------------------------------------------------------------------
-- order_delivery_plans (FR-26c, FR-23a): operations set the delivery
-- charge and windows. Checkout is enabled only once this row exists.
-- -----------------------------------------------------------------------------
-- TABLE 51 | Module 8 | order_delivery_plans
CREATE TABLE order_delivery_plans (
  order_id               uuid PRIMARY KEY REFERENCES orders (id),
  delivery_charge        numeric(14,2) NOT NULL CHECK (delivery_charge >= 0),
  pickup_window_start    timestamptz,
  pickup_window_end      timestamptz,
  delivery_window_start  timestamptz,
  delivery_window_end    timestamptz,
  set_by                 uuid NOT NULL REFERENCES users (id),
  set_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK (pickup_window_end   > pickup_window_start),
  CHECK (delivery_window_end > delivery_window_start)
);

-- -----------------------------------------------------------------------------
-- pickup_preparations (FR-27c to 27e): farmer's pickup readiness.
-- -----------------------------------------------------------------------------
-- TABLE 52 | Module 8 | pickup_preparations
CREATE TABLE pickup_preparations (
  order_id             uuid PRIMARY KEY REFERENCES orders (id),
  pickup_location      text NOT NULL,
  pickup_window_start  timestamptz NOT NULL,
  pickup_window_end    timestamptz NOT NULL,
  packaging_details    text,
  package_count        integer CHECK (package_count > 0),
  ready_at             timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (pickup_window_end > pickup_window_start)
);

-- -----------------------------------------------------------------------------
-- delivery_partners (FR-27b): partners are records, not user accounts.
-- -----------------------------------------------------------------------------
-- TABLE 53 | Module 8 | delivery_partners
CREATE TABLE delivery_partners (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  contact_phone  text NOT NULL,
  vehicle_type   text,
  vehicle_reg    text,
  notes          text,
  is_active      boolean NOT NULL DEFAULT true,
  created_by     uuid NOT NULL REFERENCES users (id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- delivery_runs (FR-27a): one run carries one or more orders.
-- -----------------------------------------------------------------------------
-- TABLE 54 | Module 8 | delivery_runs
CREATE TABLE delivery_runs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id   uuid NOT NULL REFERENCES delivery_partners (id),
  vehicle_reg  text,
  run_date     date NOT NULL,
  district_id  smallint NOT NULL REFERENCES districts (id),
  status       text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'dispatched', 'completed', 'cancelled')),
  created_by   uuid NOT NULL REFERENCES users (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX delivery_runs_date_idx    ON delivery_runs (run_date, district_id);
CREATE INDEX delivery_runs_partner_idx ON delivery_runs (partner_id);

-- -----------------------------------------------------------------------------
-- shipments: one per order. The API creates a shipment only for an order
-- with payment_status = 'paid' (FR-23f). When failed_attempts reaches
-- max_failed_delivery_attempts the shipment moves to delivery_exception.
-- -----------------------------------------------------------------------------
-- TABLE 55 | Module 8 | shipments
CREATE TABLE shipments (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id                uuid NOT NULL UNIQUE REFERENCES orders (id),
  run_id                  uuid REFERENCES delivery_runs (id),
  partner_id              uuid REFERENCES delivery_partners (id),
  status                  shipment_status NOT NULL DEFAULT 'scheduled',
  confirmation_code_hash  text,
  failed_attempts         integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  scheduled_at            timestamptz NOT NULL DEFAULT now(),
  delivered_at            timestamptz,
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'delivered' OR delivered_at IS NOT NULL)
);
CREATE INDEX shipments_run_idx     ON shipments (run_id) WHERE run_id IS NOT NULL;
CREATE INDEX shipments_partner_idx ON shipments (partner_id) WHERE partner_id IS NOT NULL;
CREATE INDEX shipments_status_idx  ON shipments (status) WHERE status NOT IN ('delivered');

-- -----------------------------------------------------------------------------
-- shipment_events (FR-29b): append-only timeline. Failed attempts and
-- exceptions must carry a reason.
-- -----------------------------------------------------------------------------
-- TABLE 56 | Module 8 | shipment_events
CREATE TABLE shipment_events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shipment_id  uuid NOT NULL REFERENCES shipments (id),
  status       shipment_status NOT NULL,
  reason       text,
  notes        text,
  recorded_by  uuid REFERENCES users (id),
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('delivery_attempted', 'delivery_exception') OR reason IS NOT NULL)
);
CREATE INDEX shipment_events_shipment_idx ON shipment_events (shipment_id, id);

-- -----------------------------------------------------------------------------
-- delivery_attempts (FR-22d, FR-22e): failed pickup or delivery attempts.
-- -----------------------------------------------------------------------------
-- TABLE 57 | Module 8 | delivery_attempts
CREATE TABLE delivery_attempts (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id             uuid NOT NULL REFERENCES shipments (id),
  kind                    text NOT NULL CHECK (kind IN ('pickup', 'delivery')),
  attempted_at            timestamptz NOT NULL DEFAULT now(),
  reason                  text NOT NULL,
  parties_notified        boolean NOT NULL DEFAULT false,
  evidence_attachment_id  uuid REFERENCES attachments (id),
  rescheduled_to          timestamptz,
  recorded_by             uuid REFERENCES users (id),
  created_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX delivery_attempts_shipment_idx ON delivery_attempts (shipment_id, attempted_at);

-- -----------------------------------------------------------------------------
-- pickup_records (FR-28a to 28c): what was actually collected, with the
-- operator's grade.
-- -----------------------------------------------------------------------------
-- TABLE 58 | Module 8 | pickup_records
CREATE TABLE pickup_records (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id          uuid NOT NULL UNIQUE REFERENCES shipments (id),
  picked_up_at         timestamptz NOT NULL DEFAULT now(),
  package_count        integer NOT NULL CHECK (package_count > 0),
  actual_quantity      numeric(14,3) NOT NULL CHECK (actual_quantity >= 0),
  actual_kg            numeric(14,3) NOT NULL CHECK (actual_kg >= 0),
  operator_grade       grade,
  farmer_acknowledged  boolean NOT NULL DEFAULT false,
  recorded_by          uuid NOT NULL REFERENCES users (id),
  created_at           timestamptz NOT NULL DEFAULT now()
);

-- TABLE 59 | Module 8 | pickup_record_attachments
CREATE TABLE pickup_record_attachments (
  pickup_record_id  uuid NOT NULL REFERENCES pickup_records (id) ON DELETE CASCADE,
  attachment_id     uuid NOT NULL REFERENCES attachments (id),
  PRIMARY KEY (pickup_record_id, attachment_id)
);
CREATE INDEX pickup_record_attachments_attachment_idx ON pickup_record_attachments (attachment_id);

-- -----------------------------------------------------------------------------
-- receipt_proofs (FR-29d, FR-29e): proof of delivery. Signature and photo
-- proofs must include a file. A trigger (schema_extras.sql) blocks marking a shipment
-- `delivered` without one.
-- -----------------------------------------------------------------------------
-- TABLE 60 | Module 8 | receipt_proofs
CREATE TABLE receipt_proofs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id    uuid NOT NULL REFERENCES shipments (id),
  method         text NOT NULL CHECK (method IN ('confirmation_code', 'signature', 'photo', 'recipient_confirmation')),
  attachment_id  uuid REFERENCES attachments (id),
  recorded_by    uuid NOT NULL REFERENCES users (id),
  recorded_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (method NOT IN ('signature', 'photo') OR attachment_id IS NOT NULL)
);
CREATE INDEX receipt_proofs_shipment_idx ON receipt_proofs (shipment_id);

-- -----------------------------------------------------------------------------
-- complaints (D13, FR-30). The API allows a complaint only before
-- orders.inspection_ends_at. Open complaints hold payout eligibility
-- (FR-30h).
-- -----------------------------------------------------------------------------
-- TABLE 61 | Module 8 | complaints
CREATE TABLE complaints (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id           uuid NOT NULL REFERENCES orders (id),
  buyer_id           uuid NOT NULL REFERENCES users (id),
  type               complaint_type NOT NULL,
  description        text NOT NULL,
  affected_quantity  numeric(14,3) CHECK (affected_quantity > 0),
  status             text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'farmer_responded', 'resolved')),
  resolution         complaint_resolution,
  resolution_reason  text,
  refund_id          uuid REFERENCES refunds (id),
  resolved_by        uuid REFERENCES users (id),
  resolved_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'resolved') = (resolution IS NOT NULL)),
  CHECK (status <> 'resolved' OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND resolution_reason IS NOT NULL))
);
CREATE INDEX complaints_open_by_order_idx ON complaints (order_id) WHERE status <> 'resolved';
CREATE INDEX complaints_order_idx ON complaints (order_id);
CREATE INDEX complaints_buyer_idx ON complaints (buyer_id);

ALTER TABLE refunds
  ADD CONSTRAINT refunds_complaint_fkey FOREIGN KEY (complaint_id) REFERENCES complaints (id);
CREATE INDEX refunds_complaint_idx ON refunds (complaint_id) WHERE complaint_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- complaint_responses and complaint_attachments: the discussion thread
-- and its evidence. An attachment belongs to the complaint or to one
-- response.
-- -----------------------------------------------------------------------------
-- TABLE 62 | Module 8 | complaint_responses
CREATE TABLE complaint_responses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id  uuid NOT NULL REFERENCES complaints (id),
  author_id     uuid NOT NULL REFERENCES users (id),
  author_role   text NOT NULL CHECK (author_role IN ('buyer', 'farmer', 'admin')),
  body          text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX complaint_responses_complaint_idx ON complaint_responses (complaint_id, created_at);

-- TABLE 63 | Module 8 | complaint_attachments
CREATE TABLE complaint_attachments (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id   uuid REFERENCES complaints (id),
  response_id    uuid REFERENCES complaint_responses (id),
  attachment_id  uuid NOT NULL REFERENCES attachments (id),
  CHECK (num_nonnulls(complaint_id, response_id) = 1)
);
CREATE INDEX complaint_attachments_complaint_idx  ON complaint_attachments (complaint_id) WHERE complaint_id IS NOT NULL;
CREATE INDEX complaint_attachments_response_idx   ON complaint_attachments (response_id)  WHERE response_id IS NOT NULL;
CREATE INDEX complaint_attachments_attachment_idx ON complaint_attachments (attachment_id);

-- -----------------------------------------------------------------------------
-- quantity_adjustments (FR-28d to 28f): shortage/excess found at pickup.
-- Excess beyond tolerance needs the buyer's decision.
-- -----------------------------------------------------------------------------
-- TABLE 64 | Module 8 | quantity_adjustments
CREATE TABLE quantity_adjustments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id          uuid NOT NULL REFERENCES orders (id),
  pickup_record_id  uuid NOT NULL UNIQUE REFERENCES pickup_records (id),
  ordered_qty       numeric(14,3) NOT NULL CHECK (ordered_qty > 0),
  actual_qty        numeric(14,3) NOT NULL CHECK (actual_qty >= 0),
  kind              text NOT NULL CHECK (kind IN ('shortage', 'excess')),
  within_tolerance  boolean NOT NULL,
  extra_charge      numeric(14,2) CHECK (extra_charge >= 0),
  buyer_decision    text CHECK (buyer_decision IN ('pending', 'approved', 'declined')),
  price_adjustment  numeric(14,2) NOT NULL DEFAULT 0,
  refund_id         uuid REFERENCES refunds (id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'shortage' AND actual_qty < ordered_qty) OR (kind = 'excess' AND actual_qty > ordered_qty))
);
CREATE INDEX quantity_adjustments_order_idx ON quantity_adjustments (order_id);
CREATE INDEX quantity_adjustments_refund_idx ON quantity_adjustments (refund_id) WHERE refund_id IS NOT NULL;

-- =============================================================================
-- STEP 10. D14 Payout methods, settlements, payouts; D15 Price entries
-- =============================================================================

-- -----------------------------------------------------------------------------
-- payout_methods (FR-31a to 31c). Account numbers are encrypted in the
-- application (FR-40a). Any change creates a new row needing verification
-- again (FR-31b). One non-superseded method per farmer.
-- -----------------------------------------------------------------------------
-- TABLE 65 | Module 9 | payout_methods
CREATE TABLE payout_methods (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farmer_id           uuid NOT NULL REFERENCES farmer_profiles (user_id),
  kind                text NOT NULL CHECK (kind IN ('mfs', 'bank')),
  provider            text NOT NULL,
  account_name        text NOT NULL,
  account_number_enc  bytea NOT NULL,
  account_last4       char(4) NOT NULL CHECK (account_last4 ~ '^[0-9]{4}$'),
  branch              text,
  routing_number      text,
  status              text NOT NULL DEFAULT 'pending_verification'
                        CHECK (status IN ('pending_verification', 'verified', 'rejected', 'superseded')),
  verified_by         uuid REFERENCES users (id),
  verified_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'verified' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL)),
  CHECK (kind <> 'bank' OR routing_number IS NOT NULL)
);
CREATE UNIQUE INDEX payout_methods_one_current ON payout_methods (farmer_id) WHERE status <> 'superseded';
CREATE INDEX payout_methods_queue_idx ON payout_methods (created_at) WHERE status = 'pending_verification';

-- -----------------------------------------------------------------------------
-- settlements (FR-31): one statement per order, versioned (FR-31h). A new
-- version is written when a refund or adjustment changes the amounts.
-- net_payable has no transport deduction (FR-31e) and is computed by the
-- database.
-- -----------------------------------------------------------------------------
-- TABLE 66 | Module 9 | settlements
CREATE TABLE settlements (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id              uuid NOT NULL REFERENCES orders (id),
  version               integer NOT NULL CHECK (version >= 1),
  is_current            boolean NOT NULL DEFAULT true,
  quantity_basis        text NOT NULL CHECK (quantity_basis IN ('accepted', 'actual')),
  quantity              numeric(14,3) NOT NULL CHECK (quantity >= 0),
  unit_price            numeric(14,2) NOT NULL CHECK (unit_price > 0),
  product_value         numeric(14,2) NOT NULL CHECK (product_value >= 0),
  commission_rate       numeric(6,4)  NOT NULL CHECK (commission_rate >= 0 AND commission_rate < 1),
  commission_amount     numeric(14,2) NOT NULL CHECK (commission_amount >= 0),
  refunds_deducted      numeric(14,2) NOT NULL DEFAULT 0 CHECK (refunds_deducted >= 0),
  adjustments_deducted  numeric(14,2) NOT NULL DEFAULT 0 CHECK (adjustments_deducted >= 0),
  net_payable           numeric(14,2) GENERATED ALWAYS AS
                          (product_value - commission_amount - refunds_deducted - adjustments_deducted) STORED,
  eligibility           text NOT NULL DEFAULT 'held' CHECK (eligibility IN ('held', 'eligible')),
  hold_reason           text,
  computed_at           timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, version),
  CHECK (eligibility <> 'held' OR hold_reason IS NOT NULL)
);
CREATE UNIQUE INDEX settlements_one_current ON settlements (order_id) WHERE is_current;

-- -----------------------------------------------------------------------------
-- payouts (FR-32): every attempt is kept (FR-32c). Cap (FR-32d): payouts
-- for a settlement stay within net_payable. The API locks the settlement
-- row and checks, and a trigger (schema_extras.sql) enforces the same rule. It counts
-- in-flight (pending/processing) payouts as well as paid ones, so two
-- concurrent attempts cannot both pass. The API also refuses a payout
-- unless the method is `verified` and the settlement is `eligible`.
-- -----------------------------------------------------------------------------
-- TABLE 67 | Module 9 | payouts
CREATE TABLE payouts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id     uuid NOT NULL REFERENCES settlements (id),
  order_id          uuid NOT NULL REFERENCES orders (id),
  farmer_id         uuid NOT NULL REFERENCES farmer_profiles (user_id),
  payout_method_id  uuid NOT NULL REFERENCES payout_methods (id),
  amount            numeric(14,2) NOT NULL CHECK (amount > 0),
  currency          char(3) NOT NULL DEFAULT 'BDT' CHECK (currency = 'BDT'),
  status            payout_status NOT NULL DEFAULT 'pending',
  channel           text NOT NULL,
  reference         text,
  paid_on           date,
  attempt_no        integer NOT NULL DEFAULT 1 CHECK (attempt_no >= 1),
  retry_of_id       uuid REFERENCES payouts (id),
  reason            text,
  recorded_by       uuid REFERENCES users (id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'paid' OR (paid_on IS NOT NULL AND reference IS NOT NULL)),
  CHECK (status NOT IN ('failed', 'reversed') OR reason IS NOT NULL)
);
CREATE INDEX payouts_settlement_idx ON payouts (settlement_id);
CREATE INDEX payouts_order_idx      ON payouts (order_id);
CREATE INDEX payouts_farmer_idx     ON payouts (farmer_id, created_at DESC);
CREATE INDEX payouts_method_idx     ON payouts (payout_method_id);
CREATE INDEX payouts_retry_idx      ON payouts (retry_of_id) WHERE retry_of_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- price_entries (D15, FR-33, FR-34, FR-42e). "Current" means
-- NOT is_expired AND observed_on >= dhaka_today() - price_freshness_days,
-- applied at read time so stale data never shows as current even before
-- the expiry job runs (FR-34d). See current_price_entries (schema_extras.sql).
-- price_per_kg is derived from the unit table by trigger.
-- -----------------------------------------------------------------------------
-- TABLE 68 | Module 10 | price_entries
CREATE TABLE price_entries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  price_type      price_type NOT NULL,
  crop_id         integer NOT NULL REFERENCES crops (id),
  market_id       integer NOT NULL REFERENCES markets (id),
  price           numeric(14,2) NOT NULL CHECK (price > 0),
  unit_id         integer NOT NULL REFERENCES units (id),
  price_per_kg    numeric(14,4) NOT NULL CHECK (price_per_kg > 0),
  observed_on     date NOT NULL,
  source          text NOT NULL,
  is_expired      boolean NOT NULL DEFAULT false,
  expired_at      timestamptz,
  expired_reason  text CHECK (expired_reason IN ('manual', 'auto')),
  created_by      uuid NOT NULL REFERENCES users (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (is_expired = (expired_at IS NOT NULL)),
  CHECK (is_expired = (expired_reason IS NOT NULL))
);
CREATE INDEX price_entries_lookup_idx ON price_entries (price_type, crop_id, observed_on DESC);
CREATE INDEX price_entries_market_idx ON price_entries (market_id);
CREATE INDEX price_entries_expiry_idx ON price_entries (observed_on) WHERE NOT is_expired;

-- -----------------------------------------------------------------------------
-- price_entry_revisions (FR-34b): append-only edit history.
-- -----------------------------------------------------------------------------
-- TABLE 69 | Module 10 | price_entry_revisions
CREATE TABLE price_entry_revisions (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  price_entry_id  uuid NOT NULL REFERENCES price_entries (id),
  old_values      jsonb NOT NULL,
  new_values      jsonb NOT NULL,
  changed_by      uuid NOT NULL REFERENCES users (id),
  reason          text NOT NULL,
  changed_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX price_entry_revisions_entry_idx ON price_entry_revisions (price_entry_id, changed_at);

-- =============================================================================
-- STEP 11. D17 Notifications & support, D19 Audit, reconciliation
-- =============================================================================

-- -----------------------------------------------------------------------------
-- notifications (FR-37). Text is built in the UI from type + params, so it
-- appears in either language (FR-39a). Staff notices go as one row per
-- staff user with the relevant permission.
-- -----------------------------------------------------------------------------
-- TABLE 70 | Module 11 | notifications
CREATE TABLE notifications (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users (id),
  type         text NOT NULL,
  params       jsonb NOT NULL DEFAULT '{}',
  entity_type  entity_type,
  entity_id    text,
  read_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((entity_type IS NULL) = (entity_id IS NULL))
);
CREATE INDEX notifications_unread_idx ON notifications (user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX notifications_user_idx   ON notifications (user_id, id DESC);

-- -----------------------------------------------------------------------------
-- support_requests, support_messages, support_message_attachments (FR-37d).
-- -----------------------------------------------------------------------------
-- TABLE 71 | Module 11 | support_requests
CREATE TABLE support_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id  uuid NOT NULL REFERENCES users (id),
  order_id      uuid REFERENCES orders (id),
  conversation_id uuid REFERENCES conversations (id),
  subject       text NOT NULL,
  status        support_status NOT NULL DEFAULT 'open',
  assigned_to   uuid REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_requests_requester_idx ON support_requests (requester_id, created_at DESC);
CREATE INDEX support_requests_queue_idx     ON support_requests (status, assigned_to) WHERE status NOT IN ('resolved', 'closed');
CREATE INDEX support_requests_order_idx     ON support_requests (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX support_requests_conversation_idx ON support_requests (conversation_id) WHERE conversation_id IS NOT NULL;

-- TABLE 72 | Module 11 | support_messages
CREATE TABLE support_messages (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  support_request_id  uuid NOT NULL REFERENCES support_requests (id),
  author_id           uuid NOT NULL REFERENCES users (id),
  body                text NOT NULL,
  is_staff            boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_messages_request_idx ON support_messages (support_request_id, id);

-- TABLE 73 | Module 11 | support_message_attachments
CREATE TABLE support_message_attachments (
  support_message_id  bigint NOT NULL REFERENCES support_messages (id) ON DELETE CASCADE,
  attachment_id       uuid NOT NULL REFERENCES attachments (id),
  PRIMARY KEY (support_message_id, attachment_id)
);
CREATE INDEX support_message_attachments_attachment_idx ON support_message_attachments (attachment_id);

-- -----------------------------------------------------------------------------
-- audit_entries (D19, FR-36h): append-only. Readable only by staff with the
-- audit_view permission (enforced in the API; the app role has no
-- UPDATE/DELETE).
-- -----------------------------------------------------------------------------
-- TABLE 74 | Module 11 | audit_entries
CREATE TABLE audit_entries (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id     uuid REFERENCES users (id),
  actor_type   actor_type NOT NULL,
  action       text NOT NULL,          -- e.g. 'application.approve', 'threshold.update', 'refund.process', 'chat.read'
  entity_type  entity_type NOT NULL,
  entity_id    text NOT NULL,
  reason       text,
  old_values   jsonb,
  new_values   jsonb,
  ip           inet,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (actor_type <> 'user' OR actor_id IS NOT NULL)
);
CREATE INDEX audit_entries_entity_idx ON audit_entries (entity_type, entity_id, created_at);
CREATE INDEX audit_entries_actor_idx  ON audit_entries (actor_id, created_at);

-- -----------------------------------------------------------------------------
-- reconciliation_items (FR-38c): mismatches between our records and the
-- provider's. record_id is polymorphic over payments, refunds, payouts.
-- -----------------------------------------------------------------------------
-- TABLE 75 | Module 11 | reconciliation_items
CREATE TABLE reconciliation_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_type      text NOT NULL CHECK (record_type IN ('payment', 'refund', 'payout')),
  record_id        uuid NOT NULL,
  provider_ref     text,
  system_amount    numeric(14,2),
  provider_amount  numeric(14,2),
  discrepancy      text NOT NULL,
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolution_note  text,
  resolved_by      uuid REFERENCES users (id),
  resolved_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'resolved' OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND resolution_note IS NOT NULL))
);
CREATE INDEX reconciliation_items_record_idx ON reconciliation_items (record_type, record_id);
CREATE INDEX reconciliation_items_open_idx   ON reconciliation_items (created_at) WHERE status = 'open';

COMMIT;
