# Mission Control development and release

## Where to work

Keep Mission Control in the shared Wuff **cloud checkout**. Use the existing Node and pnpm toolchain, Wuff sign-in, Neon project and Vercel project. Keep private materials outside the repository. Never put source artwork, browser fixtures, private links or credentials into the public repository, public assets or PR evidence.

For this handoff, the combined PR targets `main` and includes the pilot foundation from #52. Review and merge only the combined change. Tim owns the release decision. After the merge, close the superseded draft once its changes are confirmed in main. Preserve branches containing any unique work.

For each following change:

1. In the cloud, check `git status`, fetch origin, fast-forward a clean main and start a fresh `codex/` branch from `origin/main`. Keep unrelated edits separate. Never continue from the old preview branch.
2. Follow [Wuff’s contributor workflow](contributor-workflow.md), the repository instructions and the Wuff contributor skill. Open an early draft PR with acceptance criteria. Record which screens, permissions and integrations change.
3. Keep the approved Studio and Inspector interaction model. Run the relevant checks in the cloud. Use the normal `pnpm typecheck`, `pnpm test` and `pnpm build` commands. Never use live records for automated tests. No workstation checkout, local database, mock sign-in or separate development database is required for this workflow.
4. Keep evidence and review findings current. Ask Tim to review before release. Put owner feedback after release in a new PR from updated main. Describe the affected screen, expected and actual result, theme, viewport and steps, with private artwork redacted.

## Operator checklist

1. Verify the existing Neon ledger through 0023. Migrations 0022 and 0023 and the runtime grants have already been applied to the intended production database. Do not replay them. The service uses Wuff admission on the normal connection, then a separate, restricted `MISSION_CONTROL_DATABASE_URL` using `mission_control_pilot_runtime` with TLS. There is no fallback to shared credentials. Review history grants are SELECT and INSERT only. The runtime cannot provision owners, batches or originals.
2. Verify the dedicated private `MISSION_CONTROL_BLOB_STORE_ID` and Vercel function OIDC access. Place only approved theme WebP derivatives under `mission-control/theme/<filename>.webp` in that store. The authenticated decoration route accepts a fixed list of filenames and a 2 MiB limit. Generate derivatives with `scripts/prepare-mission-control-art.py` into a private directory. Originals live separately under `mission-control/sources/<version UUID>`. Review reads check owner, current membership and SHA-256 before sending bytes. Keep worker settings independent, as described in [the foundation](mission-control-pilot-foundation.md).
3. With the owner's approval, provision the intended enabled Wuff user ID in the pilot accounts table, assign the owned batch, and register immutable versions and ordered batch items. Use 1–100 distinct artworks and digests, valid project recipes and version-specific private paths. Verify each digest before enrollment. Avoid assuming a batch belongs to a particular collection. Optional `MISSION_CONTROL_LIST_ID` and `MISSION_CONTROL_COLLECTION_CHECKPOINT` supply separate read-only dashboard information.
4. Enable `MISSION_CONTROL_REVIEWS_ENABLED=true` only for the intended deployment after checking the bindings. Keep `MISSION_CONTROL_PILOT_ENABLED` off until the separate worker rollout. Without the review flag the private HTTP and MCP operations are unavailable. The web module starts hidden and can be selected in Empire Apps.
5. Sign in as the enrolled owner. Visit `/mission-control/crafts/artwork-review/queue`. Check the expected batch and originals. Save feedback with pins, reopen the draft and verify version and position. Only submit when the owner intends a real decision and has checked the summary. Check All statuses for the receipt and resulting counts. Stop the rollout by disabling reviews and redeploying. Preserve history and queued work.

## Review contract

HTTP paths are relative to `/api/v1/mission-control`. Browser writes require the configured same origin. MCP tools require an enabled tool and the listed scopes on the active grant. Existing list access gives no review rights. Revoking a grant or disabling the owner blocks further access, including retries. The web Studio is the visual surface.

| Operation                       | HTTP                     | MCP                          | Scopes                       |
| ------------------------------- | ------------------------ | ---------------------------- | ---------------------------- |
| Queue                           | GET /reviews             | list_artwork_reviews         | reviews:read                 |
| Current snapshot                | GET /reviews/:id         | get_artwork_review           | reviews:read                 |
| Save draft                      | PUT /reviews/:id/draft   | save_artwork_review          | reviews:read, reviews:write  |
| Confirm saved review            | POST /reviews/:id/submit | submit_artwork_review        | reviews:read, reviews:submit |
| Submitted revision instructions | GET /requests/:id        | get_artwork_revision_request | reviews:read                 |

Read the current snapshot before writing. Include its batch ID, snapshot ID, expected revision and a fresh operation UUID. Reuse an operation UUID only to resend an identical request. A conflict requires rereading the review. Drafts carry complete version-bound decisions, general feedback and ordered pins with normalized coordinates. The original bytes remain unchanged.

Final submission requires explicit confirmation, no pending decisions and written instructions for every revision. A single transaction records the submission, receipt, decisions and approval jobs with outbox entries. A mixed review yields one grouped request retrievable by its request ID. Confirmation never edits the saved draft. Automatic dispatch, phone testing, backups and checklist synchronization require separate work and verification.
