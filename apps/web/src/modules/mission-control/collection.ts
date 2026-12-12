import { z } from "zod";
import { collectionWorkflowStages, type Workspace } from "./model";

const resourceUrl = z.url({ protocol: /^https$/ }).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password;
});

const checkpoint = z
  .object({
    name: z.string().trim().min(1).max(120),
    date: z.iso.date(),
    approved: z.int().nonnegative(),
    total: z.int().positive().nullable(),
    backup: z.int().nonnegative(),
    exportChecked: z.int().nonnegative(),
    phoneChecked: z.int().nonnegative(),
    phoneTestingFirstBatches: z.int().nonnegative().optional(),
    reviewPending: z.int().nonnegative().optional(),
    stage: z.string().trim().min(1).max(80).optional(),
    kind: z
      .object({
        id: z
          .string()
          .regex(/^[a-z0-9-]+$/)
          .max(80),
        label: z.string().trim().min(1).max(80),
      })
      .optional(),
    productionStage: z
      .enum(
        Object.keys(
          collectionWorkflowStages,
        ) as (keyof typeof collectionWorkflowStages)[],
      )
      .optional(),
    needsAttention: z.boolean().optional(),
    nextAction: z.string().trim().min(1).max(160).optional(),
    business: z
      .object({
        activeCollections: z.int().nonnegative().optional(),
        approved: z.int().nonnegative().optional(),
        backup: z.int().nonnegative().optional(),
        inProgress: z.int().nonnegative().optional(),
      })
      .optional(),
    cover: z
      .string()
      .regex(/^\/mission-control-art\/[a-z0-9-]+\.webp$/)
      .optional(),
    projectUrl: resourceUrl.optional(),
    links: z
      .array(
        z.object({
          label: z.string().min(1).max(80),
          href: resourceUrl,
        }),
      )
      .max(8),
  })
  .refine(({ approved, total }) => total === null || total >= approved);

export function readCollectionCheckpoint(
  value?: string,
): Workspace["collection"] {
  if (!value) return undefined;
  try {
    return checkpoint.safeParse(JSON.parse(value)).data;
  } catch {
    return undefined;
  }
}
