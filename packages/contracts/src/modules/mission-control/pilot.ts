import { z } from "zod";

const uuid = z.uuid().toLowerCase();

export const artworkDigest = z.string().regex(/^[a-f0-9]{64}$/);

const dimension = z.number().int().min(1).max(8192);
const coordinate = z.number().int().min(0).max(8191);
export const exportPath = z
  .string()
  .max(200)
  .regex(/^(?:[\w-]+\/)*[\w-]+\.png$/)
  .refine(
    (path) =>
      !path
        .split("/")
        .some((part) =>
          /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.png)?$/i.test(part),
        ),
    "Use portable file and folder names.",
  );

export const exportOutput = z
  .strictObject({
    path: exportPath,
    width: dimension,
    height: dimension,
    crop: z.strictObject({
      left: coordinate,
      top: coordinate,
      width: dimension,
      height: dimension,
    }),
    transparency: z.enum(["preserve", "opaque-white"]),
    colourProfile: z.literal("srgb"),
  })
  .superRefine((output, ctx) => {
    if (
      output.width * output.crop.height !==
      output.height * output.crop.width
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["crop"],
        message: "Crop and output aspect ratios must match.",
      });
    }
  });

export const exportRecipe = z
  .strictObject({
    id: uuid,
    revision: z.number().int().positive(),
    projectType: z.enum(["app-icon", "wallpaper", "foldable-wallpaper"]),
    outputs: z.array(exportOutput).min(1).max(8),
  })
  .superRefine(({ outputs }, ctx) => {
    const paths = new Set(outputs.map(({ path }) => path.toLowerCase()));
    if (paths.size !== outputs.length) {
      ctx.addIssue({
        code: "custom",
        path: ["outputs"],
        message: "Use unique output paths.",
      });
    }
    if (
      outputs.reduce(
        (pixels, output) => pixels + output.width * output.height,
        0,
      ) > 40_000_000
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["outputs"],
        message: "The recipe exceeds the output pixel budget.",
      });
    }
  });

export type ExportRecipe = z.infer<typeof exportRecipe>;

const revisionInstructions = z.string().trim().min(1).max(4000);
const decision = z.discriminatedUnion("verdict", [
  z.strictObject({ versionId: uuid, verdict: z.literal("approved") }),
  z.strictObject({
    versionId: uuid,
    verdict: z.literal("needs_revision"),
    instructions: revisionInstructions,
  }),
]);

const reviewRequest = {
  operationId: uuid,
  expectedRevision: z.number().int().nonnegative(),
};

export const batchReviewCommand = z.discriminatedUnion("action", [
  z.strictObject({
    ...reviewRequest,
    action: z.literal("approve_all"),
    reviewedVersionIds: z.array(uuid).min(1).max(500),
  }),
  z.strictObject({
    ...reviewRequest,
    action: z.literal("record_decisions"),
    decisions: z.array(decision).min(1).max(500),
  }),
]);
