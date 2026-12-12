import { readStudioDecoration } from "@wuff/domain/modules/mission-control/blob-staging";
import { webActor } from "@/lib/auth/server";
import { failure } from "@/lib/http";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ asset: string }> },
) {
  const storeId = process.env.MISSION_CONTROL_BLOB_STORE_ID;
  if (!storeId) return new Response(null, { status: 404 });
  try {
    await webActor();
    const { asset } = await params;
    const bytes = await readStudioDecoration(
      {
        storeId,
        oidcToken:
          request.headers.get("x-vercel-oidc-token") ??
          process.env.VERCEL_OIDC_TOKEN ??
          "",
      },
      asset,
    );
    if (!bytes) return new Response(null, { status: 404 });
    return new Response(bytes, {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, max-age=300",
        Vary: "Cookie",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
