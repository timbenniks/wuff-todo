import { createHash } from "node:crypto";
import { z } from "zod";
import { get, head, list, put } from "@vercel/blob";
import { AppError } from "@wuff/contracts";
import {
  artworkDigest,
  exportPath,
} from "@wuff/contracts/modules/mission-control/pilot";
import { artworkSourceByteLimit, type ExportStaging } from "./export";

// Private stores connected to a project authenticate with the deployment's
// OIDC token plus the store ID; there is no long-lived read/write token.
type BlobCredentials = { storeId: string; oidcToken: string };

type BlobTransport = {
  put: (
    path: string,
    data: Buffer,
    options: BlobCredentials & {
      access: "private";
      addRandomSuffix: false;
      allowOverwrite: false;
      contentType: "image/png";
    },
  ) => Promise<unknown>;
  head: (path: string, options: BlobCredentials) => Promise<{ size: number }>;
  list: (
    options: BlobCredentials & { prefix: string; limit: number },
  ) => Promise<{ hasMore: boolean; blobs: Array<{ pathname: string }> }>;
  get: (
    path: string,
    options: BlobCredentials & {
      access: "private";
      useCache: false;
      abortSignal?: AbortSignal;
    },
  ) => Promise<
    | { statusCode: 304 }
    | {
        statusCode: 200;
        stream: ReadableStream<Uint8Array>;
        blob: { pathname: string; size: number };
      }
    | null
  >;
};

function exportPrefix(stagingId: string) {
  return `mission-control/exports/${artworkDigest.parse(stagingId)}/`;
}

function storeForToken(token: string | undefined) {
  return /^vercel_blob_rw_([a-z0-9]+)_[^\s]+$/i.exec(token ?? "")?.[1];
}

type PilotBlobConfig = { storeId: string; oidcToken: string };

function pilotBlobCredentials(config: PilotBlobConfig): BlobCredentials {
  const storeId = /^store_([a-z0-9]+)$/i.exec(config.storeId)?.[1];
  const oidcToken = config.oidcToken.trim();
  const sharedStoreId = process.env.BLOB_STORE_ID?.replace(/^store_/, "");
  const sharedTokenStore = storeForToken(process.env.BLOB_READ_WRITE_TOKEN);
  // Both values are always passed to the SDK. Without an OIDC token it would
  // otherwise fall back to BLOB_READ_WRITE_TOKEN, Wuff's task-image store.
  if (
    !storeId ||
    !oidcToken ||
    storeId.toLowerCase() === sharedStoreId?.toLowerCase() ||
    storeId.toLowerCase() === sharedTokenStore?.toLowerCase()
  ) {
    throw new AppError(
      "pilot_store_unavailable",
      "Configure a separate private Blob store for Mission Control.",
      503,
    );
  }
  return { storeId: config.storeId, oidcToken };
}

export function createPilotBlobStaging(
  config: PilotBlobConfig,
  blob: BlobTransport = { get, head, list, put },
): ExportStaging {
  const credentials = pilotBlobCredentials(config);
  return {
    async putIfAbsent(stagingId, path, data) {
      const pathname = exportPrefix(stagingId) + exportPath.parse(path);
      try {
        await blob.put(pathname, Buffer.from(data), {
          ...credentials,
          access: "private",
          addRandomSuffix: false,
          allowOverwrite: false,
          contentType: "image/png",
        });
      } catch (error) {
        // An identical retry can reuse a saved object. The worker verifies its bytes afterward.
        const existing = await blob
          .head(pathname, credentials)
          .catch(() => null);
        if (!existing) throw error;
        if (existing.size !== data.byteLength) {
          throw new AppError(
            "export_digest_mismatch",
            "The staged export has a conflicting size.",
          );
        }
      }
    },
    async list(stagingId) {
      const prefix = exportPrefix(stagingId);
      const page = await blob.list({ ...credentials, prefix, limit: 9 });
      if (
        page.hasMore ||
        page.blobs.some(({ pathname }) => !pathname.startsWith(prefix))
      ) {
        throw new AppError(
          "export_file_set_mismatch",
          "The staged files do not match the export recipe.",
        );
      }
      return page.blobs.map(({ pathname }) => pathname.slice(prefix.length));
    },
    async read(stagingId, path, expectedBytes) {
      const pathname = exportPrefix(stagingId) + exportPath.parse(path);
      const result = await blob.get(pathname, {
        ...credentials,
        access: "private",
        useCache: false,
      });
      if (!result || result.statusCode !== 200) {
        throw new AppError(
          "export_file_missing",
          "A staged export could not be read.",
        );
      }
      if (
        result.blob.pathname !== pathname ||
        result.blob.size !== expectedBytes
      ) {
        await result.stream.cancel().catch(() => {});
        throw new AppError(
          "export_digest_mismatch",
          "A staged export did not match the rendered bytes.",
        );
      }
      return readExactBytes(
        result.stream,
        expectedBytes,
        "export_digest_mismatch",
      );
    },
  };
}

async function readExactBytes(
  stream: ReadableStream<Uint8Array>,
  size: number,
  code: string,
) {
  const bytes = new Uint8Array(size);
  const reader = stream.getReader();
  let offset = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (offset + chunk.value.byteLength > size) {
        await reader.cancel().catch(() => {});
        throw new AppError(
          code,
          "The stored bytes did not match their recorded size.",
        );
      }
      bytes.set(chunk.value, offset);
      offset += chunk.value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== size) {
    throw new AppError(
      code,
      "The stored bytes did not match their recorded size.",
    );
  }
  return bytes;
}

export function createPilotSourceReader(
  config: PilotBlobConfig,
  fetchBlob: BlobTransport["get"] = get,
) {
  const credentials = pilotBlobCredentials(config);
  return async (versionId: string, storedPath: string) => {
    const path = `mission-control/sources/${z.uuid().parse(versionId)}`;
    if (path !== storedPath)
      throw new AppError(
        "source_mismatch",
        "The registered source path does not match the artwork version.",
      );
    const result = await fetchBlob(path, {
      ...credentials,
      access: "private",
      useCache: false,
    });
    if (!result || result.statusCode !== 200) {
      throw new AppError(
        "source_unavailable",
        "The registered artwork source could not be read.",
      );
    }
    const { pathname, size } = result.blob;
    if (
      pathname !== path ||
      !Number.isInteger(size) ||
      size <= 0 ||
      size > artworkSourceByteLimit
    ) {
      await result.stream.cancel().catch(() => {});
      throw new AppError(
        "source_mismatch",
        "The registered artwork source metadata is invalid.",
      );
    }
    return readExactBytes(result.stream, size, "source_mismatch");
  };
}

// Decorative WebP derivatives are stored separately from review originals.
// Never accept a caller-supplied path or fall back to the shared task store.
export async function readStudioDecoration(
  config: PilotBlobConfig,
  filename: string,
) {
  if (
    !/^(?:botanical|corgis|crown|flourish|navigation|season-companion|season-(?:daylight|midnight)(?:-small)?|sidebar-flourish|sleeping-kitty|snowy-cabin|studio|workspace-(?:daylight|midnight))\.webp$/.test(
      filename,
    )
  )
    return null;
  const path = "mission-control/theme/" + filename;
  const result = await get(path, {
    ...pilotBlobCredentials(config),
    access: "private",
  });
  if (!result || result.statusCode !== 200) return null;
  const { size, pathname } = result.blob;
  if (
    pathname !== path ||
    !Number.isInteger(size) ||
    size <= 0 ||
    size > 2 * 1024 * 1024
  ) {
    await result.stream.cancel().catch(() => {});
    return null;
  }
  const bytes = await readExactBytes(result.stream, size, "invalid_decoration");
  if (Buffer.from(bytes.subarray(8, 12)).toString("ascii") !== "WEBP")
    return null;
  return bytes;
}

// A content-addressed, read-only snapshot of thumbnails, separate from review sources.
export async function readApprovedGallery(
  config: PilotBlobConfig,
  digest: string,
  fetchBlob: BlobTransport["get"] = get,
) {
  const path =
    "mission-control/galleries/" + artworkDigest.parse(digest) + ".json";
  const result = await fetchBlob(path, {
    ...pilotBlobCredentials(config),
    access: "private",
    useCache: false,
    abortSignal: AbortSignal.timeout(6000),
  });
  if (!result || result.statusCode !== 200) return null;
  const { pathname, size } = result.blob;
  if (
    pathname !== path ||
    !Number.isInteger(size) ||
    size <= 0 ||
    size > 2 * 1024 * 1024
  ) {
    await result.stream.cancel().catch(() => {});
    return null;
  }
  const bytes = await readExactBytes(result.stream, size, "invalid_gallery");
  if (createHash("sha256").update(bytes).digest("hex") !== digest) return null;
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}
