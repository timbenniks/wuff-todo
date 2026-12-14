#!/usr/bin/env node
// Spike only (not for merge): probe Google OAuth + Drive behaviour for the
// Drive-backed Mission Control plan (docs/mission-control-drive-plan.md, step 0).
//
// Usage (from repo root, Next dev server stopped so port 3000 is free):
//   node --env-file=.env.local scripts/spike/google-drive-probe.mjs auth [drive|drive.file]
//   node --env-file=.env.local scripts/spike/google-drive-probe.mjs probe [folderId]
//   node --env-file=.env.local scripts/spike/google-drive-probe.mjs changes-start
//   node --env-file=.env.local scripts/spike/google-drive-probe.mjs changes-poll
//
// Tokens are written to SPIKE_TOKEN_FILE (default: ~/.wuff-spike/google.json,
// mode 600). Tokens and secrets are never printed.

import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { execFile } from "node:child_process";

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const REDIRECT_URI = "http://localhost:3000/api/google/callback";
const TOKEN_FILE =
  process.env.SPIKE_TOKEN_FILE ?? join(homedir(), ".wuff-spike", "google.json");

const SCOPE_SETS = {
  drive: [
    "openid",
    "email",
    "https://www.googleapis.com/auth/drive",
    "https://www.googleapis.com/auth/spreadsheets",
  ],
  "drive.file": [
    "openid",
    "email",
    "https://www.googleapis.com/auth/drive.file",
    "https://www.googleapis.com/auth/spreadsheets",
  ],
};

const FILE_FIELDS =
  "id,name,mimeType,parents,trashed,version,headRevisionId,md5Checksum,sha256Checksum,modifiedTime,owners(emailAddress),lastModifyingUser(displayName),capabilities(canEdit,canMoveItemWithinDrive)";

if (!CLIENT_ID || !CLIENT_SECRET) {
  fail(
    "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET missing. Run with --env-file=.env.local.",
  );
}

const [command, arg] = process.argv.slice(2);
const commands = {
  auth,
  probe,
  "changes-start": changesStart,
  "changes-poll": changesPoll,
  listen,
  watch,
  unwatch,
  picker,
};
if (!commands[command])
  fail(`Unknown command. Use: ${Object.keys(commands).join(", ")}`);
await commands[command](arg);

// ---------------------------------------------------------------- commands

async function auth(scopeSet = "drive") {
  const scopes = SCOPE_SETS[scopeSet];
  if (!scopes)
    fail(`Scope set must be one of: ${Object.keys(SCOPE_SETS).join(", ")}`);

  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  const state = base64url(randomBytes(16));

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();

  const code = await new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const u = new URL(req.url, "http://localhost:3000");
      if (u.pathname !== "/api/google/callback") {
        res.writeHead(404).end();
        return;
      }
      const done = (status, text, err, value) => {
        res.writeHead(status, { "content-type": "text/plain" }).end(text);
        server.close();
        err ? reject(err) : resolve(value);
      };
      if (u.searchParams.get("state") !== state)
        return done(400, "State mismatch", new Error("state mismatch"));
      if (u.searchParams.get("error")) {
        return done(
          400,
          "Google returned an error",
          new Error(`google error: ${u.searchParams.get("error")}`),
        );
      }
      done(
        200,
        "Wuff spike: connected. You can close this tab.",
        null,
        u.searchParams.get("code"),
      );
    });
    server.listen(3000, "127.0.0.1", () => {
      console.log(`Scope set: ${scopeSet}`);
      console.log(
        "Open this URL to connect (opening it in your browser now):\n",
      );
      console.log(url.toString() + "\n");
      execFile("open", [url.toString()], () => {});
    });
    server.on("error", reject);
  });

  const token = await tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });
  const stored = {
    scopeSet,
    refresh_token: token.refresh_token,
    access_token: token.access_token,
    expires_at: Date.now() + token.expires_in * 1000,
    scope: token.scope,
    obtained_at: new Date().toISOString(),
  };
  saveTokens(stored);

  const about = await drive("about", {
    fields: "user(emailAddress,displayName)",
  });
  console.log("Connected as:", about.user.emailAddress);
  console.log("Refresh token issued:", Boolean(token.refresh_token));
  console.log("Granted scopes:", token.scope.split(" ").join(", "));
  console.log("Access token lifetime (s):", token.expires_in);
}

async function probe(folderId) {
  const about = await drive("about", { fields: "user(emailAddress)" });
  console.log("Account:", about.user.emailAddress);

  const q = folderId
    ? `'${folderId}' in parents and trashed = false`
    : "trashed = false and (mimeType = 'image/png' or mimeType = 'application/vnd.google-apps.folder' or mimeType = 'application/vnd.google-apps.spreadsheet')";
  const list = await drive("files", {
    q,
    pageSize: "30",
    orderBy: "modifiedTime desc",
    fields: `files(${FILE_FIELDS})`,
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const files = list.files ?? [];
  console.log(
    `Files visible (${folderId ? "in folder" : "recent PNG/folders/sheets"}): ${files.length}`,
  );
  for (const f of files) {
    console.log(
      [
        kind(f.mimeType).padEnd(6),
        f.name,
        `id=${f.id}`,
        `parents=${(f.parents ?? []).join("|")}`,
        `owner=${f.owners?.[0]?.emailAddress ?? "-"}`,
        `lastBy=${f.lastModifyingUser?.displayName ?? "-"}`,
        `rev=${f.headRevisionId ?? "-"}`,
        `sha256=${f.sha256Checksum ? "yes" : "no"}`,
        `canMove=${f.capabilities?.canMoveItemWithinDrive ?? "-"}`,
      ].join("  "),
    );
  }
  const pngs = files.filter((f) => f.mimeType === "image/png");
  if (pngs.length) {
    const withSha = pngs.filter((f) => f.sha256Checksum).length;
    console.log(`\nPNG sha256Checksum available: ${withSha}/${pngs.length}`);
  }
}

async function changesStart() {
  const res = await drive("changes/startPageToken", {
    supportsAllDrives: "true",
  });
  const t = loadTokens();
  t.changes_page_token = res.startPageToken;
  t.changes_started_at = new Date().toISOString();
  saveTokens(t);
  console.log(
    "Change cursor saved. Now move/rename/add files in Drive, then run changes-poll.",
  );
}

async function changesPoll() {
  const t = loadTokens();
  if (!t.changes_page_token) fail("Run changes-start first.");
  let pageToken = t.changes_page_token;
  let count = 0;
  for (;;) {
    const res = await drive("changes", {
      pageToken,
      pageSize: "100",
      includeRemoved: "true",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      fields: `nextPageToken,newStartPageToken,changes(changeType,time,removed,fileId,file(${FILE_FIELDS}))`,
    });
    for (const c of res.changes ?? []) {
      count += 1;
      const f = c.file ?? {};
      console.log(
        [
          c.time,
          c.removed ? "REMOVED" : c.changeType,
          kind(f.mimeType).padEnd(6),
          f.name ?? c.fileId,
          `parents=${(f.parents ?? []).join("|")}`,
          `trashed=${f.trashed ?? "-"}`,
          `rev=${f.headRevisionId ?? "-"}`,
          `v=${f.version ?? "-"}`,
          `lastBy=${f.lastModifyingUser?.displayName ?? "-"}`,
        ].join("  "),
      );
    }
    if (res.nextPageToken) {
      pageToken = res.nextPageToken;
      continue;
    }
    t.changes_page_token = res.newStartPageToken;
    saveTokens(t);
    break;
  }
  console.log(`\n${count} change(s). Cursor advanced.`);
}

// Webhook spike: `listen` serves POST /drive-webhook on 127.0.0.1:8787 (expose
// it with `cloudflared tunnel --url http://localhost:8787`), `watch <https url>`
// opens a changes.watch channel, `unwatch` stops it.
async function listen() {
  let busy = Promise.resolve();
  createServer((req, res) => {
    const receivedAt = new Date();
    if (req.method !== "POST" || !req.url.startsWith("/drive-webhook")) {
      res.writeHead(404).end();
      return;
    }
    req.resume();
    const h = req.headers;
    const t = loadTokens();
    const tokenOk = h["x-goog-channel-token"] === t.channel?.token;
    console.log(
      `\n[${receivedAt.toISOString()}] NOTIFY state=${h["x-goog-resource-state"]} msg=${h["x-goog-message-number"]} channel=${h["x-goog-channel-id"] === t.channel?.id ? "ours" : "unknown"} token=${tokenOk ? "ok" : "BAD"} expires=${h["x-goog-channel-expiration"] ?? "-"}`,
    );
    res.writeHead(200).end();
    if (tokenOk && h["x-goog-resource-state"] === "change") {
      busy = busy.then(() => changesPoll()).catch((e) => console.error(e));
    }
  }).listen(8787, "127.0.0.1", () =>
    console.log("Listening on http://127.0.0.1:8787/drive-webhook"),
  );
}

async function watch(address) {
  if (!address?.startsWith("https://")) fail("Pass the public https URL.");
  const t = loadTokens();
  if (!t.changes_page_token) await changesStart();
  const fresh = loadTokens();
  const channel = {
    id: crypto.randomUUID(),
    token: base64url(randomBytes(24)),
  };
  const res = await driveJson(
    `changes/watch?${new URLSearchParams({ pageToken: fresh.changes_page_token, supportsAllDrives: "true", includeItemsFromAllDrives: "true" })}`,
    {
      id: channel.id,
      type: "web_hook",
      address: `${address.replace(/\/$/, "")}/drive-webhook`,
      token: channel.token,
      expiration: String(Date.now() + 24 * 60 * 60 * 1000),
    },
  );
  fresh.channel = { ...channel, resourceId: res.resourceId };
  saveTokens(fresh);
  console.log(
    `Watching. Channel expires ${new Date(Number(res.expiration)).toISOString()}`,
  );
}

async function unwatch() {
  const t = loadTokens();
  if (!t.channel) fail("No channel stored.");
  await driveJson("channels/stop", {
    id: t.channel.id,
    resourceId: t.channel.resourceId,
  });
  delete t.channel;
  saveTokens(t);
  console.log("Channel stopped.");
}

// Picker spike: serves a page on http://localhost:3000/picker that opens the
// Google Picker in folder-select mode with the stored drive.file token. The
// picked folder IDs are posted back and probed immediately.
async function picker() {
  const key = process.env.GOOGLE_PICKER_API_KEY;
  if (!key) fail("GOOGLE_PICKER_API_KEY missing in .env.local.");
  const appId = CLIENT_ID.split("-")[0];
  const token = await accessToken();
  const page = `<!doctype html><meta charset="utf-8"><title>Wuff picker spike</title>
<body style="font:16px system-ui;padding:2rem"><p id="s">Loading picker…</p>
<script src="https://apis.google.com/js/api.js"></script>
<script>
gapi.load("picker", () => {
  const view = new google.picker.DocsView(google.picker.ViewId.FOLDERS)
    .setIncludeFolders(true).setSelectFolderEnabled(true)
    .setMimeTypes("application/vnd.google-apps.folder");
  new google.picker.PickerBuilder()
    .addView(view).setOAuthToken(${JSON.stringify(token)})
    .setDeveloperKey(${JSON.stringify(key)}).setAppId(${JSON.stringify(appId)})
    .setCallback(async (d) => {
      if (d.action !== "picked") return;
      await fetch("/picked", { method: "POST", body: JSON.stringify(d.docs.map((x) => ({ id: x.id, name: x.name }))) });
      document.getElementById("s").textContent = "Picked: " + d.docs.map((x) => x.name).join(", ") + ". You can close this tab.";
    }).build().setVisible(true);
});
</script>`;
  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/picker") {
      res.writeHead(200, { "content-type": "text/html" }).end(page);
      return;
    }
    if (req.method === "POST" && req.url === "/picked") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", async () => {
        res.writeHead(204).end();
        const picked = JSON.parse(body);
        const t = loadTokens();
        t.picked = picked;
        saveTokens(t);
        for (const p of picked) {
          console.log(`\nPicked folder: ${p.name} (${p.id})`);
          await probe(p.id);
        }
        server.close();
      });
      return;
    }
    res.writeHead(404).end();
  });
  server.listen(3000, "127.0.0.1", () => {
    console.log("Open http://localhost:3000/picker (opening now)");
    execFile("open", ["http://localhost:3000/picker"], () => {});
  });
}

// ---------------------------------------------------------------- helpers

async function driveJson(path, body) {
  const token = await accessToken();
  const res = await fetch(`https://www.googleapis.com/drive/v3/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    fail(`Drive ${path} failed: HTTP ${res.status} ${await safeError(res)}`);
  return res.status === 204 ? {} : res.json();
}

async function drive(path, params) {
  const token = await accessToken();
  const url = `https://www.googleapis.com/drive/v3/${path}?${new URLSearchParams(params)}`;
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok)
    fail(`Drive ${path} failed: HTTP ${res.status} ${await safeError(res)}`);
  return res.json();
}

async function accessToken() {
  const t = loadTokens();
  if (t.access_token && t.expires_at - 60_000 > Date.now())
    return t.access_token;
  if (!t.refresh_token) fail("No refresh token stored. Run auth again.");
  const res = await tokenRequest({
    grant_type: "refresh_token",
    refresh_token: t.refresh_token,
  });
  t.access_token = res.access_token;
  t.expires_at = Date.now() + res.expires_in * 1000;
  saveTokens(t);
  return t.access_token;
}

async function tokenRequest(body) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      ...body,
    }),
  });
  if (!res.ok)
    fail(`Token request failed: HTTP ${res.status} ${await safeError(res)}`);
  return res.json();
}

async function safeError(res) {
  try {
    const j = await res.json();
    return j.error?.message ?? j.error_description ?? j.error ?? "";
  } catch {
    return "";
  }
}

function loadTokens() {
  if (!existsSync(TOKEN_FILE)) fail("Not connected. Run auth first.");
  return JSON.parse(readFileSync(TOKEN_FILE, "utf8"));
}

function saveTokens(t) {
  mkdirSync(dirname(TOKEN_FILE), { recursive: true, mode: 0o700 });
  writeFileSync(TOKEN_FILE, JSON.stringify(t, null, 2), { mode: 0o600 });
}

function kind(mime = "") {
  if (mime.endsWith("folder")) return "folder";
  if (mime.endsWith("spreadsheet")) return "sheet";
  if (mime === "image/png") return "png";
  return mime ? "other" : "-";
}

function base64url(buf) {
  return buf.toString("base64url");
}

function fail(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}
