import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";
config({ path: ".env.local", quiet: true });
export default defineConfig({
  dialect: "postgresql",
  schema: [
    "./packages/db/src/schema.ts",
    "./packages/db/src/modules/mission-control/schema.ts",
  ],
  out: "./packages/db/migrations",
  dbCredentials: { url: process.env.DATABASE_URL_UNPOOLED! },
});
