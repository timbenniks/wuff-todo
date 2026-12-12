import test from "node:test";
import assert from "node:assert/strict";
import { mcpToolAllowed } from "../packages/contracts/src/mcp-tools";
import { updateMissionSettingsInput } from "../packages/contracts/src/modules/mission-control/settings";
import {
  getMissionSettings,
  updateMissionSettings,
  collectionProgress,
  nextVersion,
  visibleSettings,
} from "../packages/domain/src/modules/mission-control/settings";
import {
  settingsHttp,
  registerSettingsMcp,
} from "../apps/web/src/modules/mission-control/settings-adapters";
import { appOrigin } from "../apps/web/src/lib/config";
import { approvedGallery } from "../apps/web/src/modules/mission-control/approved-gallery";
import type { ModuleMcpContext } from "../apps/web/src/lib/mcp-context";

const actor: import("../packages/contracts/src/platform/core").Actor = {
  id: "owner",
  scopes: ["lists:read", "mission:read", "mission:manage"],
};
const input = {
  version: 2,
  operationId: crypto.randomUUID(),
  collectionId: null,
  listId: crypto.randomUUID(),
};
const lists = [{ id: input.listId, title: "My list" }];
const expected = visibleSettings(input, lists, []);
test("workspace settings conceal revoked references and preserve independent choices", () => {
  const id = crypto.randomUUID();
  const collection = { id, name: "Winter", date: "2026-01-02" };
  const saved = { ...input, collectionId: id };
  assert.deepEqual(visibleSettings(saved, [], [collection]), {
    version: 2,
    listId: null,
    listUnavailable: true,
    collectionId: id,
    lists: [],
    collections: [collection],
  });
  assert.deepEqual(visibleSettings(saved, lists, []), expected);
  assert.equal(
    visibleSettings({ ...input, listId: null }, [], []).listUnavailable,
    false,
  );
  assert.equal(expected.listId, input.listId);
});
test("reject injected owners, invalid references, partial settings and stale versions", () => {
  for (const patch of [
    { ownerId: "other" },
    { listId: "wrong" },
    { collectionId: undefined },
    { version: -1 },
  ])
    assert.equal(
      updateMissionSettingsInput.safeParse({ ...input, ...patch }).success,
      false,
    );
  assert.ok(
    updateMissionSettingsInput.safeParse({ ...input, listId: null }).success,
  );
  assert.equal(nextVersion(2, 2), 3);
  assert.throws(() => nextVersion(3, 2), { status: 409 });
});
test("old grants, disconnected tools and read-only connections cannot change settings", async () => {
  const tool = "update_mission_control_settings";
  assert.equal(mcpToolAllowed(tool, actor.scopes, []), false);
  assert.equal(mcpToolAllowed(tool, actor.scopes, [tool]), true);
  for (const missing of actor.scopes) {
    const scopes = actor.scopes.filter((s) => s !== missing);
    assert.equal(mcpToolAllowed(tool, scopes, null), false);
    await assert.rejects(updateMissionSettings({ ...actor, scopes }, input), {
      status: 403,
    });
    if (missing !== "mission:manage")
      await assert.rejects(getMissionSettings({ ...actor, scopes }), {
        status: 403,
      });
  }
});
test("account-bound HTTP and MCP adapters pass identical operations and reject cross-origin writes", async () => {
  const calls: unknown[] = [];
  const service = {
    get: async (a: typeof actor) => {
      calls.push(a);
      return expected;
    },
    update: async (a: typeof actor, data: unknown) => {
      calls.push([a, data]);
      return expected;
    },
  };
  const http = settingsHttp(async () => actor, service);
  const request = (origin: string) =>
    new Request("https://example.test/api/v1/mission-control/settings", {
      method: "PUT",
      headers: { origin },
      body: JSON.stringify(input),
    });
  assert.equal((await http.PUT(request("https://wrong.invalid"))).status, 403);
  assert.deepEqual(await (await http.GET()).json(), expected);
  assert.deepEqual(
    await (await http.PUT(request(appOrigin()))).json(),
    expected,
  );
  const tools = new Map();
  registerSettingsMcp(
    {
      actor,
      registerTool: (name: string, _config: unknown, run: unknown) =>
        tools.set(name, run),
      result: (run: () => unknown) => run(),
    } as unknown as ModuleMcpContext,
    service,
  );
  assert.deepEqual(await tools.get("get_mission_control_settings")(), expected);
  assert.deepEqual(
    await tools.get("update_mission_control_settings")(input),
    expected,
  );
  assert.deepEqual(calls, [actor, [actor, input], actor, [actor, input]]);
});
test("derive progress per artwork and reject a different approved version at the same count", () => {
  const collection = collectionProgress(
    {
      name: "Winter",
      date: "2026-01-02",
      total: null,
      stage: null,
      cover: null,
      links: [],
    },
    [{ backedUp: true, exportChecked: true, phoneChecked: false }],
  );
  assert.deepEqual(
    [
      collection.approved,
      collection.backup,
      collection.exportChecked,
      collection.phoneChecked,
    ],
    [1, 1, 1, 0],
  );
  const item = {
    title: "Clock",
    version: "v1",
    versionId: "sha256:" + "a".repeat(64),
    src: "data:image/webp;base64,UklGRg==",
  };
  const blob = {
    name: collection.name,
    date: collection.date,
    artwork: [item],
  };
  assert.deepEqual(approvedGallery(blob, collection, [item]), [item]);
  assert.equal(
    approvedGallery(blob, collection, [{ ...item, version: "v2" }]),
    undefined,
  );
});
