import { PrismaClient } from '@prisma/client'
import {
  classifySite,
  WEBSITE_CATEGORIES,
  LEGACY_MAIN_TO_WEBSITE,
} from './site-taxonomy'
import { normKey, CMS_SALES_TEAM } from './cms-team'
import {
  TARGET_SEED_MARKER,
  TARGET_SEED_VERSION,
  TARGET_SEED_MONTH_KEY,
  TARGET_SEED_ROWS,
} from './targets-seed-data'

/**
 * Resolve the Postgres connection string.
 * Priority: process env DATABASE_URL (Vercel/CI) → .env file value (local dev).
 * The .env fallback matters because some sandbox shells export their own
 * DATABASE_URL (e.g. sqlite) that would otherwise override the project's.
 */
export function resolveDatabaseUrl(): string | undefined {
  const fromEnv = process.env.DATABASE_URL
  if (fromEnv && /^postgres(ql)?:\/\//.test(fromEnv)) return fromEnv
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs') as typeof import('fs')
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('path') as typeof import('path')
    const raw = fs.readFileSync(path.join(process.cwd(), '.env'), 'utf8')
    const m = raw.match(/^DATABASE_URL=(.+)$/m)
    if (m) {
      const v = m[1].trim().replace(/^"(.*)"$/, '$1')
      if (/^postgres(ql)?:\/\//.test(v)) return v
    }
  } catch {
    /* .env missing — fall back to whatever the env has */
  }
  return fromEnv
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
  schemaReady: Promise<void> | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    // full query logging is a dev-debugging aid; in production it only adds
    // per-query overhead (and log noise) to every request
    log: process.env.NODE_ENV === 'production' ? ['error'] : ['query'],
    datasourceUrl: resolveDatabaseUrl(),
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db

/**
 * One-time migration: rows saved before the current taxonomy carry either
 *   a) the old 8-sector main categories ("Ecommerce", "Home & Lifestyle Services"…)
 *      → mapped to the new 20 website categories; the business-name value in
 *      "subcategory" is kept as-is (business names did not change), or
 *   b) the pre-taxonomy labels ("Ecommerce Website", "Service-Based Business"…)
 *      → re-run the keyword classifier (the original sheet category text + URL
 *      are still stored, so nothing is lost).
 * Rows already classified with the current taxonomy are left untouched, so
 * manual/AI fixes survive and this is safe to call on every boot.
 */
async function migrateLegacySiteCategories(): Promise<void> {
  const rows = (await db.$queryRawUnsafe<Array<{
    id: string; platform: string; businessType: string; subcategory: string; category: string; url: string
  }>>(
    `SELECT "id", "platform", "businessType", "subcategory", "category", "url" FROM "CustomSite"`,
  )) as Array<{ id: string; platform: string; businessType: string; subcategory: string; category: string; url: string }>

  let migrated = 0
  for (const row of rows) {
    const mapped = LEGACY_MAIN_TO_WEBSITE[row.businessType]
    if (mapped) {
      const biz = row.subcategory?.trim() || 'General Business'
      if (mapped === row.businessType && biz === row.subcategory) continue
      await db.$executeRawUnsafe(
        `UPDATE "CustomSite" SET "businessType" = $1, "subcategory" = $2 WHERE "id" = $3`,
        mapped,
        biz,
        row.id,
      )
      migrated++
    } else if (!WEBSITE_CATEGORIES.includes(row.businessType)) {
      // pre-taxonomy label (or anything unexpected) → re-classify from scratch
      const cls = classifySite(row.platform, row.category || row.subcategory, row.url)
      await db.$executeRawUnsafe(
        `UPDATE "CustomSite" SET "businessType" = $1, "subcategory" = $2 WHERE "id" = $3`,
        cls.websiteCategory,
        cls.businessCategory,
        row.id,
      )
      migrated++
    }
  }

  // override rows: map the old sector names; unknown legacy values are cleared
  // ("" = no fix for this level) so the rule-based classification shines through
  const overrides = (await db.$queryRawUnsafe<Array<{ id: string; mainCategory: string }>>(
    `SELECT "id", "mainCategory" FROM "SiteOverride"`,
  )) as Array<{ id: string; mainCategory: string }>
  for (const ov of overrides) {
    if (WEBSITE_CATEGORIES.includes(ov.mainCategory)) continue
    const mapped = LEGACY_MAIN_TO_WEBSITE[ov.mainCategory] ?? ''
    await db.$executeRawUnsafe(`UPDATE "SiteOverride" SET "mainCategory" = $1 WHERE "id" = $2`, mapped, ov.id)
    migrated++
  }

  if (migrated) console.log(`migrated ${migrated} website rows to the current taxonomy`)
}

/**
 * Idempotently create the tables the app needs (CustomSite, Message).
 * Called by API routes before the first query so a freshly deployed
 * database (e.g. a new Neon project on Vercel) works with zero manual
 * migration steps. Safe to call on every request — it runs once per process.
 *
 * COLD-START NOTE: this block is ~35 sequential DDL round trips plus a
 * legacy-row migration scan. On serverless every new instance used to pay
 * that on its first request (multi-second roster loads). The bootstrap
 * marker below lets a booting instance verify the schema with ONE tiny
 * query and skip the whole block.
 */
/**
 * Bump whenever the DDL or the legacy migration below changes — instances
 * skip the block while the stored marker matches this string, so a forgotten
 * bump means new schema statements never run.
 */
const BOOTSTRAP_VERSION = 'bootstrap-2026-12-06'

/** Marker + version for the one-time CMS Sales Team seed (see ensureSchema). */
const CMS_TEAM_SEED_MARKER = 'cms-team:seed'
const CMS_TEAM_SEED_VERSION = 'v2-2026-12-06'

export function ensureSchema(): Promise<void> {
  if (!globalForPrisma.schemaReady) {
    globalForPrisma.schemaReady = (async () => {
      // fast path: one tiny query against the marker. If it matches, the
      // schema (and the legacy migration) is already in its current shape —
      // skip the entire DDL block. Missing table/version → full bootstrap.
      try {
        const rows = await db.$queryRawUnsafe<Array<{ value: string }>>(
          `SELECT "value" FROM "RosterMeta" WHERE "key" = 'schema:bootstrap'`,
        )
        if (rows?.[0]?.value === BOOTSTRAP_VERSION) return
      } catch {
        /* RosterMeta doesn't exist yet — run the full bootstrap below */
      }
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "CustomSite" (
        "id" TEXT PRIMARY KEY,
        "url" TEXT NOT NULL UNIQUE,
        "platform" TEXT NOT NULL,
        "businessType" TEXT NOT NULL,
        "subcategory" TEXT NOT NULL,
        "category" TEXT NOT NULL DEFAULT '',
        "labels" TEXT[] NOT NULL DEFAULT '{}',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await db.$executeRawUnsafe(`ALTER TABLE "CustomSite" ADD COLUMN IF NOT EXISTS "labels" TEXT[] NOT NULL DEFAULT '{}'`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "Message" (
        "id" TEXT PRIMARY KEY,
        "author" TEXT NOT NULL,
        "content" TEXT NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "Order" (
        "id" TEXT PRIMARY KEY,
        "origin" TEXT NOT NULL DEFAULT 'ui',
        "sheetId" TEXT NOT NULL DEFAULT '',
        "employee" TEXT NOT NULL,
        "department" TEXT NOT NULL DEFAULT '',
        "date" TEXT NOT NULL DEFAULT '',
        "source" TEXT NOT NULL DEFAULT '',
        "profile" TEXT NOT NULL DEFAULT '',
        "clientId" TEXT NOT NULL DEFAULT '',
        "orderNo" TEXT NOT NULL DEFAULT '',
        "service" TEXT NOT NULL DEFAULT 'Other',
        "status" TEXT NOT NULL DEFAULT 'WIP',
        "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "fresh" TEXT NOT NULL DEFAULT '',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await db.$executeRawUnsafe(`ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "origin" TEXT NOT NULL DEFAULT 'ui'`)
      await db.$executeRawUnsafe(`ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "sheetId" TEXT NOT NULL DEFAULT ''`)
      await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Order_date_idx" ON "Order" ("date")`)
      await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Order_employee_idx" ON "Order" ("employee")`)
      await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Order_origin_idx" ON "Order" ("origin")`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "SiteOverride" (
        "id" TEXT PRIMARY KEY,
        "url" TEXT NOT NULL UNIQUE,
        "mainCategory" TEXT NOT NULL DEFAULT '',
        "subCategory" TEXT NOT NULL DEFAULT '',
        "labels" TEXT[] NOT NULL DEFAULT '{}',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await db.$executeRawUnsafe(`ALTER TABLE "SiteOverride" ADD COLUMN IF NOT EXISTS "labels" TEXT[] NOT NULL DEFAULT '{}'`)
      await db.$executeRawUnsafe(`ALTER TABLE "SiteOverride" ADD COLUMN IF NOT EXISTS "platform" TEXT NOT NULL DEFAULT ''`)
      await db.$executeRawUnsafe(`ALTER TABLE "SiteOverride" ALTER COLUMN "mainCategory" SET DEFAULT ''`)
      await db.$executeRawUnsafe(`ALTER TABLE "SiteOverride" ALTER COLUMN "subCategory" SET DEFAULT ''`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "AdminAuth" (
        "id" TEXT PRIMARY KEY,
        "passwordHash" TEXT NOT NULL,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "AdminSession" (
        "id" TEXT PRIMARY KEY,
        "token" TEXT NOT NULL UNIQUE,
        "expiresAt" TIMESTAMP(3) NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "QuoteTemplate" (
        "id" TEXT PRIMARY KEY,
        "title" TEXT NOT NULL,
        "body" TEXT NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InstructionSheetItem" (
        "id" TEXT PRIMARY KEY,
        "section" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "link" TEXT NOT NULL DEFAULT '',
        "note" TEXT NOT NULL DEFAULT '',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "InstructionSheetItem_section_idx" ON "InstructionSheetItem" ("section")`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "HiddenSheetItem" (
        "id" TEXT PRIMARY KEY,
        "kind" TEXT NOT NULL,
        "key" TEXT NOT NULL UNIQUE,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "RosterShiftOverride" (
        "id" TEXT PRIMARY KEY,
        "stationKey" TEXT NOT NULL,
        "memberName" TEXT NOT NULL,
        "shift" TEXT NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await db.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "RosterShiftOverride_stationKey_memberName_key" ON "RosterShiftOverride" ("stationKey", "memberName")`)
      // Roster source-of-truth tables (station → members + profiles). The
      // roster sheet is no longer consulted; these are seeded once (see
      // src/lib/roster-data.ts) and managed from the dashboard afterwards.
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "RosterStation" (
        "id" TEXT PRIMARY KEY,
        "group" TEXT NOT NULL,
        "stationName" TEXT NOT NULL,
        "sortOrder" INTEGER NOT NULL DEFAULT 0,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await db.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "RosterStation_group_stationName_key" ON "RosterStation" ("group", "stationName")`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "RosterMember" (
        "id" TEXT PRIMARY KEY,
        "stationId" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "shift" TEXT NOT NULL DEFAULT '',
        "sortOrder" INTEGER NOT NULL DEFAULT 0,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "RosterMember_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "RosterStation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
      )`)
      await db.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "RosterMember_stationId_name_key" ON "RosterMember" ("stationId", "name")`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "RosterProfile" (
        "id" TEXT PRIMARY KEY,
        "stationId" TEXT NOT NULL,
        "profile" TEXT NOT NULL,
        "tag" TEXT NOT NULL DEFAULT '',
        "cms" TEXT NOT NULL DEFAULT '',
        "sortOrder" INTEGER NOT NULL DEFAULT 0,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "RosterProfile_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "RosterStation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
      )`)
      await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "RosterProfile_stationId_idx" ON "RosterProfile" ("stationId")`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "RosterMeta" (
        "key" TEXT PRIMARY KEY,
        "value" TEXT NOT NULL
      )`)
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "MemberListChange" (
        "id" TEXT PRIMARY KEY,
        "kind" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "nameKey" TEXT NOT NULL UNIQUE,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      // Admin-managed per-member targets (Members tab). A stored value beats
      // the sheet's CMS-table target; clearing the row falls back to the sheet.
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "MemberTarget" (
        "id" TEXT PRIMARY KEY,
        "name" TEXT NOT NULL,
        "nameKey" TEXT NOT NULL UNIQUE,
        "target" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "monthKey" TEXT NOT NULL DEFAULT '',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      // The CMS Sales Team roster — DB-backed so the manager can add/remove
      // members from the dashboard and everyone sees it within seconds.
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "CmsTeamMember" (
        "id" TEXT PRIMARY KEY,
        "name" TEXT NOT NULL,
        "nameKey" TEXT NOT NULL UNIQUE,
        "sortOrder" INTEGER NOT NULL DEFAULT 0,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      // The two members the manager removed before this table existed become
      // seeded rows, so they show up in the admin manage list and can be
      // restored from there if the decision ever changes.
      await db.$executeRawUnsafe(
        `INSERT INTO "MemberListChange" ("id", "kind", "name", "nameKey")
         VALUES ('mlc_seed_md_rifat_hossain', 'removed', 'Md Rifat Hossain', 'md rifat hossain'),
                ('mlc_seed_minal_mridha_nayan', 'removed', 'Minal Mridha Nayan', 'minal mridha nayan')
         ON CONFLICT ("nameKey") DO NOTHING`,
      )
      await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "MonthlySnapshot" (
        "id" TEXT PRIMARY KEY,
        "monthKey" TEXT NOT NULL UNIQUE,
        "monthLabel" TEXT NOT NULL DEFAULT '',
        "ordersCount" INTEGER NOT NULL DEFAULT 0,
        "totalSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "cmsSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "otherSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "crossSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "ordersJson" TEXT NOT NULL DEFAULT '[]',
        "targetsJson" TEXT NOT NULL DEFAULT '{}',
        "signature" TEXT NOT NULL DEFAULT '',
        "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await migrateLegacySiteCategories()
      await seedCmsTeamOnce()
      await seedMemberTargetsOnce()
      // remember the done-state so every future instance cold-boot verifies
      // the schema with the single marker query above instead of re-running
      // the whole DDL block
      await db.$executeRawUnsafe(
        `INSERT INTO "RosterMeta" ("key", "value") VALUES ('schema:bootstrap', $1)
         ON CONFLICT ("key") DO UPDATE SET "value" = $1`,
        BOOTSTRAP_VERSION,
      )
    })().catch((e) => {
      // allow a retry on the next request if bootstrap failed
      globalForPrisma.schemaReady = undefined
      throw e
    })
  }
  return globalForPrisma.schemaReady
}

/**
 * Seed the CMS Sales Team roster from the built-in list — ONCE, ever.
 * skipDuplicates keeps rows the admin already renamed/edited; because the
 * marker is written on completion a member the admin REMOVED from the team
 * never gets silently re-added by a later bootstrap.
 */
async function seedCmsTeamOnce(): Promise<void> {
  const rows = await db.$queryRawUnsafe<Array<{ value: string }>>(
    `SELECT "value" FROM "RosterMeta" WHERE "key" = $1`,
    CMS_TEAM_SEED_MARKER,
  )
  if (rows?.[0]?.value === CMS_TEAM_SEED_VERSION) return
  const existing = await db.cmsTeamMember.count()
  if (existing === 0) {
    await db.cmsTeamMember.createMany({
      data: CMS_SALES_TEAM.map((name, i) => ({ name, nameKey: normKey(name), sortOrder: i })),
      skipDuplicates: true,
    })
  }
  await db.$executeRawUnsafe(
    `INSERT INTO "RosterMeta" ("key", "value") VALUES ($1, $2)
     ON CONFLICT ("key") DO UPDATE SET "value" = $2`,
    CMS_TEAM_SEED_MARKER,
    CMS_TEAM_SEED_VERSION,
  )
}

/**
 * Seed the manager-provided December 2026 targets — ONCE, ever (marker
 * guarded, so admin edits/deletions from the dashboard always stick).
 */
async function seedMemberTargetsOnce(): Promise<void> {
  const rows = await db.$queryRawUnsafe<Array<{ value: string }>>(
    `SELECT "value" FROM "RosterMeta" WHERE "key" = $1`,
    TARGET_SEED_MARKER,
  )
  if (rows?.[0]?.value === TARGET_SEED_VERSION) return
  await db.memberTarget.createMany({
    data: TARGET_SEED_ROWS.map((r) => ({
      name: r.name,
      nameKey: normKey(r.name),
      target: r.target,
      monthKey: TARGET_SEED_MONTH_KEY,
    })),
    skipDuplicates: true,
  })
  await db.$executeRawUnsafe(
    `INSERT INTO "RosterMeta" ("key", "value") VALUES ($1, $2)
     ON CONFLICT ("key") DO UPDATE SET "value" = $2`,
    TARGET_SEED_MARKER,
    TARGET_SEED_VERSION,
  )
}
