import { eq, and } from "drizzle-orm";
import {
  database,
  missionSettings,
  missionCollections,
  missionArtwork,
  users,
} from "@wuff/db";
import { type Actor, AppError } from "@wuff/contracts";
import {
  updateMissionSettingsInput,
  type MissionSettings,
} from "@wuff/contracts/modules/mission-control/settings";
import {
  admission,
  requireScope,
  mutate,
  type Db,
  type Tx,
} from "../../platform/access";
import { checkListReference, listLists } from "../todo";

function authorize(actor: Actor) {
  requireScope(actor, "mission:read");
  requireScope(actor, "lists:read");
}
async function preferences(db: Db | Tx, actor: Actor) {
  const [row] = await db
    .select()
    .from(missionSettings)
    .where(eq(missionSettings.userId, actor.id));
  return row ?? { version: 0, listId: null, collectionId: null };
}
export function visibleSettings(
  row: Pick<MissionSettings, "version" | "listId" | "collectionId">,
  lists: MissionSettings["lists"],
  collections: MissionSettings["collections"],
): MissionSettings {
  const listUnavailable =
    row.listId !== null && !lists.some((l) => l.id === row.listId);
  return {
    version: row.version,
    listId: listUnavailable ? null : row.listId,
    listUnavailable,
    collectionId: collections.some((c) => c.id === row.collectionId)
      ? row.collectionId
      : null,
    lists,
    collections,
  };
}
export async function getMissionSettings(actor: Actor) {
  authorize(actor);
  const db = database().db;
  const lists = await listLists(actor);
  const [row, collections] = await Promise.all([
    preferences(db, actor),
    db
      .select({
        id: missionCollections.id,
        name: missionCollections.name,
        date: missionCollections.date,
      })
      .from(missionCollections)
      .where(eq(missionCollections.ownerId, actor.id))
      .orderBy(missionCollections.name, missionCollections.date),
  ]);
  return visibleSettings(
    row,
    lists.map(({ id, title }) => ({ id, title })),
    collections,
  );
}
export function nextVersion(current: number, expected: number) {
  if (current !== expected)
    throw new AppError(
      "conflict",
      "Your workspace changed. Reload settings before saving.",
      409,
    );
  return current + 1;
}
export async function updateMissionSettings(actor: Actor, data: unknown) {
  authorize(actor);
  requireScope(actor, "mission:manage");
  const input = updateMissionSettingsInput.parse(data);
  const operation = { ...input, kind: "mission_settings" };
  await mutate(actor, operation, async (tx) => {
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, actor.id))
      .for("no key update");
    const version = nextVersion(
      (await preferences(tx, actor)).version,
      input.version,
    );
    const { listId, collectionId } = input;
    if (listId) await checkListReference(tx, actor, listId);
    if (collectionId) {
      const [owned] = await tx
        .select({ id: missionCollections.id })
        .from(missionCollections)
        .where(
          and(
            eq(missionCollections.ownerId, actor.id),
            eq(missionCollections.id, collectionId),
          ),
        )
        .for("share");
      if (!owned)
        throw new AppError("not_found", "Collection unavailable.", 404);
    }
    const values = { listId, collectionId, version };
    await tx
      .insert(missionSettings)
      .values({ ...values, userId: actor.id })
      .onConflictDoUpdate({ target: missionSettings.userId, set: values });
    return { id: actor.id };
  });
  return getMissionSettings(actor);
}

// Server-rendered workspace only. The Todo service checks access again when reading tasks.
export async function workspaceSources(actor: Actor) {
  authorize(actor);
  const db = database().db;
  await admission(db, actor);
  const { listId, collectionId } = await preferences(db, actor);
  if (!collectionId) return { listId };
  const [collection] = await db
    .select()
    .from(missionCollections)
    .where(
      and(
        eq(missionCollections.ownerId, actor.id),
        eq(missionCollections.id, collectionId),
      ),
    );
  if (!collection) return { listId };
  const items = await db
    .select()
    .from(missionArtwork)
    .where(eq(missionArtwork.collectionId, collection.id));
  return {
    listId,
    gallery: {
      digest: collection.digest,
      items,
      checkpoint: collectionProgress(collection, items),
    },
  };
}
export function collectionProgress(
  collection: Pick<
    typeof missionCollections.$inferSelect,
    "name" | "date" | "stage" | "total" | "links" | "cover"
  >,
  items: Pick<
    typeof missionArtwork.$inferSelect,
    "backedUp" | "exportChecked" | "phoneChecked"
  >[],
) {
  const { name, date, total, links, stage, cover } = collection;
  return {
    name,
    date,
    total,
    links,
    stage: stage ?? undefined,
    cover: cover ?? undefined,
    approved: items.length,
    backup: items.filter((i) => i.backedUp).length,
    exportChecked: items.filter((i) => i.exportChecked).length,
    phoneChecked: items.filter((i) => i.phoneChecked).length,
  };
}
