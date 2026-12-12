import { z } from "zod";
import { idSchema, versionSchema } from "../../platform/core";

// Pilot only. Do not grant these permissions to existing list connections.
export const reviewScopes = {
  read: "reviews:read",
  save: "reviews:write",
  submit: "reviews:submit",
} as const;

const artworkKey = {
  artworkId: idSchema,
  versionId: z.string().regex(/^sha256:[a-f0-9]{64}$/),
};
export const reviewManifest = z
  .array(
    z.strictObject({
      ...artworkKey,
      title: z.string().trim().min(1).max(160),
      version: z.string().trim().min(1).max(64),
    }),
  )
  .min(1)
  .max(100)
  .refine(
    (items) =>
      new Set(items.map((item) => item.artworkId)).size === items.length &&
      new Set(items.map((item) => item.versionId)).size === items.length,
    "Every artwork and version must be unique.",
  );

const coordinate = z.number().min(0).max(1);
const pin = z.strictObject({
  id: idSchema,
  x: coordinate,
  y: coordinate,
  note: z.string().max(1000),
});
export const reviewItems = z
  .array(
    z
      .strictObject({
        ...artworkKey,
        decision: z.enum(["pending", "approved", "revision"]),
        note: z.string().max(4000),
        pins: z.array(pin).max(32),
      })
      .refine(
        (entry) =>
          new Set(entry.pins.map((p) => p.id)).size === entry.pins.length,
        "Each feedback pin needs a distinct ID.",
      ),
  )
  .min(1)
  .max(100);

export const readReviewInput = z.strictObject({ batchId: idSchema });
export const readRequestInput = z.strictObject({ requestId: idSchema });
const edit = {
  batchId: idSchema,
  snapshotId: z.string().regex(/^[a-f0-9]{64}$/),
  expectedRevision: versionSchema,
  operationId: idSchema,
};
export const saveReviewInput = z.strictObject({ ...edit, items: reviewItems });
// Final confirmation commits only the already saved revision. No implicit edits.
export const submitReviewInput = z.strictObject({
  ...edit,
  confirm: z.literal(true),
});
export type ReviewItems = z.infer<typeof reviewItems>;
export type ReviewManifest = z.infer<typeof reviewManifest>;
