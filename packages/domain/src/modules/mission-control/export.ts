import { createHash } from "node:crypto";
import sharp from "sharp";
import { AppError } from "@wuff/contracts";
import {
  artworkDigest,
  exportRecipe,
} from "@wuff/contracts/modules/mission-control/pilot";
import type { ApprovedExport } from "./review";

export const artworkSourceByteLimit = 32 * 1024 * 1024;
const imageOptions = {
  limitInputPixels: 40_000_000,
  failOn: "warning",
} as const;

export interface ExportStaging {
  /** The adapter must keep each approval's files private and never replace bytes at a saved path. */
  putIfAbsent(
    approvalId: string,
    path: string,
    bytes: Uint8Array,
  ): Promise<void>;
  list(approvalId: string): Promise<readonly string[]>;
  read(
    approvalId: string,
    path: string,
    expectedBytes: number,
  ): Promise<Uint8Array>;
}

function digest(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function exportApprovedArtwork(
  approval: ApprovedExport,
  source: Uint8Array,
  staging: ExportStaging,
) {
  const recipe = exportRecipe.parse(approval.recipe);
  if (!artworkDigest.safeParse(approval.approvalId).success) {
    throw new AppError(
      "invalid_approval",
      "A valid artwork approval is required.",
    );
  }
  if (
    !source.byteLength ||
    source.byteLength > artworkSourceByteLimit ||
    digest(source) !== approval.sourceDigest
  ) {
    throw new AppError(
      "source_mismatch",
      "The source bytes do not match the approved artwork.",
    );
  }

  const input = sharp(source, imageOptions);
  const metadata = await input.metadata();
  if (
    !["png", "jpeg", "webp"].includes(metadata.format ?? "") ||
    (metadata.pages ?? 1) !== 1
  ) {
    throw new AppError(
      "unsupported_source",
      "Use a still PNG, JPEG or WebP artwork source.",
    );
  }
  const { width, height } = metadata.autoOrient;
  if (
    recipe.outputs.some(
      ({ crop }) =>
        crop.left + crop.width > width || crop.top + crop.height > height,
    )
  ) {
    throw new AppError(
      "invalid_crop",
      "A crop extends beyond the oriented source image.",
    );
  }

  const expected = [];
  for (const output of recipe.outputs) {
    const image = input
      .clone()
      .autoOrient()
      .extract(output.crop)
      .resize(output.width, output.height, { fit: "fill", kernel: "lanczos3" })
      .withIccProfile(output.colourProfile);
    if (output.transparency === "opaque-white")
      image.flatten({ background: "#ffffff" });
    const data = await image.png().toBuffer();
    const profile = (await sharp(data, imageOptions).metadata()).icc;
    if (!profile)
      throw new AppError(
        "export_profile_missing",
        "The renderer did not embed the required colour profile.",
      );
    const file = {
      ...output,
      digest: digest(data),
      byteLength: data.length,
      profileDigest: digest(profile),
      hasAlpha:
        output.transparency === "preserve" && Boolean(metadata.hasAlpha),
    };
    await staging.putIfAbsent(approval.approvalId, output.path, data);
    expected.push(file);
  }

  const paths = await staging.list(approval.approvalId);
  const pathSet = new Set(paths);
  if (
    paths.length !== expected.length ||
    pathSet.size !== expected.length ||
    expected.some(({ path }) => !pathSet.has(path))
  ) {
    throw new AppError(
      "export_file_set_mismatch",
      "The staged files do not match the export recipe.",
    );
  }

  for (const file of expected) {
    const data = await staging.read(
      approval.approvalId,
      file.path,
      file.byteLength,
    );
    if (data.byteLength !== file.byteLength || digest(data) !== file.digest) {
      throw new AppError(
        "export_digest_mismatch",
        "A staged export did not match the rendered bytes.",
      );
    }
    const meta = await sharp(data, imageOptions).metadata();
    if (
      meta.format !== "png" ||
      meta.width !== file.width ||
      meta.height !== file.height ||
      Boolean(meta.hasAlpha) !== file.hasAlpha ||
      !meta.icc ||
      digest(meta.icc) !== file.profileDigest ||
      meta.orientation !== undefined
    ) {
      throw new AppError(
        "export_metadata_mismatch",
        "A staged export did not match the required image properties.",
      );
    }
  }

  return {
    approvalId: approval.approvalId,
    batchId: approval.batchId,
    artworkId: approval.artworkId,
    versionId: approval.versionId,
    sourceDigest: approval.sourceDigest,
    recipeId: recipe.id,
    recipeRevision: recipe.revision,
    projectType: recipe.projectType,
    renderer: { sharp: sharp.versions.sharp, vips: sharp.versions.vips },
    sourceDimensions: { width, height },
    files: expected,
  };
}
