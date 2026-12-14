import { operationSchema } from "../../platform/core";

// Full Drive + Sheets access is required: drive.file cannot see files that
// ChatGPT or Joreel add (spike findings, December 14). Wuff filters to bound
// collection folders before storing anything.
export const googleScopes = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/spreadsheets",
] as const;

export const disconnectGoogleInput = operationSchema.strict();

export type MissionGoogleConnection = {
  configured: boolean;
  status: "not_connected" | "active" | "needs_reconnect";
  email: string | null;
  connectedAt: string | null;
  missingScopes: string[];
};
