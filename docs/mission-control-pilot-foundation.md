# Mission Control synthetic pilot foundation

The synthetic Snowy Cabin pilot needs exact-version batch decisions and deterministic export verification. The draft includes the isolated database migration, review transaction, durable outbox and export worker. Its end-to-end persistence test runs on a disposable local PostgreSQL database with synthetic bytes. The pilot deployment, dedicated runtime database role, private Blob store, queue and test identities must be verified before an integration run against the intended pilot environment.

## Implemented behavior

- Mixed batch review plans contain export work only for newly approved versions. Approve All leaves existing revision requests in place. The owner can explicitly supersede an earlier approval.
- The PostgreSQL review adapter serializes operation IDs and locks the batch. It rechecks admission and ownership before replaying a receipt. Decisions, export jobs, dispatch outbox entries and the receipt commit together. Decision rows keep the actor, operation ID and batch revision as review evidence.
- The worker claims a bounded lease, checks that the exact source version and approval still apply, and validates the lease and approval again before committing verification. An interrupted or transiently unavailable export can be recovered. A superseded or stale lease cannot publish.
- Versioned PNG recipes support explicit output paths and crops for app icons and standard and foldable wallpapers. The renderer verifies the original source digest, stages the outputs, then checks the exact file set, output digests, format, dimensions, transparency and embedded colour profile on readback. The manifest records the pinned version, recipe revision, resolved crops and renderer versions.
- The private Blob adapter requires a matching explicit pilot store and token and rejects the shared environment's Blob store. Source reads stay in the exact version's private path and are byte-bounded. Export writes do not overwrite existing objects. Verification reads from the origin. Backup and phone testing remain separate.
- The outbox can send deduplicated wake-ups through the `snowy-cabin-pilot` queue on Wuff's existing QStash account. The internal export callback is disabled by default and verifies signed payloads against the explicitly configured pilot HTTPS URL before trying the pilot database or Blob store. It responds with a retryable status for a busy worker or transient storage failure. Scheduling a recovery sweep and invoking dispatch from the approval surfaces remain deployment work.

## Production isolation and operator handoff

The [generated Drizzle migration](../packages/db/migrations/0022_mission_control_pilot.sql) creates only `mission_control_pilot` objects. It adds no tables or state to existing Wuff and Neon Auth schemas. Tim must review the exact migration and verify production migration history through 0021 before an operator applies 0022 with the existing direct-connection Drizzle runner. The [runtime grants](../scripts/mission-control/grant-pilot-runtime.sql) are applied by the operator after creating an ordinary login role named `mission_control_pilot_runtime` with SQL. Keep passwords in secret bindings. Provision the role without inherited administrative or broad read/write grants. The grant script does not change any shared-schema grants.

| Pilot setting                                                           | Expected value                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MISSION_CONTROL_DATABASE_URL`                                          | Neon connection for `mission_control_pilot_runtime` with TLS. The application rejects other roles, schema/database create permissions and table access outside the pilot schema. The migration operator uses a separate connection. |
| `MISSION_CONTROL_PILOT_ORIGIN`, `WUFF_ORIGIN`                           | Both `https://wuff-todo.vercel.app`: the pilot runs inside the existing Wuff project. The QStash callback is `/api/internal/mission-control-pilot/exports`.                                                                         |
| `MISSION_CONTROL_BLOB_STORE_ID`, `MISSION_CONTROL_BLOB_TOKEN`           | Dedicated private Vercel Blob store ID and matching server-side read/write token. Leave the existing Wuff Blob store bindings separate.                                                                                             |
| `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Existing Wuff QStash bindings, shared with reminders. No pilot-specific QStash variables.                                                                                                                                           |
| `MISSION_CONTROL_PILOT_ENABLED`                                         | Set to `true` only after verifying the private deployment, restricted grants and storage/queue destinations.                                                                                                                        |

The dispatch adapter accepts the QStash base URL and token explicitly and publishes to its own `snowy-cabin-pilot` queue. The caller that binds those values, invokes dispatch after an approved transaction and runs recovery has not been wired yet. Keep the existing reminder queue and keys separate. The ordinary runtime role cannot alter seeded pilot accounts, batch membership or original version rows. Tim's operator will seed the synthetic records through a reviewed provisioning step once the test identities, source upload path and recipe have been agreed.

## API, MCP and connections

The internal QStash callback handles worker execution only. The owner review UI, authorized HTTP and MCP batch reads and writes, and the isolated Wuff identity and OAuth setup remain next. The web and MCP adapters will call the same transactional review service. Owner decisions require dedicated consent and explicit confirmation in MCP. The owner reviews images in the web studio, while tools support exact-version reads and a browser handoff without an embedded review UI in the pilot.

No production data, deployment or provider operations were performed by this source draft. Hosted ChatGPT, cross-surface parity and operational isolation remain integration gates.

## Verification coverage

- `tests/mission-control-pilot.test.ts` covers mixed decisions, Approve All, owner access, stale snapshots, receipt replay, conflicts, rollback and revocation using a synthetic transaction adapter. Export checks use PNG bytes written to a temporary directory, including retry, mismatched source and outputs, path collisions, colour profile, alpha, and crop placement after orientation.
- `tests/mission-control/worker-delivery.test.ts` covers signed delivery with key rotation, tampering and wrong URL rejection, as well as immutable private source readback with a mocked Blob provider.
- `tests/mission-control/persistence.integration.test.ts` targets a fresh loopback-only PostgreSQL database named `mission_pilot_test`. Start a disposable PostgreSQL 17 container with that database, then set `MISSION_CONTROL_TEST_PORT` to its mapped loopback port and run `node --import tsx --test tests/mission-control/persistence.integration.test.ts`. The test applies only migration 0022 and the runtime grants to the disposable database. It covers denial of shared Wuff and auth access, transaction and outbox persistence, concurrent claim and retry, verified readback through local staging, and cancellation on a superseding review.

## Hosting decision (December 11, 2026)

Tim chose to run the pilot inside the existing `wuff-todo` Vercel project rather than a separate project:

- **Origin:** the pilot uses `https://wuff-todo.vercel.app`. The worker URL check now requires only an exact HTTPS origin.
- **QStash:** the pilot reuses Wuff's QStash account and signing keys. Isolation comes from the separate `snowy-cabin-pilot` queue and URL-bound signatures: a reminder delivery signed with the same keys does not verify on the pilot callback. Reminders and the pilot share quota and key rotation.
- **Blob:** unchanged. The pilot keeps a dedicated private store (`wuff-mission-control-pilot`, Frankfurt) bound as `MISSION_CONTROL_BLOB_*`, because Blob tokens grant whole-store access.
- **Auth:** the pilot uses production Neon Auth. Synthetic pilot identities become production accounts and must be disabled after the pilot.

`MISSION_CONTROL_PILOT_ENABLED` stays unset in production until the restricted grants, storage and queue destinations are verified.
