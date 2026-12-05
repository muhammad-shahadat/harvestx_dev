-- =============================================================================
-- HarvestX PostgreSQL schema: everything except tables (file 2 of 3)
-- -----------------------------------------------------------------------------
--   Run after schema.sql and before seed.sql. Runs in one transaction.
--   Contains table comments, functions, triggers, views, row-level
--   security policies (kept but DISABLED), roles and grants. Statement order
--   matters: grants and the updated_at loop at the end cover only objects
--   that already exist.
-- =============================================================================

BEGIN;

-- =============================================================================
-- Table and column comments
-- =============================================================================

COMMENT ON TABLE attachments IS 'Uploaded files other than listing photos. Stores the cloud-storage key only (§2.2).';
COMMENT ON TABLE districts IS 'D3. The 64 districts of Bangladesh.';
COMMENT ON TABLE upazilas IS 'D3. Upazilas (sub-districts), each in one district.';
COMMENT ON TABLE markets IS 'D3. Markets where prices are observed. is_dhaka_reference drives FR-33b.';
COMMENT ON TABLE crops IS 'D3. Crop master list (Bengali and English names).';
COMMENT ON TABLE crop_aliases IS 'D3. Alternative crop names used by search (FR-6a).';
COMMENT ON TABLE units IS 'D3. Units of sale with kg_equivalent (FR-16b).';
COMMENT ON TABLE users IS 'D1. Accounts. account_status holds the current state; history is in account_restrictions.';
COMMENT ON COLUMN users.mobile_number IS 'Sensitive (FR-1f): exposed only to admin and logistics staff.';
COMMENT ON TABLE auth_tokens IS 'D1. One-time tokens (hash only). Purged after expiry.';
COMMENT ON TABLE user_sessions IS 'D1. Refresh-token sessions; revoked_at set on logout or ban.';
COMMENT ON TABLE staff_permissions IS 'D1. Permissions held by admin / logistics staff (FR-2d, FR-36f).';
COMMENT ON TABLE account_restrictions IS 'D1. Append-only history of suspend / ban / reinstate actions.';
COMMENT ON TABLE addresses IS 'D1. User addresses. Archived, never deleted; orders snapshot them.';
COMMENT ON TABLE farmer_profiles IS 'D1. Approved farmers only (FR-7d).';
COMMENT ON TABLE buyer_profiles IS 'D1. Approved buyers only (FR-4).';
COMMENT ON TABLE role_applications IS 'D2. Farmer/buyer applications; resubmissions chain via supersedes_id.';
COMMENT ON TABLE farmer_application_details IS 'D2. Farmer application data (FR-3a). Card number encrypted.';
COMMENT ON TABLE buyer_application_details IS 'D2. Buyer application data (FR-4a).';
COMMENT ON TABLE application_documents IS 'D2. Verification documents (private bucket, approvals permission only).';
COMMENT ON TABLE business_settings IS 'D18. Versioned settings; highest version per key is current (FR-38).';
COMMENT ON TABLE policy_documents IS 'D18. Versioned policy texts (FR-22a, FR-28g, FR-31f).';
COMMENT ON TABLE promotions IS 'D18. Checkout promotions (FR-23c).';
COMMENT ON TABLE listings IS 'D4. Listing operational fields. Reviewed content is in listing_revisions (FR-12b).';
COMMENT ON COLUMN listings.asking_price IS 'NULL means "Price negotiable" (FR-7b, FR-9g).';
COMMENT ON TABLE listing_revisions IS 'D4. Reviewed listing content, versioned (FR-12b). description is masked.';
COMMENT ON TABLE revision_packaging IS 'D4. Packaging options of a revision (FR-9h).';
COMMENT ON TABLE listing_photos IS 'D5. Listing photos with capture metadata and AI check (FR-10, FR-11).';
COMMENT ON TABLE revision_photos IS 'D5. Ordered photos of a revision (FR-10f).';
COMMENT ON TABLE listing_stock_movements IS 'D4. Append-only stock ledger (FR-20e to 20g).';
COMMENT ON TABLE demand_requests IS 'D16. Buyer demand requests (FR-41). notes is masked.';
COMMENT ON TABLE demand_offers IS 'D16. Farmer offers on demand requests (FR-41c). note is masked.';
COMMENT ON TABLE conversations IS 'D6. Buyer-farmer threads about one listing or one offer (FR-13a).';
COMMENT ON TABLE messages IS 'D6. Chat messages. body holds masked text only (FR-14d).';
COMMENT ON TABLE reports IS 'D7. User reports with exactly one target (FR-15).';
COMMENT ON TABLE user_blocks IS 'D7. Chat blocks (FR-15c, 15d). Hard-deleted on unblock.';
COMMENT ON TABLE masking_events IS 'D7. Contact-detail masking events (FR-14e).';
COMMENT ON TABLE aggregation_thresholds IS 'D8. Minimum kg per district/crop (FR-16). One active row per pair.';
COMMENT ON TABLE aggregation_pools IS 'D8. Open pool per district/crop; total_kg updated under row lock (FR-17d).';
COMMENT ON TABLE orders IS 'D9. Orders with separate order/payment/delivery/acceptance lifecycles (FR-21b).';
COMMENT ON COLUMN orders.buyer_note IS 'Masked text only (FR-14d).';
COMMENT ON TABLE order_snapshots IS 'D9. Versioned, append-only order terms (FR-21a). One is_current per order.';
COMMENT ON TABLE order_change_proposals IS 'D9. Proposed changes to quantity, price or date (FR-20b, 20d).';
COMMENT ON TABLE order_status_history IS 'D9. Append-only status timeline (FR-21c, 21d).';
COMMENT ON TABLE stock_reservations IS 'D9. Stock held for an order (FR-20e to 20g).';
COMMENT ON TABLE cancellation_requests IS 'D9. Post-payment cancellation requests (FR-22b, 22c).';
COMMENT ON TABLE policy_acknowledgements IS 'D9. Policy acknowledgements by farmers and buyers.';
COMMENT ON TABLE payments IS 'D10. Payment attempts; one open attempt per order (FR-24c).';
COMMENT ON TABLE payment_webhook_events IS 'D10. Idempotent store of gateway callbacks (FR-24b).';
COMMENT ON TABLE invoices IS 'D10. Invoices and receipts (FR-24e).';
COMMENT ON TABLE refunds IS 'D11. Refunds; total per payment capped at the amount paid (FR-25c).';
COMMENT ON TABLE service_areas IS 'D12. Pickup/delivery coverage (FR-26a).';
COMMENT ON TABLE delivery_routes IS 'D12. Supported origin/destination district pairs (FR-26b).';
COMMENT ON TABLE order_delivery_plans IS 'D12. Delivery charge and windows; gate for checkout (FR-26c, 23a).';
COMMENT ON TABLE pickup_preparations IS 'D12. Farmer pickup preparation (FR-27c to 27e).';
COMMENT ON TABLE delivery_partners IS 'D12. Transport partners (not users) (FR-27b).';
COMMENT ON TABLE delivery_runs IS 'D12. Delivery runs grouping shipments (FR-27a).';
COMMENT ON TABLE shipments IS 'D12. One shipment per paid order (FR-23f, FR-29).';
COMMENT ON TABLE shipment_events IS 'D12. Append-only shipment timeline (FR-29b).';
COMMENT ON TABLE delivery_attempts IS 'D12. Failed pickup/delivery attempts (FR-22d, 22e).';
COMMENT ON TABLE pickup_records IS 'D12. Actual pickup quantity and grade (FR-28a to 28c).';
COMMENT ON TABLE pickup_record_attachments IS 'D12. Pickup evidence files.';
COMMENT ON TABLE receipt_proofs IS 'D12. Proof of receipt; required before delivered (FR-29d, 29e).';
COMMENT ON TABLE complaints IS 'D13. Buyer complaints within the inspection window (FR-30).';
COMMENT ON TABLE complaint_responses IS 'D13. Responses on a complaint.';
COMMENT ON TABLE complaint_attachments IS 'D13. Evidence files on a complaint or a response.';
COMMENT ON TABLE quantity_adjustments IS 'D9/D12. Pickup quantity differences (FR-28d to 28f).';
COMMENT ON TABLE payout_methods IS 'D14. Farmer payout accounts, encrypted (FR-31, FR-40a).';
COMMENT ON TABLE settlements IS 'D14. Versioned farmer settlement per order (FR-31). net_payable is generated.';
COMMENT ON TABLE payouts IS 'D14. Payout attempts to farmers (FR-32). Capped at net_payable.';
COMMENT ON TABLE price_entries IS 'D15. Retail and farm-gate price observations (FR-33, FR-34).';
COMMENT ON TABLE price_entry_revisions IS 'D15. Append-only price edit history (FR-34b).';
COMMENT ON TABLE notifications IS 'D17. In-app notifications, rendered client-side (FR-37, FR-39a).';
COMMENT ON TABLE support_requests IS 'D17. Support cases. conversation_id links a chat for audited admin access (FR-13f).';
COMMENT ON TABLE support_messages IS 'D17. Messages in a support case.';
COMMENT ON TABLE support_message_attachments IS 'D17. Files attached to support messages.';
COMMENT ON TABLE audit_entries IS 'D19. Append-only audit log (FR-36h).';
COMMENT ON TABLE reconciliation_items IS 'D18. Payment/refund/payout reconciliation discrepancies (FR-38c).';

-- =============================================================================
-- Functions, triggers and views (in dependency order)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1.3 Shared helper and trigger functions
-- -----------------------------------------------------------------------------

-- Today's calendar date in Dhaka. Calendar `date` columns are read against it.
CREATE FUNCTION dhaka_today() RETURNS date
LANGUAGE sql STABLE
AS $$ SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date $$;

-- Keeps updated_at current. Attached to every table with an updated_at
-- column at the end of this file.
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Rejects UPDATE and DELETE on append-only tables (FR-21d, FR-36h).
-- Grants also withhold UPDATE/DELETE from the app role (12.5 below). This
-- trigger also covers any other role, the table owner included.
CREATE FUNCTION reject_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only; % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

-- Versioned, append-only rows with an is_current flag (order_snapshots).
-- The only update allowed is retiring the current row (is_current true -> false).
-- Every other column must stay the same. DELETE is rejected.
CREATE FUNCTION guard_versioned_row() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.is_current AND NOT NEW.is_current
     AND (to_jsonb(NEW) - 'is_current') = (to_jsonb(OLD) - 'is_current') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'table % is versioned and append-only; only retiring the current version is allowed', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER account_restrictions_append_only
  BEFORE UPDATE OR DELETE ON account_restrictions
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

CREATE TRIGGER business_settings_append_only
  BEFORE UPDATE OR DELETE ON business_settings
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

CREATE TRIGGER listing_stock_movements_append_only
  BEFORE UPDATE OR DELETE ON listing_stock_movements
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

-- -----------------------------------------------------------------------------
-- live_listings view (§4.1): the single "live listing" rule, used by
-- browse, search, the retail-price sidebar and the savings median
-- (FR-5c, FR-6d, FR-42b). Listings of a suspended owner, or of an owner who
-- is no longer a farmer, drop out here without being changed (FR-3h, FR-36e).
-- -----------------------------------------------------------------------------
CREATE VIEW live_listings WITH (security_invoker = true) AS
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

CREATE TRIGGER order_snapshots_versioned
  BEFORE UPDATE OR DELETE ON order_snapshots
  FOR EACH ROW EXECUTE FUNCTION guard_versioned_row();

CREATE TRIGGER order_status_history_append_only
  BEFORE UPDATE OR DELETE ON order_status_history
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

CREATE TRIGGER policy_acknowledgements_append_only
  BEFORE UPDATE OR DELETE ON policy_acknowledgements
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

-- Refund cap trigger (FR-25c). Locks the payment row so concurrent
-- refunds serialise. SECURITY DEFINER so RLS on refunds cannot hide
-- sibling rows from the sum.
CREATE FUNCTION enforce_refund_cap() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_paid      numeric(14,2);
  v_refunded  numeric(14,2);
BEGIN
  IF NEW.status = 'failed' THEN
    RETURN NEW;
  END IF;

  SELECT amount INTO v_paid FROM payments WHERE id = NEW.payment_id FOR UPDATE;

  SELECT coalesce(sum(amount), 0) INTO v_refunded
    FROM refunds
   WHERE payment_id = NEW.payment_id
     AND status <> 'failed'
     AND id <> NEW.id;

  IF v_refunded + NEW.amount > v_paid THEN
    RAISE EXCEPTION 'refund cap exceeded for payment %: % already refunded, % requested, % paid',
      NEW.payment_id, v_refunded, NEW.amount, v_paid
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER refunds_cap
  BEFORE INSERT OR UPDATE OF amount, status, payment_id ON refunds
  FOR EACH ROW EXECUTE FUNCTION enforce_refund_cap();

CREATE TRIGGER shipment_events_append_only
  BEFORE UPDATE OR DELETE ON shipment_events
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

CREATE FUNCTION require_receipt_proof() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status = 'delivered'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'delivered')
     AND NOT EXISTS (SELECT 1 FROM receipt_proofs WHERE shipment_id = NEW.id) THEN
    RAISE EXCEPTION 'shipment % cannot be marked delivered without a receipt proof', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER shipments_require_receipt_proof
  BEFORE INSERT OR UPDATE OF status ON shipments
  FOR EACH ROW EXECUTE FUNCTION require_receipt_proof();

CREATE FUNCTION enforce_payout_cap() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_net        numeric(14,2);
  v_committed  numeric(14,2);
BEGIN
  IF NEW.status IN ('failed', 'reversed') THEN
    RETURN NEW;
  END IF;

  SELECT net_payable INTO v_net FROM settlements WHERE id = NEW.settlement_id FOR UPDATE;

  SELECT coalesce(sum(amount), 0) INTO v_committed
    FROM payouts
   WHERE settlement_id = NEW.settlement_id
     AND status IN ('pending', 'processing', 'paid')
     AND id <> NEW.id;

  IF v_committed + NEW.amount > v_net THEN
    RAISE EXCEPTION 'payout cap exceeded for settlement %: % committed, % requested, % net payable',
      NEW.settlement_id, v_committed, NEW.amount, v_net
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payouts_cap
  BEFORE INSERT OR UPDATE OF amount, status, settlement_id ON payouts
  FOR EACH ROW EXECUTE FUNCTION enforce_payout_cap();

CREATE FUNCTION set_price_per_kg() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_kg numeric(12,4);
BEGIN
  SELECT kg_equivalent INTO STRICT v_kg FROM units WHERE id = NEW.unit_id;
  NEW.price_per_kg := round(NEW.price / v_kg, 4);
  RETURN NEW;
END;
$$;

CREATE TRIGGER price_entries_price_per_kg
  BEFORE INSERT OR UPDATE OF price, unit_id ON price_entries
  FOR EACH ROW EXECUTE FUNCTION set_price_per_kg();

CREATE TRIGGER price_entry_revisions_append_only
  BEFORE UPDATE OR DELETE ON price_entry_revisions
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

CREATE TRIGGER audit_entries_append_only
  BEFORE UPDATE OR DELETE ON audit_entries
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

-- =============================================================================
-- STEP 12. Read views, RLS policies, roles and grants, updated_at triggers
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 12.1 Read views
-- -----------------------------------------------------------------------------

-- Current value of each business setting (highest version).
CREATE VIEW current_business_settings WITH (security_invoker = true) AS
SELECT DISTINCT ON (key)
  key, value, version, effective_from, set_by
FROM business_settings
ORDER BY key, version DESC;
COMMENT ON VIEW current_business_settings IS 'Highest version of each business setting (D18).';

-- Price entries that count as current (FR-34d): not expired, within the
-- freshness window measured in Dhaka calendar days.
CREATE VIEW current_price_entries WITH (security_invoker = true) AS
SELECT p.*
FROM price_entries p
CROSS JOIN (
  SELECT (value #>> '{}')::int AS days
  FROM current_business_settings
  WHERE key = 'price_freshness_days'
) f
WHERE NOT p.is_expired
  AND p.observed_on >= dhaka_today() - f.days;
COMMENT ON VIEW current_price_entries IS 'Fresh, unexpired price entries (FR-34d).';

-- Public profile: excludes email, mobile number and credentials (FR-1f, §4.3).
CREATE VIEW user_public_profiles WITH (security_invoker = true) AS
SELECT
  u.id,
  u.full_name,
  u.role,
  u.account_status,
  u.preferred_language,
  (fp.user_id IS NOT NULL) AS is_verified_farmer,
  fp.district_id           AS farmer_district_id,
  fp.upazila_id            AS farmer_upazila_id,
  bp.business_name,
  bp.business_type
FROM users u
LEFT JOIN farmer_profiles fp ON fp.user_id = u.id
LEFT JOIN buyer_profiles  bp ON bp.user_id = u.id;
COMMENT ON VIEW user_public_profiles IS 'Buyer/farmer-facing user data without sensitive columns (FR-1f).';

-- -----------------------------------------------------------------------------
-- 12.2 Database roles
-- harvestx_app: the API, including jobs and webhooks. Its grants still limit
--               what the API can do, so the login must not own the tables.
-- harvestx_job: not used by the API. Kept for the inactive RLS design
--               (creating a BYPASSRLS role requires a superuser).
-- Both are NOLOGIN group roles; grant harvestx_app to the API login role.
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'harvestx_app') THEN
    CREATE ROLE harvestx_app NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'harvestx_job') THEN
    CREATE ROLE harvestx_job NOLOGIN BYPASSRLS;
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- 12.3 RLS helper functions
-- Used only by the policies below, which are inactive. The API does not set
-- app.user_id or app.role.
-- -----------------------------------------------------------------------------
CREATE FUNCTION app_user_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

CREATE FUNCTION app_role() RETURNS text
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.role', true), '') $$;

-- True when the current user is staff and holds any of the permissions.
CREATE FUNCTION app_has_permission(perms staff_permission[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT app_role() IN ('admin', 'logistics_operator')
     AND EXISTS (
       SELECT 1 FROM staff_permissions sp
        WHERE sp.user_id = app_user_id()
          AND sp.permission = ANY (perms));
$$;

-- -----------------------------------------------------------------------------
-- 12.4 Row-level security: INACTIVE. Every table below has RLS disabled, so
-- these policies filter nothing. FR-40g is enforced by the API: middleware
-- plus an ownership check in every model query. The policies are kept as a
-- record of who may see each row.
-- -----------------------------------------------------------------------------

-- orders
ALTER TABLE orders DISABLE ROW LEVEL SECURITY;

CREATE POLICY orders_access ON orders
  USING (
    buyer_id  = (SELECT app_user_id())
    OR farmer_id = (SELECT app_user_id())
    OR (SELECT app_has_permission(ARRAY['refunds', 'payouts', 'logistics', 'reconciliation',
                                        'reports', 'user_management']::staff_permission[]))
  );

-- order_snapshots: visible with the order.
ALTER TABLE order_snapshots DISABLE ROW LEVEL SECURITY;

CREATE POLICY order_snapshots_access ON order_snapshots
  USING (EXISTS (SELECT 1 FROM orders o WHERE o.id = order_snapshots.order_id));

-- conversations: the two participants, plus staff handling reports.
-- Admin chat access is additionally gated and audited in the API (FR-13f).
ALTER TABLE conversations DISABLE ROW LEVEL SECURITY;

CREATE POLICY conversations_access ON conversations
  USING (
    buyer_id  = (SELECT app_user_id())
    OR farmer_id = (SELECT app_user_id())
    OR (SELECT app_has_permission(ARRAY['reports']::staff_permission[]))
  );

-- messages: read with the conversation; only participants may send, as
-- themselves. No update or delete policy, so those are denied.
ALTER TABLE messages DISABLE ROW LEVEL SECURITY;

CREATE POLICY messages_read ON messages FOR SELECT
  USING (EXISTS (SELECT 1 FROM conversations c WHERE c.id = messages.conversation_id));

CREATE POLICY messages_send ON messages FOR INSERT
  WITH CHECK (
    sender_id = (SELECT app_user_id())
    AND EXISTS (SELECT 1 FROM conversations c
                 WHERE c.id = messages.conversation_id
                   AND (SELECT app_user_id()) IN (c.buyer_id, c.farmer_id))
  );

-- payments: visible with the order.
ALTER TABLE payments DISABLE ROW LEVEL SECURITY;

CREATE POLICY payments_access ON payments
  USING (EXISTS (SELECT 1 FROM orders o WHERE o.id = payments.order_id));

-- refunds: visible with the order.
ALTER TABLE refunds DISABLE ROW LEVEL SECURITY;

CREATE POLICY refunds_access ON refunds
  USING (EXISTS (SELECT 1 FROM orders o WHERE o.id = refunds.order_id));

-- settlements: the order's farmer and payout staff (not the buyer).
ALTER TABLE settlements DISABLE ROW LEVEL SECURITY;

CREATE POLICY settlements_access ON settlements
  USING (
    EXISTS (SELECT 1 FROM orders o
             WHERE o.id = settlements.order_id
               AND o.farmer_id = (SELECT app_user_id()))
    OR (SELECT app_has_permission(ARRAY['payouts', 'reconciliation']::staff_permission[]))
  );

-- payouts: the farmer and payout staff.
ALTER TABLE payouts DISABLE ROW LEVEL SECURITY;

CREATE POLICY payouts_access ON payouts
  USING (
    farmer_id = (SELECT app_user_id())
    OR (SELECT app_has_permission(ARRAY['payouts', 'reconciliation']::staff_permission[]))
  );

-- payout_methods: the farmer and payout staff.
ALTER TABLE payout_methods DISABLE ROW LEVEL SECURITY;

CREATE POLICY payout_methods_access ON payout_methods
  USING (
    farmer_id = (SELECT app_user_id())
    OR (SELECT app_has_permission(ARRAY['payouts']::staff_permission[]))
  );

-- complaints: the buyer, the order's farmer (via order visibility) and staff.
ALTER TABLE complaints DISABLE ROW LEVEL SECURITY;

CREATE POLICY complaints_access ON complaints
  USING (EXISTS (SELECT 1 FROM orders o WHERE o.id = complaints.order_id));

-- demand_offers: the offering farmer, the requesting buyer, and moderators.
ALTER TABLE demand_offers DISABLE ROW LEVEL SECURITY;

CREATE POLICY demand_offers_access ON demand_offers
  USING (
    farmer_id = (SELECT app_user_id())
    OR EXISTS (SELECT 1 FROM demand_requests d
                WHERE d.id = demand_offers.demand_id
                  AND d.buyer_id = (SELECT app_user_id()))
    OR (SELECT app_has_permission(ARRAY['listing_moderation', 'reports']::staff_permission[]))
  );

-- role_applications: the applicant and approvals staff.
ALTER TABLE role_applications DISABLE ROW LEVEL SECURITY;

CREATE POLICY role_applications_access ON role_applications
  USING (
    user_id = (SELECT app_user_id())
    OR (SELECT app_has_permission(ARRAY['approvals']::staff_permission[]))
  );

-- application_documents: approvals staff for reading; the applicant may
-- attach documents to their own application but not read them back
-- (FR-3e, FR-4e).
ALTER TABLE application_documents DISABLE ROW LEVEL SECURITY;

CREATE POLICY application_documents_staff ON application_documents
  USING ((SELECT app_has_permission(ARRAY['approvals']::staff_permission[])));

CREATE POLICY application_documents_applicant_insert ON application_documents FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM role_applications a
                       WHERE a.id = application_documents.application_id
                         AND a.user_id = (SELECT app_user_id())));

-- -----------------------------------------------------------------------------
-- 12.5 Grants
-- Default: read/insert/update. DELETE only where hard deletes are part of
-- the design (§1 Deletion). Append-only tables get INSERT/SELECT only.
-- -----------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO harvestx_app, harvestx_job;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES    IN SCHEMA public TO harvestx_app, harvestx_job;
GRANT USAGE, SELECT          ON ALL SEQUENCES IN SCHEMA public TO harvestx_app, harvestx_job;

-- Hard deletes allowed by design.
GRANT DELETE ON user_blocks, staff_permissions, revision_photos, revision_packaging
  TO harvestx_app, harvestx_job;
GRANT DELETE ON auth_tokens TO harvestx_job;   -- token purge job (§5)
GRANT DELETE ON auth_tokens TO harvestx_app;   -- the purge job runs on the API's one login
GRANT DELETE ON crop_aliases TO harvestx_app;  -- administrators remove wrong aliases (FR-36g)

-- Append-only tables: INSERT/SELECT only (FR-21d, FR-36h).
REVOKE UPDATE ON
  order_status_history, shipment_events, audit_entries, price_entry_revisions,
  listing_stock_movements, account_restrictions, business_settings,
  policy_acknowledgements
FROM harvestx_app, harvestx_job;

-- -----------------------------------------------------------------------------
-- 12.6 updated_at triggers on every table that has the column.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.table_name
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name
     WHERE c.table_schema = 'public'
       AND c.column_name  = 'updated_at'
       AND t.table_type   = 'BASE TABLE'
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
      r.table_name || '_set_updated_at', r.table_name);
  END LOOP;
END
$$;

COMMIT;
