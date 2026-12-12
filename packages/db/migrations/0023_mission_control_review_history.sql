CREATE TABLE "mission_control_pilot"."review_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"actor_id" text NOT NULL,
	"operation_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"snapshot_id" text NOT NULL,
	"submitted" boolean NOT NULL,
	"manifest" jsonb NOT NULL,
	"items" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pilot_history_revision" UNIQUE("batch_id","revision"),
	CONSTRAINT "pilot_history_operation" UNIQUE("actor_id","operation_id"),
	CONSTRAINT "pilot_history_positive_revision" CHECK ("mission_control_pilot"."review_history"."revision" > 0),
	CONSTRAINT "pilot_history_snapshot" CHECK ("mission_control_pilot"."review_history"."snapshot_id" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "pilot_history_complete" CHECK (jsonb_typeof("mission_control_pilot"."review_history"."manifest") = 'array' and jsonb_typeof("mission_control_pilot"."review_history"."items") = 'array' and jsonb_array_length("mission_control_pilot"."review_history"."manifest") between 1 and 100 and jsonb_array_length("mission_control_pilot"."review_history"."items") = jsonb_array_length("mission_control_pilot"."review_history"."manifest"))
);
--> statement-breakpoint
ALTER TABLE "mission_control_pilot"."review_history" ADD CONSTRAINT "review_history_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "mission_control_pilot"."batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_control_pilot"."review_history" ADD CONSTRAINT "review_history_actor_id_accounts_id_fk" FOREIGN KEY ("actor_id") REFERENCES "mission_control_pilot"."accounts"("id") ON DELETE no action ON UPDATE no action;