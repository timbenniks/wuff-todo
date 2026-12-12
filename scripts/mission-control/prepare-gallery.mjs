// Run with node --import tsx. Never write into the repository or public assets.
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readSnowyCabinPilot } from "../../apps/web/src/modules/mission-control/review-pilot.ts";
import { approvedGallery } from "../../apps/web/src/modules/mission-control/approved-gallery.ts";
const [source, output] = process.argv.slice(2);
if (!source || !output)
  throw Error("Provide private source and new output directories.");
const root = await realpath(source);
const dest = resolve(output);
const repo = fileURLToPath(new URL("../../", import.meta.url));
await mkdir(dest, { mode: 0o700 });
if (((await realpath(dest)) + "/").startsWith(repo))
  throw Error("Use an output directory outside the checkout.");
const load = async (file) =>
  JSON.parse(await readFile(join(root, file), "utf8"));
const catalog = await load("mission-control-preview/artwork.json");
const { collection } = await readSnowyCabinPilot(
  await load("../snowy-cabin.json"),
  catalog,
  root,
);
const artwork = [];
for (const { title, version, versionId, src } of catalog) {
  if (
    !/^\/mission-control-preview-art\/[a-z0-9-]+\.webp$/.test(src) ||
    !src.endsWith("-" + versionId.slice(7, 19) + ".webp")
  )
    throw Error("Unexpected preview path.");
  const bytes = await readFile(join(root, src));
  if (bytes.toString("ascii", 8, 12) !== "WEBP")
    throw Error("Invalid thumbnail");
  artwork.push({
    title,
    version,
    versionId,
    src: "data:image/webp;base64," + bytes.toString("base64"),
  });
}
const { date, name } = collection;
const data = { date, name, artwork };
const json = JSON.stringify(data);
if (!approvedGallery(data, collection) || Buffer.byteLength(json) > 2097152)
  throw Error("Invalid gallery");
const digest = createHash("sha256").update(json).digest("hex");
const folder = join(dest, "mission-control");
await mkdir(join(folder, "galleries"), { recursive: true });
await mkdir(join(folder, "theme"));
const save = (path, data) =>
  writeFile(join(dest, path), data, { flag: "wx", mode: 0o600 });
await save("mission-control/galleries/" + digest + ".json", json);
for (const id of [
  "botanical",
  "corgis",
  "crown",
  "flourish",
  "navigation",
  "season-companion",
  "season-daylight-small",
  "season-daylight",
  "season-midnight-small",
  "season-midnight",
  "sidebar-flourish",
  "sleeping-kitty",
  "snowy-cabin",
  "studio",
  "workspace-daylight",
  "workspace-midnight",
]) {
  const file = id + ".webp";
  const bytes = await readFile(join(root, "mission-control-art", file));
  if (bytes.length > 2097152 || bytes.toString("ascii", 8, 12) !== "WEBP")
    throw Error("Invalid theme file");
  await save("mission-control/theme/" + file, bytes);
}
await save(
  "private-config.json",
  JSON.stringify({ ownerId: null, digest, collection }),
);
console.log(
  "Verified and prepared",
  artwork.length,
  "approved thumbnails and 16 theme files. No upload.",
);
