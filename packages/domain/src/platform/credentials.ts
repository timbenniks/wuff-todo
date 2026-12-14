import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { AppError } from "@wuff/contracts";

// One sealed-credential format for every provider connection:
// base64url(iv[12] | tag[16] | AES-256-GCM ciphertext), keyed by sha256(secret).
// GitHub, Cursor and Google tokens share it; each keeps its own secret variable.
export type CredentialKey = {
  env: string;
  code: string;
  message: string;
  minLength?: number;
};

function key({ env, code, message, minLength = 1 }: CredentialKey) {
  const secret = process.env[env];
  if (!secret || secret.length < minLength)
    throw new AppError(code, message, 503);
  return createHash("sha256").update(secret).digest();
}

export function sealCredential(spec: CredentialKey, value: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key(spec), iv);
  const bytes = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString("base64url");
}

export function openCredential(spec: CredentialKey, sealed: string) {
  const bytes = Buffer.from(sealed, "base64url"),
    cipher = createDecipheriv("aes-256-gcm", key(spec), bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([
    cipher.update(bytes.subarray(28)),
    cipher.final(),
  ]).toString("utf8");
}

export const sealJson = (spec: CredentialKey, value: unknown) =>
  sealCredential(spec, JSON.stringify(value));
export const openJson = <T>(spec: CredentialKey, sealed: string): T =>
  JSON.parse(openCredential(spec, sealed));
