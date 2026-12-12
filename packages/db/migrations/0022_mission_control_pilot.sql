CREATE SCHEMA "mission_control_pilot";
--> statement-breakpoint
CREATE TABLE "mission_control_pilot"."accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mission_control_pilot"."batch_items" (
	"batch_id" uuid NOT NULL,
	"artwork_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "batch_items_batch_id_artwork_id_pk" PRIMARY KEY("batch_id","artwork_id"),
	CONSTRAINT "pilot_batch_position_key" UNIQUE("batch_id","position")
);
--> statement-breakpoint
CREATE TABLE "mission_control_pilot"."batches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"title" text NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mission_control_pilot"."export_jobs" (
	"approval_id" text PRIMARY KEY NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"lease_id" uuid,
	"lease_until" timestamp with time zone,
	"failure_code" text,
	"manifest" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pilot_export_state_valid" CHECK ("mission_control_pilot"."export_jobs"."state" in ('queued', 'running', 'verified', 'failed', 'cancelled')),
	CONSTRAINT "pilot_export_lease_valid" CHECK (("mission_control_pilot"."export_jobs"."state" = 'running' AND "mission_control_pilot"."export_jobs"."lease_id" IS NOT NULL AND "mission_control_pilot"."export_jobs"."lease_until" IS NOT NULL)
    OR ("mission_control_pilot"."export_jobs"."state" <> 'running' AND "mission_control_pilot"."export_jobs"."lease_id" IS NULL AND "mission_control_pilot"."export_jobs"."lease_until" IS NULL)),
	CONSTRAINT "pilot_export_manifest_valid" CHECK (("mission_control_pilot"."export_jobs"."state" = 'verified') = ("mission_control_pilot"."export_jobs"."manifest" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "mission_control_pilot"."export_outbox" (
	"approval_id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "mission_control_pilot"."review_decisions" (
	"batch_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"batch_revision" integer NOT NULL,
	"actor_id" text NOT NULL,
	"operation_id" uuid NOT NULL,
	"verdict" text NOT NULL,
	"approval_id" text,
	"instructions" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_decisions_batch_id_version_id_batch_revision_pk" PRIMARY KEY("batch_id","version_id","batch_revision"),
	CONSTRAINT "review_decisions_approval_id_unique" UNIQUE("approval_id"),
	CONSTRAINT "pilot_review_decision_valid" CHECK (
    ("mission_control_pilot"."review_decisions"."verdict" = 'approved' AND "mission_control_pilot"."review_decisions"."approval_id" IS NOT NULL AND "mission_control_pilot"."review_decisions"."approval_id" ~ '^[0-9a-f]{64}$' AND "mission_control_pilot"."review_decisions"."instructions" IS NULL)
    OR ("mission_control_pilot"."review_decisions"."verdict" = 'needs_revision' AND "mission_control_pilot"."review_decisions"."approval_id" IS NULL AND "mission_control_pilot"."review_decisions"."instructions" IS NOT NULL AND length(trim("mission_control_pilot"."review_decisions"."instructions")) BETWEEN 1 AND 4000))
);
--> statement-breakpoint
CREATE TABLE "mission_control_pilot"."review_receipts" (
	"actor_id" text NOT NULL,
	"operation_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_receipts_actor_id_operation_id_pk" PRIMARY KEY("actor_id","operation_id")
);
--> statement-breakpoint
CREATE TABLE "mission_control_pilot"."artwork_versions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"batch_id" uuid NOT NULL,
	"artwork_id" uuid NOT NULL,
	"title" text NOT NULL,
	"source_path" text NOT NULL,
	"source_digest" text NOT NULL,
	"recipe" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pilot_version_artwork_key" UNIQUE("batch_id","artwork_id","id"),
	CONSTRAINT "pilot_version_batch_key" UNIQUE("batch_id","id"),
	CONSTRAINT "pilot_source_digest" CHECK ("mission_control_pilot"."artwork_versions"."source_digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "mission_control_pilot"."batch_items" ADD CONSTRAINT "batch_items_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "mission_control_pilot"."batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_control_pilot"."batch_items" ADD CONSTRAINT "pilot_batch_item_version_fk" FOREIGN KEY ("batch_id","artwork_id","version_id") REFERENCES "mission_control_pilot"."artwork_versions"("batch_id","artwork_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_control_pilot"."batches" ADD CONSTRAINT "batches_owner_id_accounts_id_fk" FOREIGN KEY ("owner_id") REFERENCES "mission_control_pilot"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_control_pilot"."export_jobs" ADD CONSTRAINT "export_jobs_approval_id_review_decisions_approval_id_fk" FOREIGN KEY ("approval_id") REFERENCES "mission_control_pilot"."review_decisions"("approval_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_control_pilot"."export_outbox" ADD CONSTRAINT "export_outbox_approval_id_export_jobs_approval_id_fk" FOREIGN KEY ("approval_id") REFERENCES "mission_control_pilot"."export_jobs"("approval_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_control_pilot"."review_decisions" ADD CONSTRAINT "review_decisions_actor_id_accounts_id_fk" FOREIGN KEY ("actor_id") REFERENCES "mission_control_pilot"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_control_pilot"."review_decisions" ADD CONSTRAINT "pilot_review_version_fk" FOREIGN KEY ("batch_id","version_id") REFERENCES "mission_control_pilot"."artwork_versions"("batch_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_control_pilot"."review_receipts" ADD CONSTRAINT "review_receipts_actor_id_accounts_id_fk" FOREIGN KEY ("actor_id") REFERENCES "mission_control_pilot"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_control_pilot"."artwork_versions" ADD CONSTRAINT "artwork_versions_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "mission_control_pilot"."batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pilot_export_outbox_pending_idx" ON "mission_control_pilot"."export_outbox" USING btree ("created_at") WHERE "mission_control_pilot"."export_outbox"."dispatched_at" IS NULL;