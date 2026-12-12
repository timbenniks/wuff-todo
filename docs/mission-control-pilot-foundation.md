# Mission Control pilot foundation

See the [current operator and development guide](mission-control-review-pilot.md) for the combined PR, Neon migration status and release checks.

## Implemented behavior

- Mixed batch review plans contain export work only for newly approved versions. Approve All leaves existing revision requests in place. The owner can explicitly supersede an earlier approval.
- The PostgreSQL review adapter serializes operation IDs and locks the batch. It rechecks admission and ownership before replaying a receipt. Decisions, export jobs, dispatch outbox entries and the receipt commit together. Decision rows keep the actor, operation ID and batch revision as review evidence.
- The worker claims a bounded lease, checks that the exact source version and approval still apply, and validates the lease and approval again before committing verification. An interrupted or transiently unavailable export can be recovered. A superseded or stale lease cannot publish.
- Versioned PNG recipes support explicit output paths and crops for app icons and standard and foldable wallpapers. The renderer verifies the original source digest, stages the outputs, then checks the exact file set, output digests, format, dimensions, transparency and embedded colour profile on readback. The manifest records the pinned version, recipe revision, resolved crops and renderer versions.
- The private Blob adapter requires a matching explicit pilot store and token and rejects the shared environment's Blob store. Source reads stay in the exact version's private path and are byte-bounded. Export writes do not overwrite existing objects. Verification reads from the origin. Backup and phone testing remain separate.
- The outbox can send deduplicated wake-ups through the `snowy-cabin-pilot` queue on Wuff's existing QStash account. The internal export callback is disabled by default and verifies signed payloads against the explicitly configured pilot HTTPS URL before trying the pilot database or Blob store. It responds with a retryable status for a busy worker or transient storage failure. Scheduling a recovery sweep and invoking dispatch from the approval surfaces remain deployment work.

## Worker configuration

The existing Wuff production project supplies Vercel OIDC, Neon Auth and Wuff's shared QStash account. The dedicated private Blob store isolates artwork from task images. The callback requires production mode and an exact HTTPS match between MISSION_CONTROL_PILOT_ORIGIN and WUFF_ORIGIN. The worker verifies QSTASH_CURRENT_SIGNING_KEY or QSTASH_NEXT_SIGNING_KEY against the callback URL. The dispatch adapter takes the QStash base URL and token explicitly. Keep the dedicated queue separate from reminders. The shared account also shares quota and key rotation.

Use the restricted Neon login for the pilot schema. The separate Drizzle migration schema includes pilot objects without adding them to the shared runtime registry. Check actual deployment credentials, grants and timeouts before enabling workers. Never use the operator connection at runtime.
