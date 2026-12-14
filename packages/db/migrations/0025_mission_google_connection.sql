CREATE TABLE "wuff_mission_google_accounts" (
	"user_id" text PRIMARY KEY NOT NULL,
	"google_subject" text NOT NULL,
	"email" text NOT NULL,
	"scopes" text[] NOT NULL,
	"credentials" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wuff_mission_google_accounts_status" CHECK ("wuff_mission_google_accounts"."status" in ('active','needs_reconnect'))
);
--> statement-breakpoint
CREATE TABLE "wuff_mission_google_auth_states" (
	"hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"verifier" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wuff_mission_google_accounts" ADD CONSTRAINT "wuff_mission_google_accounts_user_id_wuff_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."wuff_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wuff_mission_google_auth_states" ADD CONSTRAINT "wuff_mission_google_auth_states_user_id_wuff_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."wuff_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wuff_mission_google_auth_states_expires_at_index" ON "wuff_mission_google_auth_states" USING btree ("expires_at");