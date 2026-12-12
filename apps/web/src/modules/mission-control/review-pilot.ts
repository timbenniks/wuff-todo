import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { checkpointCollectionId } from "@wuff/contracts/modules/mission-control";
import { z } from "zod";
import type { Workspace } from "./model";
import type { ArtworkPreview, ReviewBatch } from "./review-model";

const id = z.string().regex(/^[A-Za-z0-9_-]+$/);
const check = z.enum(["Yes", "No"]);
const snapshotSchema = z.object({
  readAt: z.iso.datetime(),
  approval: z.object({
    count: z.int().positive(),
    listVersion: z.int().nonnegative(),
  }),
  folderId: id,
  sheetId: id,
  rows: z.array(
    z.tuple([
      z.string().trim().min(1),
      z.enum(["Ready", "Planned"]),
      check,
      check,
    ]),
  ),
  files: z.array(
    z.object({
      name: z.string(),
      parents: z.array(id),
      mime: z.literal("image/png"),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
    }),
  ),
});

function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function checklistTitle(value: string) {
  const title = value.replace(/ \(generic\)$/, "");
  return title === "Google Chrome" ? "Chrome" : title;
}

// A server-only, one-collection import. The existing approved catalog pins each
// version independently of the current Drive listing. Never promote a new file
// or a Ready row into the approved catalog on the strength of its name.
export async function readSnowyCabinPilot(
  input: unknown,
  approved: readonly ArtworkPreview[],
  publicDir: string,
): Promise<Workspace> {
  const { rows, files, readAt, approval, folderId, sheetId } =
    snapshotSchema.parse(input);
  const checklist = new Map(rows.map((row) => [checklistTitle(row[0]), row]));
  const ready = rows.filter((row) => row[1] === "Ready");
  const count = approval.count;
  if (
    checklist.size !== rows.length ||
    ready.length !== count ||
    files.length !== count ||
    approved.length !== count ||
    new Set(approved.map((entry) => entry.title)).size !== count ||
    new Set(approved.map((entry) => entry.versionId)).size !== count ||
    rows.some(
      ([, state, exported, phone]) =>
        state === "Planned" && (exported === "Yes" || phone === "Yes"),
    )
  ) {
    throw new Error(
      "The approval record, checklist and artwork inventory disagree.",
    );
  }
  const byName = new Map(files.map((file) => [file.name, file]));
  const artwork: ArtworkPreview[] = [];
  for (const entry of approved) {
    const file = byName.get(
      `Snowy-Cabin-${entry.title.replaceAll(" ", "-")}-${entry.version}-1024.png`,
    );
    if (
      checklist.get(entry.title)?.[1] !== "Ready" ||
      !file?.parents.includes(folderId) ||
      entry.versionId !== "sha256:" + file.sha256 ||
      !entry.original ||
      !/^\/mission-control-preview-art\/original-[a-f0-9]+\.png$/.test(
        entry.original,
      )
    ) {
      throw new Error("An approved artwork version could not be matched.");
    }
    byName.delete(file.name);
    const bytes = await readFile(join(publicDir, entry.original));
    if (digest(bytes) !== file.sha256)
      throw new Error(
        "The local original does not match the approved Drive version.",
      );
    // Render the verified bytes, including in the gallery and annotation canvas.
    artwork.push({ ...entry, src: entry.original });
  }
  const name = "Snowy Cabin";
  const cover = "/mission-control-art/snowy-cabin.webp";
  const date = readAt.slice(0, 10);
  const fingerprint = digest(
    JSON.stringify(artwork.map((entry) => entry.versionId)),
  );
  const rehearsal: ReviewBatch = {
    id: "rehearsal-" + fingerprint.slice(0, 16),
    snapshotId: "test-" + fingerprint.slice(0, 12),
    name: "Private rehearsal",
    number: 1,
    collectionId: checkpointCollectionId,
    collectionName: name,
    collectionCover: cover,
    kind: { id: "app-icons", label: "App Icons" },
    artwork,
    references: [{ label: name + " collection cover", src: cover }],
    state: "pending",
    reviewed: 0,
    priority: "Normal",
    submitted: date,
    revised: false,
    exportStatus: "Pending",
    backupStatus: "Pending",
    phoneStatus: "Pending",
  };
  return {
    source: "demo",
    verifiedAt: readAt,
    tasks: [],
    reminders: null,
    collection: {
      name,
      date,
      approved: count,
      total: null,
      backup: count,
      exportChecked: ready.filter((row) => row[2] === "Yes").length,
      phoneChecked: ready.filter((row) => row[3] === "Yes").length,
      stage: "App icons · In production",
      cover,
      links: [
        {
          label: "Checklist",
          href: `https://docs.google.com/spreadsheets/d/${sheetId}/edit`,
        },
        {
          label: "Approved artwork",
          href: `https://drive.google.com/drive/folders/${folderId}`,
        },
      ],
    },
    review: {
      source: "demo",
      rehearsal: { date, planned: rows.length - count },
      approvedArtwork: artwork,
      batches: [rehearsal],
    },
  };
}
