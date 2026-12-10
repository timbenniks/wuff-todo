# Mission Control synthetic pilot foundation

The synthetic Snowy Cabin pilot needs exact-version batch decisions and deterministic export verification. This draft builds those rules in the Mission Control packages with synthetic bytes. The pilot deployment, dedicated database role and schema, private Blob store, queue, and test identities must be verified before an integration run.

## Implemented behavior

- Mixed batch review plans contain export work only for newly approved versions. Approve All leaves existing revision requests in place. The owner can explicitly supersede an earlier approval.
- The review service rechecks admission and ownership through the transaction adapter before replaying a receipt. Reusing the same operation ID with a changed request conflicts. Batch changes, export jobs, dispatch outbox entries, audit events and receipts are required to commit together through that adapter.
- Versioned PNG recipes support explicit output paths and crops for app icons and standard and foldable wallpapers. The renderer verifies the original source digest, stages the outputs, then checks the exact file set, output digests, format, dimensions, transparency and embedded colour profile on readback. The manifest records the pinned version, recipe revision, resolved crops and renderer versions.
- The private Blob staging adapter requires an explicit matching pilot store and token, rejects the shared environment's Blob store, disables overwrites and reads back from origin. Backup and phone testing are outside the export operation.

## API, MCP and connections

The foundation has no persistent entry points. The next slice will provide the concrete database transaction adapter and map review submission to one domain operation used by the web/API and the Mission Control MCP decision tools. A worker will claim the persisted export job, stage artifacts, verify readback, and commit its evidence. Authorized HTTP and MCP reads will expose the same workflow state. Owner decisions require a dedicated consent scope and explicit confirmation in MCP. The owner reviews images in the web studio, while tools support exact-version reads and a browser handoff without an embedded review UI in the pilot.

No production data, deployment or provider operations are part of this source draft. Hosted ChatGPT, cross-surface parity and operational isolation remain integration gates.

## Unit tests

`tests/mission-control-pilot.test.ts` covers mixed decisions, Approve All, owner access, stale snapshots, receipt replay, conflicts, rollback and revocation using a synthetic transaction adapter. Export checks use PNG bytes written to a temporary directory, including retry, mismatched source and outputs, path collisions, colour profile, alpha, and crop placement after orientation. Blob configuration and readback use mocked provider calls. No test establishes production access or database isolation.
