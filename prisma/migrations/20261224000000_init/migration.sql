-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('MATERIALS', 'COINS', 'RESEARCH', 'XP');

-- CreateEnum
CREATE TYPE "ContributionType" AS ENUM ('COMMIT', 'PR_OPENED', 'PR_MERGED', 'ISSUE_RESOLVED', 'PR_REVIEW', 'RELEASE', 'ACTIVE_DAY_BONUS');

-- CreateEnum
CREATE TYPE "ContributionSource" AS ENUM ('GITHUB_EVENT', 'GITHUB_CALENDAR', 'DEMO');

-- CreateEnum
CREATE TYPE "ContributionGranularity" AS ENUM ('ITEM', 'AGGREGATE_REPO_DAY', 'AGGREGATE_DAY');

-- CreateEnum
CREATE TYPE "BuildingCategory" AS ENUM ('SPECIAL', 'RESIDENTIAL', 'TECHNOLOGY', 'INFRASTRUCTURE', 'COMMUNITY');

-- CreateEnum
CREATE TYPE "BuildingStatus" AS ENUM ('CONSTRUCTING', 'ACTIVE');

-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "SyncTrigger" AS ENUM ('MANUAL', 'SCHEDULED');

-- CreateEnum
CREATE TYPE "LedgerEntryKind" AS ENUM ('BUILD', 'UPGRADE', 'DEMOLISH_REFUND', 'EXPAND', 'CONTRIBUTION_REWARD', 'LEVEL_REWARD', 'STARTER_GRANT', 'TREASURY_TRANSFER_OUT', 'TREASURY_TRANSFER_IN');

-- CreateEnum
CREATE TYPE "GitHubLinkStatus" AS ENUM ('OK', 'REAUTH_REQUIRED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "avatarUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "csrfSecret" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "userAgent" TEXT,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthFlow" (
    "id" TEXT NOT NULL,
    "stateHash" TEXT NOT NULL,
    "codeVerifier" TEXT NOT NULL,
    "returnTo" TEXT NOT NULL,
    "linkUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuthFlow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GitHubAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "githubUserId" BIGINT NOT NULL,
    "login" TEXT NOT NULL,
    "status" "GitHubLinkStatus" NOT NULL DEFAULT 'OK',
    "encryptedAccessToken" TEXT,
    "encryptedRefreshToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "encryptionKeyVersion" INTEGER NOT NULL DEFAULT 1,
    "grantedScopes" TEXT[],
    "eventsEtag" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GitHubAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClaimTombstone" (
    "hash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClaimTombstone_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "City" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 1,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "unlockedGridSize" INTEGER NOT NULL DEFAULT 12,
    "maxGridSize" INTEGER NOT NULL DEFAULT 16,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "rulesVersion" TEXT NOT NULL,
    "seed" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "City_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CityTile" (
    "cityId" TEXT NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "terrain" TEXT NOT NULL,
    "decor" TEXT,

    CONSTRAINT "CityTile_pkey" PRIMARY KEY ("cityId","x","y")
);

-- CreateTable
CREATE TABLE "CityTechnology" (
    "cityId" TEXT NOT NULL,
    "techId" TEXT NOT NULL,
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CityTechnology_pkey" PRIMARY KEY ("cityId","techId")
);

-- CreateTable
CREATE TABLE "BuildingDefinition" (
    "id" TEXT NOT NULL,
    "rulesVersion" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "BuildingCategory" NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "maxLevel" INTEGER NOT NULL,
    "unlockLevel" INTEGER NOT NULL,
    "buildMillis" INTEGER NOT NULL,
    "configJson" JSONB NOT NULL,

    CONSTRAINT "BuildingDefinition_pkey" PRIMARY KEY ("id","rulesVersion")
);

-- CreateTable
CREATE TABLE "PlacedBuilding" (
    "id" TEXT NOT NULL,
    "cityId" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "definitionVersion" TEXT NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 1,
    "rotation" INTEGER NOT NULL DEFAULT 0,
    "status" "BuildingStatus" NOT NULL DEFAULT 'CONSTRUCTING',
    "buildStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "buildEndsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlacedBuilding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuildingCell" (
    "cityId" TEXT NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "buildingId" TEXT NOT NULL,

    CONSTRAINT "BuildingCell_pkey" PRIMARY KEY ("cityId","x","y")
);

-- CreateTable
CREATE TABLE "ResourceBalance" (
    "cityId" TEXT NOT NULL,
    "resource" "ResourceType" NOT NULL,
    "amount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ResourceBalance_pkey" PRIMARY KEY ("cityId","resource")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL,
    "cityId" TEXT NOT NULL,
    "kind" "LedgerEntryKind" NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "cityRevision" INTEGER NOT NULL,
    "transferId" TEXT,
    "eventId" TEXT,
    "rewardedUnits" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerLine" (
    "entryId" TEXT NOT NULL,
    "resource" "ResourceType" NOT NULL,
    "delta" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,

    CONSTRAINT "LedgerLine_pkey" PRIMARY KEY ("entryId","resource")
);

-- CreateTable
CREATE TABLE "CommandRecord" (
    "cityId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "responseJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommandRecord_pkey" PRIMARY KEY ("cityId","idempotencyKey")
);

-- CreateTable
CREATE TABLE "ContributionSync" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "trigger" "SyncTrigger" NOT NULL,
    "status" "SyncStatus" NOT NULL DEFAULT 'QUEUED',
    "windowFrom" TIMESTAMP(3) NOT NULL,
    "windowTo" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseOwner" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "observed" INTEGER NOT NULL DEFAULT 0,
    "rewardedUnits" INTEGER NOT NULL DEFAULT 0,
    "duplicateUnits" INTEGER NOT NULL DEFAULT 0,
    "cappedUnits" INTEGER NOT NULL DEFAULT 0,
    "rewardedJson" JSONB,
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "rateLimitRemaining" INTEGER,
    "rateLimitResetAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ContributionSync_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContributionEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "githubUserId" BIGINT NOT NULL,
    "claimKey" TEXT NOT NULL,
    "source" "ContributionSource" NOT NULL,
    "granularity" "ContributionGranularity" NOT NULL,
    "type" "ContributionType" NOT NULL,
    "dayKey" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "repositoryId" BIGINT,
    "repositoryName" TEXT,
    "summary" TEXT NOT NULL,
    "observedQuantity" INTEGER NOT NULL,
    "consumedQuantity" INTEGER NOT NULL DEFAULT 0,
    "rewardedUnits" INTEGER NOT NULL DEFAULT 0,
    "cappedUnits" INTEGER NOT NULL DEFAULT 0,
    "firstSeenSyncId" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContributionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyContributionUsage" (
    "userId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "type" "ContributionType" NOT NULL,
    "units" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DailyContributionUsage_pkey" PRIMARY KEY ("userId","dayKey","type")
);

-- CreateTable
CREATE TABLE "Achievement" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "targetValue" INTEGER NOT NULL,

    CONSTRAINT "Achievement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserAchievement" (
    "userId" TEXT NOT NULL,
    "achievementId" TEXT NOT NULL,
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserAchievement_pkey" PRIMARY KEY ("userId","achievementId")
);

-- CreateTable
CREATE TABLE "XpAward" (
    "cityId" TEXT NOT NULL,
    "awardKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "XpAward_pkey" PRIMARY KEY ("cityId","awardKey")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AuthFlow_stateHash_key" ON "AuthFlow"("stateHash");

-- CreateIndex
CREATE INDEX "AuthFlow_expiresAt_idx" ON "AuthFlow"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "GitHubAccount_userId_key" ON "GitHubAccount"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "GitHubAccount_githubUserId_key" ON "GitHubAccount"("githubUserId");

-- CreateIndex
CREATE UNIQUE INDEX "City_slug_key" ON "City"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "City_ownerId_key" ON "City"("ownerId");

-- CreateIndex
CREATE INDEX "PlacedBuilding_cityId_idx" ON "PlacedBuilding"("cityId");

-- CreateIndex
CREATE INDEX "PlacedBuilding_cityId_status_buildEndsAt_idx" ON "PlacedBuilding"("cityId", "status", "buildEndsAt");

-- CreateIndex
CREATE INDEX "BuildingCell_buildingId_idx" ON "BuildingCell"("buildingId");

-- CreateIndex
CREATE INDEX "LedgerEntry_cityId_createdAt_id_idx" ON "LedgerEntry"("cityId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "LedgerEntry_transferId_idx" ON "LedgerEntry"("transferId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_cityId_idempotencyKey_key" ON "LedgerEntry"("cityId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "CommandRecord_createdAt_idx" ON "CommandRecord"("createdAt");

-- CreateIndex
CREATE INDEX "ContributionSync_userId_createdAt_idx" ON "ContributionSync"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ContributionSync_status_nextRunAt_idx" ON "ContributionSync"("status", "nextRunAt");

-- CreateIndex
CREATE INDEX "ContributionEvent_userId_dayKey_type_idx" ON "ContributionEvent"("userId", "dayKey", "type");

-- CreateIndex
CREATE UNIQUE INDEX "ContributionEvent_githubUserId_claimKey_key" ON "ContributionEvent"("githubUserId", "claimKey");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubAccount" ADD CONSTRAINT "GitHubAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "City" ADD CONSTRAINT "City_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CityTile" ADD CONSTRAINT "CityTile_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CityTechnology" ADD CONSTRAINT "CityTechnology_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlacedBuilding" ADD CONSTRAINT "PlacedBuilding_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlacedBuilding" ADD CONSTRAINT "PlacedBuilding_definitionId_definitionVersion_fkey" FOREIGN KEY ("definitionId", "definitionVersion") REFERENCES "BuildingDefinition"("id", "rulesVersion") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuildingCell" ADD CONSTRAINT "BuildingCell_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuildingCell" ADD CONSTRAINT "BuildingCell_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "PlacedBuilding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceBalance" ADD CONSTRAINT "ResourceBalance_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "ContributionEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerLine" ADD CONSTRAINT "LedgerLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "LedgerEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommandRecord" ADD CONSTRAINT "CommandRecord_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionSync" ADD CONSTRAINT "ContributionSync_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionEvent" ADD CONSTRAINT "ContributionEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyContributionUsage" ADD CONSTRAINT "DailyContributionUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAchievement" ADD CONSTRAINT "UserAchievement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAchievement" ADD CONSTRAINT "UserAchievement_achievementId_fkey" FOREIGN KEY ("achievementId") REFERENCES "Achievement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "XpAward" ADD CONSTRAINT "XpAward_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- =====================================================================================
-- Hand-written invariants (Prisma's schema language cannot express these).
-- Source of truth for docs/backend/02-data-model.md invariants I1 to I12. Each one is the last
-- line of defence behind an application check; the application still rejects early with a typed
-- error. Locks: all statements run on freshly created, empty tables (no long locks).
-- =====================================================================================

-- I1, I2: no negative or overflowing balances, ever, whatever the application does.
ALTER TABLE "ResourceBalance"
  ADD CONSTRAINT resource_balance_non_negative CHECK ("amount" >= 0 AND "amount" <= 2000000000);

ALTER TABLE "LedgerLine"
  ADD CONSTRAINT ledger_line_delta_non_zero CHECK ("delta" <> 0),
  ADD CONSTRAINT ledger_line_balance_after_non_negative CHECK ("balanceAfter" >= 0 AND "balanceAfter" <= 2000000000);

ALTER TABLE "LedgerEntry"
  ADD CONSTRAINT ledger_entry_revision_non_negative CHECK ("cityRevision" >= 0),
  ADD CONSTRAINT ledger_entry_units_non_negative CHECK ("rewardedUnits" IS NULL OR "rewardedUnits" >= 0),
  -- A transfer leg carries a transferId; nothing else does.
  ADD CONSTRAINT ledger_entry_transfer_id CHECK (
    ("kind" IN ('TREASURY_TRANSFER_OUT', 'TREASURY_TRANSFER_IN')) = ("transferId" IS NOT NULL)
  );

-- I12 and bounds on city and building state.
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

ALTER TABLE "CommandRecord"
  ADD CONSTRAINT command_record_status CHECK ("status" BETWEEN 200 AND 599);

-- I7, I8: contribution event shape. UNIQUE (githubUserId, claimKey) is created by Prisma above.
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

-- I9
ALTER TABLE "DailyContributionUsage"
  ADD CONSTRAINT usage_units_non_negative CHECK ("units" >= 0);

-- I10: at most one active sync per user (coalesces concurrent requests and schedulers).
CREATE UNIQUE INDEX contribution_sync_one_active_per_user
  ON "ContributionSync" ("userId")
  WHERE "status" IN ('QUEUED', 'RUNNING');

CREATE INDEX session_live_idx ON "Session" ("userId") WHERE "revokedAt" IS NULL;

-- I4: the ledger is append-only. DELETE and TRUNCATE are allowed only inside an account-deletion
-- transaction that runs `SET LOCAL commitopia.allow_ledger_delete = 'on'`.
CREATE OR REPLACE FUNCTION commitopia_ledger_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'ledger rows are immutable (%.%)', TG_TABLE_NAME, TG_OP USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF coalesce(current_setting('commitopia.allow_ledger_delete', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'ledger rows may only be deleted by account deletion' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'TRUNCATE' THEN
    RETURN NULL;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entry_guard BEFORE UPDATE OR DELETE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION commitopia_ledger_guard();
CREATE TRIGGER ledger_line_guard BEFORE UPDATE OR DELETE ON "LedgerLine"
  FOR EACH ROW EXECUTE FUNCTION commitopia_ledger_guard();
CREATE TRIGGER ledger_entry_truncate_guard BEFORE TRUNCATE ON "LedgerEntry"
  FOR EACH STATEMENT EXECUTE FUNCTION commitopia_ledger_guard();
CREATE TRIGGER ledger_line_truncate_guard BEFORE TRUNCATE ON "LedgerLine"
  FOR EACH STATEMENT EXECUTE FUNCTION commitopia_ledger_guard();

-- I3: reconciliation view. Must return zero rows. Used by tests and the nightly integrity check.
CREATE OR REPLACE VIEW commitopia_ledger_drift AS
SELECT b."cityId", b."resource", b."amount" AS balance, coalesce(s.total, 0) AS ledger_total
FROM "ResourceBalance" b
LEFT JOIN (
  SELECT e."cityId", l."resource", sum(l."delta")::bigint AS total
  FROM "LedgerLine" l JOIN "LedgerEntry" e ON e."id" = l."entryId"
  GROUP BY e."cityId", l."resource"
) s ON s."cityId" = b."cityId" AND s."resource" = b."resource"
WHERE b."amount"::bigint <> coalesce(s.total, 0);

-- Treasury transfers are zero-sum: for every transferId and resource, the legs add up to 0.
-- Must return zero rows.
CREATE OR REPLACE VIEW commitopia_transfer_imbalance AS
SELECT e."transferId", l."resource", sum(l."delta")::bigint AS net
FROM "LedgerEntry" e JOIN "LedgerLine" l ON l."entryId" = e."id"
WHERE e."transferId" IS NOT NULL
GROUP BY e."transferId", l."resource"
HAVING sum(l."delta") <> 0;

-- Exactly one OUT and one IN leg per treasury transfer, even under concurrent retries.
CREATE UNIQUE INDEX ledger_transfer_leg_unique ON "LedgerEntry" ("transferId", "kind") WHERE "transferId" IS NOT NULL;
