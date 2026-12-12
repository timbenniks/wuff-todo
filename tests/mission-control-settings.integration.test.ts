import { test, after } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import {
  database,
  users,
  lists,
  members,
  receipts,
  missionCollections,
} from "@wuff/db";
import { scopes } from "@wuff/contracts";
import {
  getMissionSettings,
  updateMissionSettings,
  workspaceSources,
} from "@wuff/domain/modules/mission-control/settings";
import { getList } from "@wuff/domain/modules/todo";

// Same isolated Neon endpoint as the Empire preferences integration suite.
if (
  !/^ep-snowy-hill-b9wcml7l(?:-pooler)?\.[a-z0-9.-]+\.neon\.tech$/.test(
    new URL(process.env.DATABASE_URL ?? "https://invalid").hostname,
  )
)
  throw Error("Development only");
after(() => database().pool.end());
test("owner-only gallery, shared list revocation, retries and competing writes", async (t) => {
  const db = database().db;
  const id = () => crypto.randomUUID();
  const actor = { id: id(), scopes },
    other = { id: id(), scopes };
  const ids = [actor.id, other.id];
  const listId = id(),
    collectionId = id();
  await db
    .insert(users)
    .values(
      ids.map((id) => ({
        id,
        email: id + "@example.invalid",
        name: "Workspace test",
      })),
    );
  t.after(async () => {
    await db.delete(receipts).where(inArray(receipts.actorId, ids));
    await db.delete(lists).where(eq(lists.id, listId));
    await db.delete(users).where(inArray(users.id, ids));
  });
  await db
    .insert(lists)
    .values({ id: listId, title: "Shared workspace", ownerId: other.id });
  await db
    .insert(missionCollections)
    .values({
      id: collectionId,
      ownerId: actor.id,
      name: "Private collection",
      date: "2026-01-01",
      links: [],
      digest: id().replaceAll("-", "").repeat(2),
    });
  const input = { operationId: id(), version: 0, listId, collectionId };
  assert.deepEqual((await getMissionSettings(other)).collections, []);
  await assert.rejects(updateMissionSettings(other, input), { status: 404 });
  await assert.rejects(updateMissionSettings(actor, input), { status: 404 });
  await db.insert(members).values({ listId, userId: actor.id });
  const saved = await updateMissionSettings(actor, input);
  assert.equal(saved.version, 1);
  assert.equal(
    (await workspaceSources(actor)).gallery?.checkpoint.name,
    "Private collection",
  );
  assert.deepEqual(await updateMissionSettings(actor, input), saved);
  await assert.rejects(
    updateMissionSettings(actor, { ...input, listId: null }),
    { code: "idempotency_conflict" },
  );
  await db.delete(members).where(eq(members.listId, listId));
  const replay = await updateMissionSettings(actor, input);
  assert.equal(replay.listUnavailable, true);
  assert.equal(replay.listId, null);
  assert.deepEqual(replay.lists, []);
  await assert.rejects(getList(actor, listId), { status: 404 });
  const concurrent = await Promise.allSettled(
    [null, collectionId].map((selection) =>
      updateMissionSettings(actor, {
        operationId: id(),
        version: 1,
        listId: null,
        collectionId: selection,
      }),
    ),
  );
  assert.equal(concurrent.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    concurrent.find((r) => r.status === "rejected")?.reason.code,
    "conflict",
  );
  assert.equal((await getMissionSettings(other)).version, 0);
});
