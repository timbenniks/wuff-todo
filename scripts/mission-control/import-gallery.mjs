// Offline owner provisioning. Verification is the default and needs no credentials.
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  readSnowyCabinPilot,
  checklistTitle,
} from "../../apps/web/src/modules/mission-control/review-pilot.ts";
import {
  approvedGallery,
  ownerGallery,
} from "../../apps/web/src/modules/mission-control/approved-gallery.ts";
import { readApprovedGallery } from "../../packages/domain/src/modules/mission-control/blob-staging.ts";

const [source, prepared, mode, owner, ...extra] = process.argv.slice(2);
if (
  !source ||
  !prepared ||
  extra.length ||
  (mode !== undefined && (mode !== "--apply" || !owner?.trim()))
)
  throw Error(
    "Expected archive and prepared directories, optionally --apply and verified owner ID.",
  );
const root = await realpath(source);
const read = async (path) => JSON.parse(await readFile(path, "utf8"));
const evidence = await read(join(root, "../snowy-cabin.json"));
const catalog = await read(join(root, "mission-control-preview/artwork.json"));
const { collection } = await readSnowyCabinPilot(evidence, catalog, root);
const raw = await readFile(join(prepared, "private-config.json"), "utf8");
const config = JSON.parse(raw);
if (
  !/^[a-f0-9]{64}$/.test(config.digest) ||
  !isDeepStrictEqual(collection, config.collection)
)
  throw Error("Collection evidence mismatch.");
const bytes = await readFile(
  join(prepared, "mission-control/galleries", config.digest + ".json"),
);
const expected = catalog.map(({ title, version, versionId }) => ({
  title,
  version,
  versionId,
}));
if (
  createHash("sha256").update(bytes).digest("hex") !== config.digest ||
  !approvedGallery(JSON.parse(bytes.toString()), collection, expected)
)
  throw Error("Snapshot mismatch.");
const checks = new Map(
  evidence.rows.map((row) => [checklistTitle(row[0]), row]),
);
const items = expected.map((item) => {
  const row = checks.get(item.title);
  return {
    ...item,
    backedUp: true,
    exportChecked: row[2] === "Yes",
    phoneChecked: row[3] === "Yes",
  };
});
console.log(
  "Verified",
  items.length,
  "approved versions against the archive, private snapshot and checklist.",
);
if (!mode) console.log("Verification only. No database or storage access.");
else {
  const gallery = ownerGallery(owner, raw);
  if (!gallery)
    throw Error("Prepared owner must match the explicitly approved account.");
  const remote = await readApprovedGallery(
    {
      storeId: process.env.MISSION_CONTROL_BLOB_STORE_ID,
      oidcToken: process.env.VERCEL_OIDC_TOKEN,
    },
    gallery.digest,
  );
  if (!approvedGallery(remote, collection, expected))
    throw Error("Verify the uploaded private gallery first.");
  const { database, users, missionCollections, missionArtwork } =
    await import("../../packages/db/src/index.ts");
  const { eq } = await import("drizzle-orm");
  const { db, pool } = database();
  try {
    await db.transaction(async (tx) => {
      const [user] = await tx
        .select({ enabled: users.enabled })
        .from(users)
        .where(eq(users.id, owner))
        .for("share");
      if (!user?.enabled) throw Error("Enabled owner required.");
      const { name, date, total, stage, cover, links } = collection;
      const [saved] = await tx
        .insert(missionCollections)
        .values({
          ownerId: owner,
          name,
          date,
          total,
          stage,
          cover,
          links,
          digest: gallery.digest,
        })
        .onConflictDoNothing()
        .returning();
      if (!saved)
        throw Error("Import already exists or conflicts. No changes applied.");
      await tx
        .insert(missionArtwork)
        .values(items.map((item) => ({ ...item, collectionId: saved.id })));
    });
    console.log(
      "Imported. The owner can select this collection in Workspace settings.",
    );
  } catch {
    throw Error(
      "Import could not be confirmed. Verify owner and existing records before retrying.",
    );
  } finally {
    await pool.end();
  }
}
