import { z } from "zod";
import { readCollectionCheckpoint } from "./collection";
import type { Workspace } from "./model";

const thumbnail = z.strictObject({
  title: z.string().trim().min(1).max(160),
  version: z.string().min(1).max(64),
  versionId: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  src: z.string().regex(/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+={0,2}$/),
});
const gallery = z.strictObject({
  name: z.string(),
  date: z.iso.date(),
  artwork: z.array(thumbnail).min(1).max(100),
});

export function approvedGallery(
  input: unknown,
  checkpoint: NonNullable<Workspace["collection"]>,
  expected?: { title: string; version: string; versionId: string }[],
) {
  const parsed = gallery.safeParse(input);
  if (!parsed.success) return;
  const { name, date, artwork } = parsed.data;
  if (
    (expected &&
      (expected.length !== artwork.length ||
        !expected.every((row) =>
          artwork.some(
            (item) =>
              item.versionId === row.versionId &&
              item.title === row.title &&
              item.version === row.version,
          ),
        ))) ||
    name !== checkpoint.name ||
    date !== checkpoint.date ||
    artwork.length !== checkpoint.approved ||
    new Set(artwork.map((a) => a.versionId)).size !== artwork.length ||
    new Set(artwork.map((a) => a.title)).size !== artwork.length
  )
    return;
  return artwork;
}

export function ownerGallery(actorId: string, raw?: string) {
  if (!raw || !actorId) return;
  try {
    const { ownerId, digest, collection } = JSON.parse(raw);
    if (
      ownerId !== actorId ||
      typeof digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(digest)
    )
      return;
    const checkpoint = readCollectionCheckpoint(JSON.stringify(collection));
    if (checkpoint) return { digest, checkpoint };
  } catch {
    return;
  }
}
