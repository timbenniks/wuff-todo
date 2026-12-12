import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { ExportRecipe } from "@wuff/contracts/modules/mission-control/pilot";

export const missionPilot = pgSchema("mission_control_pilot");
const time = (name: string) =>
  timestamp(name, { withTimezone: true }).notNull().defaultNow();

export const pilotAccounts = missionPilot.table("accounts", {
  id: text("id").primaryKey(),
  enabled: boolean("enabled").notNull().default(true),
});

export const pilotBatches = missionPilot.table("batches", {
  id: uuid("id").primaryKey(),
  ownerId: text("owner_id")
    .notNull()
    .references(() => pilotAccounts.id),
  title: text("title").notNull(),
  revision: integer("revision").notNull().default(0),
});

export const pilotVersions = missionPilot.table(
  "artwork_versions",
  {
    id: uuid("id").primaryKey(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => pilotBatches.id),
    artworkId: uuid("artwork_id").notNull(),
    title: text("title").notNull(),
    sourcePath: text("source_path").notNull(),
    sourceDigest: text("source_digest").notNull(),
    recipe: jsonb("recipe").$type<ExportRecipe>().notNull(),
    createdAt: time("created_at"),
  },
  (t) => [
    unique("pilot_version_artwork_key").on(t.batchId, t.artworkId, t.id),
    unique("pilot_version_batch_key").on(t.batchId, t.id),
    check("pilot_source_digest", sql`${t.sourceDigest} ~ '^[0-9a-f]{64}$'`),
  ],
);

export const pilotBatchItems = missionPilot.table(
  "batch_items",
  {
    batchId: uuid("batch_id")
      .notNull()
      .references(() => pilotBatches.id),
    artworkId: uuid("artwork_id").notNull(),
    versionId: uuid("version_id").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.batchId, t.artworkId] }),
    unique("pilot_batch_position_key").on(t.batchId, t.position),
    foreignKey({
      name: "pilot_batch_item_version_fk",
      columns: [t.batchId, t.artworkId, t.versionId],
      foreignColumns: [
        pilotVersions.batchId,
        pilotVersions.artworkId,
        pilotVersions.id,
      ],
    }),
  ],
);

export const pilotReviewDecisions = missionPilot.table(
  "review_decisions",
  {
    batchId: uuid("batch_id").notNull(),
    versionId: uuid("version_id").notNull(),
    batchRevision: integer("batch_revision").notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => pilotAccounts.id),
    operationId: uuid("operation_id").notNull(),
    verdict: text("verdict").$type<"approved" | "needs_revision">().notNull(),
    approvalId: text("approval_id").unique(),
    instructions: text("instructions"),
    createdAt: time("created_at"),
  },
  (t) => [
    primaryKey({ columns: [t.batchId, t.versionId, t.batchRevision] }),
    foreignKey({
      name: "pilot_review_version_fk",
      columns: [t.batchId, t.versionId],
      foreignColumns: [pilotVersions.batchId, pilotVersions.id],
    }),
    check(
      "pilot_review_decision_valid",
      sql`
    (${t.verdict} = 'approved' AND ${t.approvalId} IS NOT NULL AND ${t.approvalId} ~ '^[0-9a-f]{64}$' AND ${t.instructions} IS NULL)
    OR (${t.verdict} = 'needs_revision' AND ${t.approvalId} IS NULL AND ${t.instructions} IS NOT NULL AND length(trim(${t.instructions})) BETWEEN 1 AND 4000)`,
    ),
  ],
);

export const pilotExportJobs = missionPilot.table(
  "export_jobs",
  {
    approvalId: text("approval_id")
      .primaryKey()
      .references(() => pilotReviewDecisions.approvalId),
    state: text("state")
      .$type<"queued" | "running" | "verified" | "failed" | "cancelled">()
      .notNull()
      .default("queued"),
    attempt: integer("attempt").notNull().default(0),
    leaseId: uuid("lease_id"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    failureCode: text("failure_code"),
    manifest: jsonb("manifest"),
    createdAt: time("created_at"),
    updatedAt: time("updated_at"),
  },
  (t) => [
    check(
      "pilot_export_state_valid",
      sql`${t.state} in ('queued', 'running', 'verified', 'failed', 'cancelled')`,
    ),
    check(
      "pilot_export_lease_valid",
      sql`(${t.state} = 'running' AND ${t.leaseId} IS NOT NULL AND ${t.leaseUntil} IS NOT NULL)
    OR (${t.state} <> 'running' AND ${t.leaseId} IS NULL AND ${t.leaseUntil} IS NULL)`,
    ),
    check(
      "pilot_export_manifest_valid",
      sql`(${t.state} = 'verified') = (${t.manifest} IS NOT NULL)`,
    ),
  ],
);

export const pilotExportOutbox = missionPilot.table(
  "export_outbox",
  {
    approvalId: text("approval_id")
      .primaryKey()
      .references(() => pilotExportJobs.approvalId),
    createdAt: time("created_at"),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
  },
  (t) => [
    index("pilot_export_outbox_pending_idx")
      .on(t.createdAt)
      .where(sql`${t.dispatchedAt} IS NULL`),
  ],
);

export const pilotReviewReceipts = missionPilot.table(
  "review_receipts",
  {
    actorId: text("actor_id")
      .notNull()
      .references(() => pilotAccounts.id),
    operationId: uuid("operation_id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    result: jsonb("result").notNull(),
    createdAt: time("created_at"),
  },
  (t) => [primaryKey({ columns: [t.actorId, t.operationId] })],
);

// Append-only evidence for browser drafts and final owner confirmation.
// The immutable snapshot holds ordered version IDs, digests and feedback.
// One submitted record can be retrieved as a grouped revision request.
export const pilotReviewHistory = missionPilot.table(
  "review_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => pilotBatches.id),
    actorId: text("actor_id")
      .notNull()
      .references(() => pilotAccounts.id),
    operationId: uuid("operation_id").notNull(),
    revision: integer("revision").notNull(),
    snapshotId: text("snapshot_id").notNull(),
    submitted: boolean("submitted").notNull(),
    manifest: jsonb("manifest").notNull(),
    items: jsonb("items").notNull(),
    createdAt: time("created_at"),
  },
  (t) => [
    unique("pilot_history_revision").on(t.batchId, t.revision),
    unique("pilot_history_operation").on(t.actorId, t.operationId),
    check("pilot_history_positive_revision", sql`${t.revision} > 0`),
    check("pilot_history_snapshot", sql`${t.snapshotId} ~ '^[0-9a-f]{64}$'`),
    check(
      "pilot_history_complete",
      sql`jsonb_typeof(${t.manifest}) = 'array' and jsonb_typeof(${t.items}) = 'array' and jsonb_array_length(${t.manifest}) between 1 and 100 and jsonb_array_length(${t.items}) = jsonb_array_length(${t.manifest})`,
    ),
  ],
);
