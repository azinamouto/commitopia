-- PROPOSED. Append to the first Prisma-generated migration (prisma migrate dev --create-only).
-- These are the invariants Prisma's schema language cannot express. Each one is a last line of
-- defence behind application checks; the application must still reject early with a typed error.
-- Table names assume Prisma defaults (PascalCase, quoted).

-- 1. No negative or overflowing balances, ever, whatever the application does.
ALTER TABLE "ResourceBalance"
  ADD CONSTRAINT resource_balance_non_negative CHECK ("amount" >= 0 AND "amount" <= 2000000000);

ALTER TABLE "LedgerLine"
  ADD CONSTRAINT ledger_line_delta_non_zero CHECK ("delta" <> 0),
  ADD CONSTRAINT ledger_line_balance_after_non_negative CHECK ("balanceAfter" >= 0);

-- 2. Bounds on city and building state.
ALTER TABLE "City"
  ADD CONSTRAINT city_level_positive CHECK ("level" >= 1),
  ADD CONSTRAINT city_xp_non_negative CHECK ("xp" >= 0),
  ADD CONSTRAINT city_revision_non_negative CHECK ("revision" >= 0),
  ADD CONSTRAINT city_grid_bounds CHECK ("unlockedGridSize" BETWEEN 1 AND "maxGridSize");

ALTER TABLE "PlacedBuilding"
  ADD CONSTRAINT placed_building_level_positive CHECK ("level" >= 1),
  ADD CONSTRAINT placed_building_rotation CHECK ("rotation" BETWEEN 0 AND 3),
  ADD CONSTRAINT placed_building_coords CHECK ("x" >= 0 AND "y" >= 0);

ALTER TABLE "CityTile"
  ADD CONSTRAINT city_tile_terrain CHECK ("terrain" IN ('grass', 'water', 'sand', 'stone'));

-- 3. Contribution event shape.
ALTER TABLE "ContributionEvent"
  ADD CONSTRAINT contribution_day_key_format CHECK ("dayKey" ~ '^\d{4}-\d{2}-\d{2}$'),
  ADD CONSTRAINT contribution_quantities CHECK (
    "observedQuantity" >= 0 AND "consumedQuantity" >= 0 AND "rewardedUnits" >= 0 AND "cappedUnits" >= 0
    AND "rewardedUnits" + "cappedUnits" <= "consumedQuantity"
  ),
  -- Calendar aggregates may only mint the active-day bonus (double-reward prevention by namespace).
  ADD CONSTRAINT contribution_calendar_only_bonus CHECK (
    "source" <> 'GITHUB_CALENDAR' OR "type" = 'ACTIVE_DAY_BONUS'
  ),
  -- Namespace/granularity agreement.
  ADD CONSTRAINT contribution_key_namespace CHECK (
    ("granularity" = 'ITEM'               AND "claimKey" LIKE 'gh:item:%') OR
    ("granularity" = 'AGGREGATE_REPO_DAY' AND "claimKey" LIKE 'gh:agg:commit:%') OR
    ("granularity" = 'AGGREGATE_DAY'      AND "claimKey" LIKE 'gh:cal:active_day:%') OR
    "source" = 'DEMO'
  );

ALTER TABLE "DailyContributionUsage"
  ADD CONSTRAINT usage_units_non_negative CHECK ("units" >= 0);

-- 4. At most one active sync per user (coalesces concurrent requests and schedulers).
CREATE UNIQUE INDEX contribution_sync_one_active_per_user
  ON "ContributionSync" ("userId")
  WHERE "status" IN ('QUEUED', 'RUNNING');

-- 5. At most one live session row per token hash is already unique; cap idle garbage.
CREATE INDEX session_live_idx ON "Session" ("userId") WHERE "revokedAt" IS NULL;

-- 6. Ledger is append-only. Deletion is allowed only inside an account-deletion transaction that
--    sets `SET LOCAL devtown.allow_ledger_delete = 'on'`.
CREATE OR REPLACE FUNCTION devtown_ledger_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'ledger rows are immutable (%.%)', TG_TABLE_NAME, TG_OP USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' AND coalesce(current_setting('devtown.allow_ledger_delete', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'ledger rows may only be deleted by account deletion' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entry_guard BEFORE UPDATE OR DELETE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION devtown_ledger_guard();
CREATE TRIGGER ledger_line_guard BEFORE UPDATE OR DELETE ON "LedgerLine"
  FOR EACH ROW EXECUTE FUNCTION devtown_ledger_guard();

-- 7. Reconciliation view: must return zero rows. Used by tests and the nightly integrity check.
CREATE OR REPLACE VIEW devtown_ledger_drift AS
SELECT b."cityId", b."resource", b."amount" AS balance, coalesce(s.total, 0) AS ledger_total
FROM "ResourceBalance" b
LEFT JOIN (
  SELECT e."cityId", l."resource", sum(l."delta")::bigint AS total
  FROM "LedgerLine" l JOIN "LedgerEntry" e ON e."id" = l."entryId"
  GROUP BY e."cityId", l."resource"
) s ON s."cityId" = b."cityId" AND s."resource" = b."resource"
WHERE b."amount"::bigint <> coalesce(s.total, 0);

-- 8. Runtime role: the API connects as a role without DDL, TRUNCATE or trigger rights.
-- (Create roles in the provisioning script, not in a migration, so credentials never enter git.)
--   REVOKE ALL ON SCHEMA public FROM PUBLIC;
--   GRANT USAGE ON SCHEMA public TO devtown_app;
--   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO devtown_app;
--   (Ledger immutability is enforced by the trigger above, not by grants.)
