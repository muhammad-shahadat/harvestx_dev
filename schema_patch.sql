-- =============================================================================
-- HarvestX: one-time patch for an existing database
-- -----------------------------------------------------------------------------
--   Run once, connected as the owner of the schema objects (not the app login).
--   A database built from the current schema.sql, schema_extras.sql and
--   seed.sql already has these changes and does not need this file.
-- =============================================================================

BEGIN;

-- Withdrawing a farmer's verification must hide their listings (FR-3h).
-- The column list is unchanged, so the view can be replaced in place and keeps
-- its grants. security_invoker is repeated so the view still applies the
-- caller's permissions.
CREATE OR REPLACE VIEW live_listings WITH (security_invoker = true) AS
SELECT
  l.id,
  l.farmer_id,
  l.crop_id,
  l.district_id,
  l.upazila_id,
  l.unit_id,
  l.available_quantity,
  l.min_purchase_quantity,
  l.availability_date,
  l.asking_price,
  l.farmer_grade,
  l.published_at,
  l.live_revision_id,
  r.variety,
  r.description,
  r.pickup_area,
  l.updated_at
FROM listings l
JOIN listing_revisions r ON r.id = l.live_revision_id
JOIN users u             ON u.id = l.farmer_id
WHERE l.status = 'live'
  AND l.live_revision_id IS NOT NULL
  AND l.available_quantity > 0
  AND u.account_status = 'active'
  AND u.role = 'farmer';
COMMENT ON VIEW live_listings IS '§4.1 live rule: status live, has live revision, stock > 0, owner is an active farmer.';

-- Administrators remove wrong crop aliases (FR-36g).
GRANT DELETE ON crop_aliases TO harvestx_app;

-- The token purge job runs on the API's one login.
GRANT DELETE ON auth_tokens TO harvestx_app;

-- The API does not use row-level security. Policies stay but filter nothing;
-- the API enforces ownership itself (FR-40g).
ALTER TABLE orders                DISABLE ROW LEVEL SECURITY;
ALTER TABLE order_snapshots       DISABLE ROW LEVEL SECURITY;
ALTER TABLE conversations         DISABLE ROW LEVEL SECURITY;
ALTER TABLE messages              DISABLE ROW LEVEL SECURITY;
ALTER TABLE payments              DISABLE ROW LEVEL SECURITY;
ALTER TABLE refunds               DISABLE ROW LEVEL SECURITY;
ALTER TABLE settlements           DISABLE ROW LEVEL SECURITY;
ALTER TABLE payouts               DISABLE ROW LEVEL SECURITY;
ALTER TABLE payout_methods        DISABLE ROW LEVEL SECURITY;
ALTER TABLE complaints            DISABLE ROW LEVEL SECURITY;
ALTER TABLE demand_offers         DISABLE ROW LEVEL SECURITY;
ALTER TABLE role_applications     DISABLE ROW LEVEL SECURITY;
ALTER TABLE application_documents DISABLE ROW LEVEL SECURITY;

COMMIT;
