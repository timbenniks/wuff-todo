# Mission Control: Drive-backed icon production

December 13, 2026. Status: **proposed plan**, not implemented. It replaces the
snapshot import and the operator-enrolled review pilot as the way artwork reaches
Mission Control. Read with [the module guide](guide/modules.md), [the surface
contract](guide/surfaces.md) and the contributor workflow. Source material:
Joreel's _Mission Control Technical Handover_ and _App Icon Studio Production
Workflow_ (private, December 13), plus the flow agreed with Tim.

## Decisions

| Decision                      | Agreed                                                                                                                                                                                               |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where images live             | Google Drive only. Wuff stores metadata, decisions, feedback and small private thumbnails, never originals.                                                                                          |
| How icons arrive              | ChatGPT (App Icon Studio skill) writes them straight into the collection's Drive folder. Confirmed that ChatGPT can write to Drive. Joreel can also drop files in by hand.                           |
| How ChatGPT gets context      | Wuff MCP: rules/reference locations, next checklist apps, target folder, naming rule, revision requests. Image bytes never pass through Wuff.                                                        |
| Identity                      | Strict folder structure and filename convention; Drive file ID is the stable key, Drive revision + checksum pin the exact bytes.                                                                     |
| Status                        | The folder is the status. Wuff moves files when Joreel decides in Mission Control; Joreel moving a file in Drive is equally valid.                                                                   |
| Drive move into `3 Approved/` | Counts as approval, recorded as _approved via Drive_ with the revision and checksum.                                                                                                                 |
| Checklist                     | Two-way with her existing Google Sheet: header-name column mapping, row identity by App, Wuff writes only mapped cells. Her freedom to restructure is preserved; breakage is surfaced, never silent. |
| Sync                          | Drive push notifications (`changes.watch`) + `changes.list` page tokens. Renewal and missed-event recovery ride the existing daily cron. No minute-level Vercel cron.                                |
| Out of scope                  | Export packaging, independent backup, wallpapers, marketing, Etsy.                                                                                                                                   |

## Folder and naming convention

```
App Icon Studio/
  <Collection>/
    1 Candidates/             <Collection-Slug>_<App>_v<NNN>.png
    2 Revisions Requested/
    3 Approved/
    9 Archive/                superseded versions
    References/               masters, rules (linked, not parsed)
    <checklist Sheet>
```

- `Cat-Logic_Gmail_v003.png` → collection prefix `Cat-Logic`, app `Gmail`, version 3.
- Stage folders are bound **by Drive folder ID** in collection settings, so Joreel
  may rename them without breaking anything. Wuff can create the standard set.
- A file that does not parse, sits in the wrong collection, or is outside the
  stage folders goes to **Needs attention** with a suggested fix. Nothing is
  dropped, nothing fails silently.

## What exists and what we reuse

| Existing (main @ `e764ba7`)                                                                                                                                 | Plan                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Module manifest, routes, settings link, MCP group, scopes `mission:*`, `reviews:*`                                                                          | **Reuse.** Add tools and one scope (below). Preserve existing tool IDs and routes.                                                                                                                                                                |
| Settings → Mission Control → Workspace (`wuff_mission_settings`, list + featured collection, versioned)                                                     | **Reuse as is.** Featured collection now points at a live collection.                                                                                                                                                                             |
| Dashboard over a Todo list (overview, attention, personal, projects, reminders)                                                                             | **Reuse.** Add collection-derived attention items (needs-attention files, awaiting review, sync broken).                                                                                                                                          |
| Review UI: queue, Studio, Inspector, pins, drafts, submission (`batch-review.tsx`, `review-*.tsx`, `use-review-draft.ts`)                                   | **Reuse.** Re-point data source from pilot schema to Drive-indexed files. Remove demo mode.                                                                                                                                                       |
| Review domain: `checkReview`, `planBatchReview`, snapshot/revision checks, actor receipts, append-only history                                              | **Reuse logic**, move storage into public `wuff_mission_*` tables on the shared connection. Replace export-job creation with Drive move jobs.                                                                                                     |
| Pilot schema `mission_control_pilot.*` + restricted `MISSION_CONTROL_DATABASE_URL` role                                                                     | **Retire** (all tables have 0 rows). One connection, standard admission, per AGENTS.md. Drop in the final PR after Tim's approval.                                                                                                                |
| Export worker, PNG recipes, QStash export callback                                                                                                          | **Retire for this scope** (export is out of scope; resize recipes would violate “never alter approved bytes”). Keep the lease/outbox _pattern_.                                                                                                   |
| Snapshot import (`wuff_mission_collections` digest, `wuff_mission_approved_artwork`, `scripts/mission-control/*`, `review-pilot.ts`, Snowy Cabin evidence)  | **Replace.** Snowy Cabin becomes a normal live collection bound to its existing Drive folder. Tables are empty; evolve them in a migration.                                                                                                       |
| GitHub connection (OAuth + PKCE states, AES-GCM encrypted credentials, signed webhook, deliveries dedupe, leased jobs, `after()` wake, daily recovery cron) | **Template.** Google connection follows it exactly. Extract the duplicated AES-GCM helper (`todo/github.ts`, `todo/cursor-provider.ts`) into `domain/src/platform/credentials.ts` (approved by Tim, December 13); no parallel token-store design. |
| Private Blob store `wuff-mission-control-pilot` (+ `domain/platform/image-storage.ts`)                                                                      | **Reuse** for thumbnails and theme art only.                                                                                                                                                                                                      |
| Neon Realtime live queries (`todo/live-query.ts`)                                                                                                           | **Reuse** pattern: a per-owner Mission Control version row drives live dashboard refresh.                                                                                                                                                         |

## Data model (new migration, additive except the empty snapshot tables)

All under `packages/db/src/modules/mission-control/`, composed through the shared
schema entry point, one Drizzle chain. Names are proposals.

| Table                                                  | Purpose / key columns                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wuff_mission_google_accounts`                         | `user_id` PK → users; Google subject, email, granted scopes, encrypted credentials, `expires_at`, status (`active`/`revoked`/`needs_reconnect`).                                                                                                                                                                                        |
| `wuff_mission_google_auth_states`                      | One-time 10-minute PKCE state, hashed (mirrors GitHub).                                                                                                                                                                                                                                                                                 |
| `wuff_mission_drive_channels`                          | Per owner: watch channel ID, resource ID, hashed channel token, `page_token`, `expires_at`, `last_synced_at`, `last_error`.                                                                                                                                                                                                             |
| `wuff_mission_drive_deliveries`                        | Dedup of push notifications (channel + message number), 30-day retention.                                                                                                                                                                                                                                                               |
| `wuff_mission_collections` _(evolved)_                 | `id`, `owner_id`, name, filename prefix, `root_folder_id`, stage folder IDs (`candidates`, `revisions`, `approved`, `archive`, `references`), `sheet_id`, lifecycle stage, target count (nullable), cover file ID, `version`. Drop digest/verified-on snapshot columns.                                                                 |
| `wuff_mission_files`                                   | `(owner_id, drive_file_id)` PK; `collection_id`, parsed `app` + `version_number`, `stage`, name, `drive_revision_id`, `sha256` (Drive `sha256Checksum`), mime, size, modified time/by, `trashed`, `issue` (null or code: `unparsed_name`, `wrong_collection`, `outside_structure`, `changed_after_approval`, `missing`), thumbnail key. |
| `wuff_mission_apps`                                    | Checklist identity per collection: `(collection_id, app_key)`, display name, sheet row anchor, status fields (artwork status, phone test status/date/version), `version`.                                                                                                                                                               |
| `wuff_mission_sheet_mappings`                          | Per collection: spreadsheet + tab, `header → field` map, last read fingerprint, `status` (`ok`/`needs_remap`), paused fields.                                                                                                                                                                                                           |
| `wuff_mission_batches`, `wuff_mission_batch_items`     | Moved from pilot: batch = snapshot of candidate file IDs **+ revision IDs**, ordered; collection link (missing in pilot).                                                                                                                                                                                                               |
| `wuff_mission_decisions`                               | Moved from pilot; `file_id` + `drive_revision_id` + `sha256`; `source` (`web`, `mcp`, `drive`); pins/feedback; approval binds exact revision.                                                                                                                                                                                           |
| `wuff_mission_review_history`, `wuff_mission_receipts` | Moved from pilot unchanged in spirit: append-only drafts/submissions; actor-scoped exact-payload receipts.                                                                                                                                                                                                                              |
| `wuff_mission_jobs`                                    | Leased outbox for Drive moves and Sheet writes (kind, target, generation, attempts, `available_at`, `lease_until`, result). Same semantics as `wuff_github_jobs`.                                                                                                                                                                       |
| `wuff_mission_activity`                                | Owner-visible events (moved in Drive, approved via Drive, sheet remap needed) for Recent Activity.                                                                                                                                                                                                                                      |

## Sync design

1. **Connect:** Joreel connects Google in Settings → Mission Control → Google
   (browser OAuth, PKCE, encrypted credentials). Linked from Settings → Connections
   like the Todo GitHub/Cursor links.
2. **Watch:** Wuff opens a `changes.watch` channel for her Drive and stores the
   start page token. Google POSTs to `/api/mission-control/google/webhook`
   (channel token verified, delivery deduped, body ignored).
3. **Pull:** the webhook enqueues a sync job and wakes it with `after()`. The worker
   calls `changes.list` from the stored page token, upserts `wuff_mission_files`
   for files under bound collection roots, re-derives stage/app/version/issues,
   records decisions for `3 Approved/` moves, refreshes thumbnails for new
   revisions, bumps the live version, and saves the new page token in the same
   transaction as the file updates.
4. **Sheet:** a change to a bound spreadsheet file enqueues a Sheet read: read
   mapped columns by header, match rows by App, diff against `wuff_mission_apps`,
   apply her edits, flag unmapped/renamed headers (`needs_remap`), never guess.
5. **Write back:** decisions in Mission Control enqueue jobs: move file (Drive
   `files.update` add/remove parents), then Sheet cell writes (re-read row, compare,
   write only mapped cells, read back). External calls run outside DB transactions;
   uncertain results stay visible and are reconciled, never blindly retried.
6. **Recover:** the existing daily cron route gains a Mission Control step (or a
   fourth daily entry): renew channels expiring within 48 h, run `changes.list`
   from the saved token, retry failed jobs within budget. Opening Mission Control
   also triggers a sync when the last one is older than a few minutes.
7. **Revocation:** disconnect or a Google `invalid_grant` stops channels and jobs,
   marks the account `needs_reconnect`, keeps indexed history, and shows recovery.

## Rules for approval and versions

- An approval binds `drive_file_id` + `drive_revision_id` + `sha256`. A new
  revision of an approved file flags `changed_after_approval`; approval never
  transfers to new bytes.
- Moving a file **into** `3 Approved/` records _approved via Drive_; moving it
  **out** withdraws that approval and is logged. A move from Mission Control is
  idempotent with the resulting Drive change (no double decision).
- Submitting a review moves approved files to `3 Approved/`, revision files to
  `2 Revisions Requested/`, and creates one grouped revision request. Superseded
  versions move to `9 Archive/` when the corrected candidate is registered.
- Revision requests (feedback, normalized pins, exact file/revision) are readable
  by ChatGPT over MCP; the corrected file arrives in `1 Candidates/` as `vNNN+1`
  and needs a new review.

## Surfaces (HTTP ↔ MCP ↔ domain)

All under existing `/api/v1/mission-control`. Each maps to one domain function in
`packages/domain/src/modules/mission-control/`.

| Capability                                                          | HTTP                                          | MCP tool                                                                                              | Scopes                                        |
| ------------------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Google connection status                                            | `GET /google`                                 | `get_mission_google_connection`                                                                       | `mission:read`                                |
| Connect / disconnect                                                | browser OAuth handoff; `DELETE /google`       | status + connect link only; `disconnect_mission_google`                                               | `mission:manage`                              |
| List / read collection (folders, naming rule, references, counts)   | `GET /collections`, `GET /collections/:id`    | `list_mission_collections`, `get_mission_collection`                                                  | `mission:read`                                |
| Create / bind / update collection (folders, prefix, sheet, mapping) | `POST /collections`, `PATCH /collections/:id` | `create_mission_collection`, `update_mission_collection`                                              | `collections:manage` _(new)_                  |
| Next unfinished apps                                                | `GET /collections/:id/apps?status=open`       | `get_mission_next_apps`                                                                               | `mission:read`                                |
| Files incl. needs attention                                         | `GET /collections/:id/files`                  | `list_mission_files`                                                                                  | `mission:read`                                |
| Fix a file (rename to convention, assign collection)                | `POST /files/:id/fix`                         | `fix_mission_file`                                                                                    | `collections:manage`                          |
| Sync now / status                                                   | `POST /sync`, `GET /sync`                     | `sync_mission_drive`, `get_mission_sync_status`                                                       | `mission:read` (+`mission:manage` to trigger) |
| Review queue/read/draft/submit                                      | existing `/reviews*`                          | existing `list_artwork_reviews`, `get_artwork_review`, `save_artwork_review`, `submit_artwork_review` | existing `reviews:*`                          |
| Revision request                                                    | existing `/requests/:id`                      | existing `get_artwork_revision_request`                                                               | `reviews:read`                                |
| Phone test result                                                   | `PUT /apps/:id/phone-test`                    | `record_mission_phone_test`                                                                           | `reviews:write`                               |

- Existing grants gain nothing; `collections:manage` needs explicit consent and
  must be added to consent validation and the OAuth server's scope validation.
- No Google token, signed URL or channel secret ever appears in API/MCP output.
- **MCP App UI:** not needed for the ChatGPT production loop (tool-only). The
  existing review UI stays web/PWA; decide on an embedded review view later.
- Each PR records API-write→MCP-read and MCP-write→API-read evidence on isolated
  synthetic data, per the surface contract.

## Delivery (one `codex/` branch and draft PR each)

0. **Spike (1–2 days, no merge):** Google Cloud project, OAuth client, scope set
   (`drive` restricted vs `drive.file` + Picker on the root folder; `spreadsheets`),
   publishing status (Testing = 7-day refresh tokens; unverified Production ≤100
   users vs verification), confirm ChatGPT-created files are visible to Wuff,
   `sha256Checksum` availability, webhook latency for moves and Sheet edits.
   Output: decision note appended here. **Needs Tim:** provisioning.
1. **Google connection:** shared credential helper extraction, account/state
   tables, OAuth routes, settings page, status/disconnect API+MCP, revocation.
2. **Collections + Drive index:** collection binding and folder creation, files
   table, watch channel, webhook, `changes.list` worker, daily renewal, needs
   attention, thumbnails, live updates; collection read tools for ChatGPT.
   Snowy Cabin bound as the first real collection (Joreel's approval).
3. **Review on Drive files:** batches from `1 Candidates/`, re-pointed review
   domain, submission → move jobs, Drive move → decision, revision loop,
   version archiving; remove demo mode.
4. **Two-way checklist:** Sheet mapping UI, read/apply/flag, write-back of mapped
   cells, phone tests, collection progress from apps + approvals.
5. **Cleanup:** drop pilot schema + restricted role, export worker/recipes, snapshot
   import scripts and env vars (`MISSION_CONTROL_DATABASE_URL`,
   `MISSION_CONTROL_LIST_ID`, `MISSION_CONTROL_PILOT_ENABLED`,
   `MISSION_CONTROL_REVIEWS_ENABLED`); update the module guide and handover docs.

Rough size: 3–4 weeks after the spike. Each migration needs review and Tim's
operational approval to run; integration tests run only on the isolated Neon
branch, never production.

## Testing focus

- Filename/folder parsing (valid, near-miss, wrong collection, unicode, version gaps).
- Change processing: add, move between stages, move out, rename, overwrite (new
  revision), trash/restore, duplicate and out-of-order notifications, page-token resume.
- Approval binding: approved-then-overwritten, Drive and web decision racing on the
  same file, submit retry (receipt), stale batch revision.
- Sheet: renamed/moved/added columns, duplicate App rows, her edit vs Wuff write
  on the same cell (reread detects drift), formulas untouched.
- Connection: missing/expired/revoked Google grant, channel expiry, disconnect
  mid-job, other users never see a collection, files or thumbnails.

## Open questions

1. Google scope and publishing route (spike outcome).
2. Does Joreel's Drive already match the convention, or do we include a one-time
   “organise this folder” assistant for existing collections (Snowy Cabin, Cat
   Logic, Winter Fox)?
3. Exact checklist columns Wuff owns (proposal: artwork status, phone checked);
   everything else stays hers.
4. Should Joreel's Todo tasks (WUFF-283/284/285) link to collections, or stay
   independent? Default: independent; link later if asked.
