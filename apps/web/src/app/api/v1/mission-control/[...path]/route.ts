import { createHash } from "node:crypto";
import { AppError } from "@wuff/contracts";
import { createPilotSourceReader } from "@wuff/domain/modules/mission-control/blob-staging";
import { webActor } from "@/lib/auth/server";
import { failure } from "@/lib/http";
import { productionReview } from "@/modules/mission-control/production-review";
import { reviewHttp } from "@/modules/mission-control/review-adapters";

async function handle(request: Request) {
  try {
    const service = productionReview();
    const image = new URL(request.url).pathname.match(
      /^\/api\/v1\/mission-control\/reviews\/([^/]+)\/artwork\/([a-f0-9]{64})$/,
    );
    if (request.method !== "GET" || !image)
      return reviewHttp(service, webActor)(request);
    const [, batchId, digest] = image;
    const source = await service.source(await webActor(), batchId, digest);
    const read = createPilotSourceReader({
      storeId: process.env.MISSION_CONTROL_BLOB_STORE_ID ?? "",
      oidcToken:
        request.headers.get("x-vercel-oidc-token") ??
        process.env.VERCEL_OIDC_TOKEN ??
        "",
    });
    const bytes = await read(source.id, source.source_path);
    const prefix = Buffer.from(bytes.subarray(0, 12));
    const mime = prefix.toString("hex").startsWith("89504e470d0a1a0a")
      ? "image/png"
      : prefix.toString("hex").startsWith("ffd8ff")
        ? "image/jpeg"
        : prefix.toString("ascii", 0, 4) === "RIFF" &&
            prefix.toString("ascii", 8) === "WEBP"
          ? "image/webp"
          : null;
    if (!mime || createHash("sha256").update(bytes).digest("hex") !== digest)
      throw new AppError(
        "source_mismatch",
        "The original artwork could not be verified.",
        409,
      );
    return new Response(bytes, {
      headers: {
        "Content-Type": mime,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
export { handle as GET, handle as POST, handle as PUT };
