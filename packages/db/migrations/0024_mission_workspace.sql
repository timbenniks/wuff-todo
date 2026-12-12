CREATE TABLE "wuff_mission_approved_artwork" (
	"collection_id" uuid NOT NULL,
	"version_id" text NOT NULL,
	"title" text NOT NULL,
	"version" text NOT NULL,
	"backed_up" boolean NOT NULL,
	"export_checked" boolean NOT NULL,
	"phone_checked" boolean NOT NULL,
	CONSTRAINT "wuff_mission_approved_artwork_collection_id_version_id_pk" PRIMARY KEY("collection_id","version_id"),
	CONSTRAINT "wuff_mission_approved_artwork_collection_id_title_unique" UNIQUE("collection_id","title")
);
--> statement-breakpoint
CREATE TABLE "wuff_mission_collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"digest" text NOT NULL,
	"name" text NOT NULL,
	"verified_on" date NOT NULL,
	"target" integer,
	"stage" text,
	"cover" text,
	"links" jsonb NOT NULL,
	CONSTRAINT "wuff_mission_collections_digest_unique" UNIQUE("digest"),
	CONSTRAINT "wuff_mission_collections_owner_id_name_verified_on_unique" UNIQUE("owner_id","name","verified_on")
);
--> statement-breakpoint
CREATE TABLE "wuff_mission_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"list_id" uuid,
	"collection_id" uuid,
	"version" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wuff_mission_approved_artwork" ADD CONSTRAINT "wuff_mission_approved_artwork_collection_id_wuff_mission_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."wuff_mission_collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wuff_mission_collections" ADD CONSTRAINT "wuff_mission_collections_owner_id_wuff_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."wuff_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wuff_mission_settings" ADD CONSTRAINT "wuff_mission_settings_user_id_wuff_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."wuff_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wuff_mission_settings" ADD CONSTRAINT "wuff_mission_settings_list_id_wuff_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."wuff_lists"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wuff_mission_settings" ADD CONSTRAINT "wuff_mission_settings_collection_id_wuff_mission_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."wuff_mission_collections"("id") ON DELETE set null ON UPDATE no action;