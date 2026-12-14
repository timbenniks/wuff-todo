import { check, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "../../platform/schema";

const time = (name: string) => timestamp(name, { withTimezone: true });

// One personal Google connection per Wuff user. Credentials are sealed with
// GOOGLE_TOKEN_SECRET and never leave the domain layer.
export const missionGoogleAccounts = pgTable(
  "wuff_mission_google_accounts",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    googleSubject: text("google_subject").notNull(),
    email: text("email").notNull(),
    scopes: text("scopes").array().notNull(),
    credentials: text("credentials").notNull(),
    expiresAt: time("expires_at").notNull(),
    status: text("status").notNull().default("active"),
    connectedAt: time("connected_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "wuff_mission_google_accounts_status",
      sql`${t.status} in ('active','needs_reconnect')`,
    ),
  ],
);

// One-time PKCE state, stored hashed, valid for ten minutes.
export const missionGoogleAuthStates = pgTable(
  "wuff_mission_google_auth_states",
  {
    hash: text("hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    verifier: text("verifier").notNull(),
    expiresAt: time("expires_at").notNull(),
  },
  (t) => [index().on(t.expiresAt)],
);
