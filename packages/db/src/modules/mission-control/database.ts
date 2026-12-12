import { Pool, type PoolClient } from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { AppError } from "@wuff/contracts";

export type PilotPool = Pick<Pool, "connect">;
export type PilotClient = Pick<PoolClient, "query">;

let pool: Pool | undefined;

export function missionPilotPool(): PilotPool {
  if (pool) return pool;
  const raw = process.env.MISSION_CONTROL_DATABASE_URL;
  const url = raw && new URL(raw);
  if (
    !url ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname.endsWith(".neon.tech") ||
    url.username !== "mission_control_pilot_runtime"
  ) {
    throw new AppError(
      "pilot_database_unavailable",
      "Configure the dedicated Mission Control database role.",
      503,
    );
  }
  url.searchParams.set("sslmode", "verify-full");
  pool = new Pool({
    connectionString: url.href,
    max: 3,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 5000,
  });
  if (process.env.VERCEL) attachDatabasePool(pool);
  return pool;
}

export async function assertPilotDatabaseIsolation(client: PilotClient) {
  const { rows } = await client.query<{ isolated: boolean }>(`
    SELECT current_user = 'mission_control_pilot_runtime'
      AND session_user = current_user
      AND has_schema_privilege(current_user, 'mission_control_pilot', 'USAGE')
      AND NOT has_schema_privilege(current_user, 'mission_control_pilot', 'CREATE')
      AND NOT has_database_privilege(current_user, current_database(), 'CREATE')
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_roles
        WHERE pg_has_role(current_user, oid, 'MEMBER')
          AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication)
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_namespace n
        WHERE n.nspname <> 'mission_control_pilot'
          AND n.nspname <> 'information_schema' AND left(n.nspname, 3) <> 'pg_'
          AND has_schema_privilege(current_user, n.oid, 'CREATE')
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname <> 'mission_control_pilot'
          AND n.nspname <> 'information_schema' AND left(n.nspname, 3) <> 'pg_'
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND (
            has_table_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
            OR has_any_column_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE')
          )
      ) AS isolated
  `);
  if (!rows[0]?.isolated) {
    throw new AppError(
      "pilot_database_unavailable",
      "The Mission Control database role is not isolated.",
      503,
    );
  }
}

export async function inPilotTransaction<T>(
  pool: PilotPool,
  run: (client: PilotClient) => Promise<T>,
) {
  const client = await pool.connect();
  let releaseError: Error | undefined;
  try {
    await client.query("BEGIN");
    await assertPilotDatabaseIsolation(client);
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      releaseError =
        rollbackError instanceof Error
          ? rollbackError
          : new Error("Pilot database rollback failed.");
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}
