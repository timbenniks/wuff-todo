import {
  pgTable,
  text,
  integer,
  uuid,
  date,
  boolean,
  primaryKey,
  unique,
  jsonb,
} from "drizzle-orm/pg-core";
import { users } from "../../platform/schema";
import { lists } from "../todo/schema";

// Immutable dated imports. Original files stay in the private store.
export const missionCollections = pgTable(
  "wuff_mission_collections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    digest: text("digest").notNull().unique(),
    name: text("name").notNull(),
    date: date("verified_on").notNull(),
    total: integer("target"),
    stage: text("stage"),
    cover: text("cover"),
    links: jsonb("links").notNull().$type<{ label: string; href: string }[]>(),
  },
  (t) => [unique().on(t.ownerId, t.name, t.date)],
);
export const missionArtwork = pgTable(
  "wuff_mission_approved_artwork",
  {
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => missionCollections.id, { onDelete: "cascade" }),
    versionId: text("version_id").notNull(),
    title: text("title").notNull(),
    version: text("version").notNull(),
    backedUp: boolean("backed_up").notNull(),
    exportChecked: boolean("export_checked").notNull(),
    phoneChecked: boolean("phone_checked").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collectionId, t.versionId] }),
    unique().on(t.collectionId, t.title),
  ],
);
export const missionSettings = pgTable("wuff_mission_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  listId: uuid("list_id").references(() => lists.id, { onDelete: "set null" }),
  collectionId: uuid("collection_id").references(() => missionCollections.id, {
    onDelete: "set null",
  }),
  version: integer("version").notNull(),
});
