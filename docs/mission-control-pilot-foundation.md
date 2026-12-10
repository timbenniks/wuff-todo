# Mission Control synthetic pilot foundation

The synthetic Snowy Cabin pilot needs exact-version batch decisions and deterministic export verification. This draft builds the rules in the Mission Control domain package against synthetic bytes. The pilot deployment, dedicated database role and schema, private Blob store, queue, and test identities must be verified before an integration run.

## Acceptance

- The owner can approve one exact version and request revisions on a companion in the same submission. Only newly approved versions produce export work. Approve All leaves existing revision requests alone.
- A stale or invalid submission produces no decisions or export work. A recipe revision and source digest are pinned for each export.
- PNG outputs can be rendered from approved immutable bytes, then read back and verified against their expected paths, crop, dimensions, format, transparency, colour profile and digests.
- A mismatch or incomplete export produces no verified manifest. Backup and phone testing are independent.

## API, MCP and connections

The foundation has no persistent entry points. The next slice will map review submission to one transactional domain operation used by the web/API and the Mission Control MCP decision tools. A worker will claim the persisted export job, stage artifacts, verify readback, and commit its evidence. Authorized HTTP and MCP reads will expose the same workflow state. Owner decisions require a dedicated consent scope and explicit confirmation in MCP. The owner reviews images in the web studio, while tools support exact-version reads and a browser handoff without an embedded review UI in the pilot.

No production data, deployment or provider operations are part of this source draft. Hosted ChatGPT, cross-surface parity and operational isolation remain integration gates.
