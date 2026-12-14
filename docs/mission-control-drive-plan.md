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

Proposed for new collections, built on what Joreel already does in Cat Logic
(spike finding 17). Existing collections keep their folder names: Wuff binds
folders by ID, so names are only a convention.

```
<Collection>/                          collection root, bound once in Wuff
  <Collection> app icon list           checklist Sheet (her columns, unchanged)
  1 Candidates/                        ChatGPT saves new renders here
  2 Revisions Requested/               move here = needs changes
  3 Approved/                          move here = approved
  9 Replaced/                          older approved versions (Wuff moves them)
  References/                          rules, masters, style refs (not parsed)
  …anything else                       marketing, wallpapers, backups: ignored
```

Filename: `<Collection-Slug>-<App-Slug>-v<NNN>-1024.png`, for example
`Cat-Logic-Gmail-v003-1024.png`.

- **App slug** comes from the Sheet's `App or function` cell: drop text in
  brackets, `&` → `and`, `+` → `Plus`, remove apostrophes, every other run of
  non-letters/digits → `-`. `McDonald's` → `McDonalds`, `Disney+` →
  `Disney-Plus`, `Mail (generic)` → `Mail`. Wuff shows the expected filename per
  row so ChatGPT and Joreel never guess.
- **Version** is three digits, per app, never reused. A revision is a new file
  with the next number; the old one is never overwritten.
- **One file, one journey.** The candidate is saved under its final name and
  moves through the stage folders; no copies, no suffixes like `-Review`.
- **Wuff can create the whole set** (root, stage folders, Sheet from template)
  with one "New collection" action, and binds the IDs immediately.
- A file that does not parse, sits in the wrong collection, or has no matching
  Sheet row goes to **Needs attention** with a suggested fix. Nothing is dropped,
  nothing fails silently. An app ↔ row link, once confirmed, is stored.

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
1. **Google connection** _(in progress: `codex/mission-google-connection`)_: shared credential helper extraction, account/state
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

## Spike findings (December 14, in progress)

Probe: `scripts/spike/google-drive-probe.mjs` (spike only, not for merge), Testing
mode, scopes `drive` + `spreadsheets`, Tim's account.

1. OAuth with PKCE and `access_type=offline` returns a refresh token; access
   tokens last 1 hour. Test users: Tim and Joreel.
2. `sha256Checksum` is present on every PNG (23/23), including a file uploaded by
   the API a moment earlier. Approval can bind to the checksum without downloading.
3. File names are not unique (six `final-green-park.png` in one folder): bind by
   Drive file ID, never by name.
4. `changes.list` coalesces: upload → move → rename within a minute arrived as
   **one** change carrying only the current state (new parent, new name). Drive
   does not say "moved from A to B". Wuff must diff each change against its own
   stored parent/name/revision to derive the event. The files table in this plan
   is therefore required, not optional.
5. Folder changes carry their parent, so stage folders can be bound by ID.
6. `lastModifyingUser` is the account, not the client: an API upload with
   Tim's grant shows Tim as the modifier. ChatGPT writing with Joreel's Google account
   will look like Joreel. Source attribution needs filename/folder rules, not
   the Drive user.
7. Privacy: the full `drive` scope lists everything in the account (private
   files and files others shared). Workers must filter to bound collection folders
   before storing anything; still to compare with `drive.file`.

### Webhook run (December 14, cloudflared quick tunnel, channel stopped after)

8. `changes.watch` to a plain HTTPS URL works: no domain verification needed.
   Channel token arrives in `X-Goog-Channel-Token`; a forged POST without it
   was rejected by the listener.
9. Latency, change → notification: API move 0.9 s; move in the Drive UI ~2 s;
   trash ~5 s; hand edit in the Sheets UI ~7 s. Fast enough for "live".
10. Notifications batch and coalesce: an overwrite followed by a trash 9 s later
    produced one notification and one change (new revision + `trashed=true`).
    Overwrite changes `headRevisionId` (and checksum), so it is detectable.
11. Many notifications carry no new changes (`0 change(s)`), and parent folders
    get their own change entries when children move or Sheets are opened.
    The handler must be cheap: verify token, enqueue/debounce one job, return 200.
12. The `sync` message arrived ~2 minutes late and after real changes. Do not
    depend on message ordering; the stored page token is the only truth.
13. A cell write through the Sheets API produced no Drive change within 90 s;
    a hand edit did (~7 s). Wuff knows about its own writes anyway, so this only
    matters for the daily reconcile.
14. With the full `drive` scope the channel fires for every change in the whole
    account, not just Mission Control folders. That is invocation cost and noise:
    an argument for `drive.file`, or a dedicated Google account/shared drive for
    production art.

Still to test: `drive.file` + Picker visibility of ChatGPT-written files, and whether a dedicated Google account for production art is acceptable (shared drives, which would narrow `changes.watch` via `driveId`, need Google Workspace; all test users are personal Gmail).

### Real collection check (December 14, Cat Logic, read-only)

15. Owner is Joreel's own Google account; Tim has edit access via sharing. The
    Google account Wuff connects must own or be shared on every collection root.
16. Checklist is a native Google Sheet (two-way sync possible). Tab
    `Icon checklist`: `App or function, Priority, Progress, Category, Icon concept,
Export checked, Phone checked, Source, Notes` (339 rows, all `Ready`). Second
    tab `Ideas to assess` must be ignored by the mapping.
17. Existing naming is already strict: `Cat-Logic-<App>-v<NNN>-1024.png`, 338 of
    339 approved PNGs match (stray: `Cat-Logic-Gmail-v002-Review.png`). Adopt
    this convention instead of the underscore form proposed above.
18. Folders today: `Approved Finished Icons/` (339) with `Replaced artwork/`
    (60 older versions = archive). No candidate/revision folders exist in a
    finished collection; review currently happens outside Drive (ZIPs).
19. Filename app ↔ Sheet row matching by slug: 320/339. Misses come from
    `(generic)` suffixes, `Disney+`, apostrophes (`McDonald's`) and files with no
    row. Fuzzy matching is not enough: store an explicit app ↔ row link, propose
    matches, and let Joreel confirm unmatched ones once (needs-attention list).
20. The root also holds out-of-scope folders (wallpapers, marketing, backups,
    ZIPs). Wuff only indexes bound stage folders and ignores everything else.
21. All 339 approved PNGs have `sha256Checksum`.

### `drive.file` check (December 14)

22. Requesting scopes with `include_granted_scopes=true` silently merged the
    earlier full `drive` grant into the new token. The probe now sends `false`;
    the production flow must too, or scope tests and consent copy lie.
23. With only `drive.file`, Wuff sees exactly the files its own OAuth client
    created (template folders, Sheet, the API-uploaded spike PNG) and nothing
    else: Cat Logic shows 0 items.
24. A folder made in the Drive UI **inside a Wuff-created folder** is invisible
    to `drive.file`. Being the parent's creator grants nothing on children, so
    ChatGPT renders and Joreel's own uploads in `1 Candidates/` would be unseen.
    `drive.file` cannot support "ChatGPT writes, Wuff listens" unless the Picker
    folder grant covers future children (untested; needs a Picker API key).
25. Recommendation: full `drive` scope (restricted), with the worker filtering to
    bound collection roots (finding 7) and the app left unverified in
    Production status (≤100 users, warning screen), which should end the 7-day
    refresh-token expiry of Testing mode. Verify that last point before PR1.
26. Picker test (`drive.file`, folder-select mode, key restricted to Picker API
    and `http://localhost:3000/*`): picking `Wuff Spike` granted access to that
    folder only (200). Its existing UI-made children `1 Candidates/` and
    `3 Approved/` stayed 404, and listing the folder showed only the app-made
    Sheet. A folder pick does not cascade to contents.

**Spike decision:** `drive.file` cannot support files that ChatGPT or Joreel
add. Use full `drive` + `spreadsheets`, filter to bound collection roots before
storing anything, request scopes with `include_granted_scopes=false`, and move
the OAuth app to unverified Production (≤100 users). The Picker key is not
needed for that design and can be deleted.

**Spike closed (December 14).** Remaining items, per Tim:

- Production publishing and the 7-day refresh-token expiry: handled when
  moving the OAuth app to Production; not blocking PR1.
- ChatGPT saving to Drive: already works in Joreel's workflow.
- Full candidate → revision → approved round: tested later with a new test
  collection built from the template, not on live collections.
