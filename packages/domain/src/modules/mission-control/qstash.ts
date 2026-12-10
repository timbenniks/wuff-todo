import { Client, Receiver } from "@upstash/qstash";
import { z } from "zod";
import { AppError } from "@wuff/contracts";
import { artworkDigest } from "@wuff/contracts/modules/mission-control/pilot";
import type { PilotPool } from "@wuff/db/modules/mission-control/database";
import { dispatchPilotExports } from "./dispatch";

const queueName = "snowy-cabin-pilot";
const exportPath = "/api/internal/mission-control-pilot/exports";
const wake = z.strictObject({ approvalId: artworkDigest });

export function pilotWorkerUrl(origin: string) {
  const url = new URL(origin);
  if (
    origin !== url.origin ||
    url.protocol !== "https:" ||
    url.hostname === "wuff-todo.vercel.app"
  ) {
    throw new AppError(
      "pilot_origin_unavailable",
      "Configure a separate HTTPS origin for Mission Control.",
      503,
    );
  }
  return new URL(exportPath, origin).href;
}

export async function readSignedPilotWake(
  config: { origin: string; currentSigningKey: string; nextSigningKey: string },
  input: { signature: string; body: string },
) {
  if (!input.signature || !config.currentSigningKey || !config.nextSigningKey) {
    throw new AppError(
      "invalid_signature",
      "Pilot delivery signature could not be verified.",
      401,
    );
  }
  const sharedKeys = [
    process.env.QSTASH_CURRENT_SIGNING_KEY,
    process.env.QSTASH_NEXT_SIGNING_KEY,
  ];
  if (
    sharedKeys.includes(config.currentSigningKey) ||
    sharedKeys.includes(config.nextSigningKey)
  ) {
    throw new AppError(
      "pilot_queue_unavailable",
      "Configure dedicated Mission Control signing keys.",
      503,
    );
  }
  const url = pilotWorkerUrl(config.origin);
  const receiver = new Receiver({
    currentSigningKey: config.currentSigningKey,
    nextSigningKey: config.nextSigningKey,
  });
  const verified = await receiver.verify({ ...input, url }).catch(() => false);
  if (!verified)
    throw new AppError(
      "invalid_signature",
      "Pilot delivery signature could not be verified.",
      401,
    );
  try {
    return wake.parse(JSON.parse(input.body));
  } catch {
    throw new AppError(
      "invalid_pilot_delivery",
      "Pilot delivery body is invalid.",
    );
  }
}

export function dispatchQStashPilotExports(
  pool: PilotPool,
  config: { origin: string; url: string; token: string },
) {
  const endpoint = new URL(config.url);
  if (
    !config.token ||
    config.token === process.env.QSTASH_TOKEN ||
    config.url.replace(/\/$/, "") !== endpoint.origin ||
    endpoint.protocol !== "https:" ||
    !/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(endpoint.hostname)
  ) {
    throw new AppError(
      "pilot_queue_unavailable",
      "Configure the dedicated Mission Control queue.",
      503,
    );
  }
  const url = pilotWorkerUrl(config.origin);
  const queue = new Client({
    token: config.token,
    baseUrl: endpoint.origin,
  }).queue({ queueName });
  return dispatchPilotExports(pool, async ({ approvalId, deduplicationId }) => {
    await queue.enqueueJSON({
      url,
      body: { approvalId },
      deduplicationId,
      retries: 5,
    });
  });
}
