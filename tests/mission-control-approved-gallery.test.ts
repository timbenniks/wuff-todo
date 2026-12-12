import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  ownerGallery,
  approvedGallery,
} from "../apps/web/src/modules/mission-control/approved-gallery";
import { readApprovedGallery } from "../packages/domain/src/modules/mission-control/blob-staging";

const collection = {
  name: "Winter",
  date: "2026-01-02",
  approved: 1,
  backup: 0,
  phoneChecked: 0,
  exportChecked: 0,
  total: null,
  links: [],
};
const item = {
  title: "Maps",
  version: "v1",
  versionId: "sha256:" + "a".repeat(64),
  src: "data:image/webp;base64,UklGRg==",
};
const gallery = {
  name: collection.name,
  date: collection.date,
  artwork: [item],
};
const bytes = Buffer.from(JSON.stringify(gallery));
const digest = createHash("sha256").update(bytes).digest("hex");
test("private gallery requires the exact configured owner and valid checkpoint", () => {
  const config = JSON.stringify({ ownerId: "owner", collection, digest });
  assert.equal(ownerGallery("someone", config), undefined);
  assert.deepEqual(ownerGallery("owner", config), {
    checkpoint: collection,
    digest,
  });
  for (const value of [
    "",
    "{}",
    config.replace(digest, "../"),
    config.replace("2026-01-02", "invalid"),
  ])
    assert.equal(ownerGallery("owner", value), undefined);
});
test("reject unrelated, stale, incomplete and duplicate artwork", () => {
  assert.deepEqual(approvedGallery(gallery, collection), [item]);
  for (const changes of [
    { name: "other" },
    { date: "2026-01-01" },
    { approved: 2 },
  ])
    assert.equal(
      approvedGallery(gallery, { ...collection, ...changes }),
      undefined,
    );
  assert.equal(
    approvedGallery(
      { ...gallery, artwork: [item, item] },
      { ...collection, approved: 2 },
    ),
    undefined,
  );
  assert.equal(
    approvedGallery(
      { ...gallery, artwork: [{ ...item, src: "https://example.invalid" }] },
      collection,
    ),
    undefined,
  );
});
test("read only the pinned private object and fail closed on changed bytes", async () => {
  const config = { storeId: "store_example", oidcToken: "example" };
  for (const valid of [true, false]) {
    const result = await readApprovedGallery(
      config,
      digest,
      async (pathname, options) => {
        assert.equal(pathname, "mission-control/galleries/" + digest + ".json");
        assert.equal(options.access, "private");
        const data = valid ? bytes : Buffer.from("{}");
        return {
          statusCode: 200,
          blob: { size: data.length, pathname },
          stream: new Response(data).body!,
        };
      },
    );
    assert.deepEqual(result, valid ? gallery : null);
  }
  await assert.rejects(
    readApprovedGallery({ ...config, oidcToken: "" }, digest),
  );
});
