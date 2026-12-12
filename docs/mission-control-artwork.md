# Restore Mission Control artwork

Restore the approved Daylight and Midnight design and the existing collection independently of the review queue. Keep private assets outside the public repository. Existing approvals must never create pending reviews, export jobs or new decisions.

- [ ] Verify approved originals against the private catalog and dated checklist.
- [ ] Deliver the collection cover, five preview tiles and full gallery to the configured owner.
- [ ] Keep the task list independent of gallery availability.
- [ ] Verify both themes and gallery access on the signed-in deployment.

## Cloud preparation

Use the approved private archive only. From the repository root run `node --import tsx scripts/mission-control/prepare-gallery.mjs /private/archive /private/new-output`. Keep both paths outside Git. The archive contains the theme derivatives, version catalog, thumbnails and originals. Its parent holds the dated collection evidence used by the existing verifier. The command checks the original digests, approval and checklist counts, matching thumbnail names and image headers. It writes no database records and sends no network requests.

The output has two parts. Only the `mission-control/` folder belongs in the dedicated **private** store. The separate `private-config.json` contains source links and must stay private. It starts with a null owner, which prevents activation.

## Activation after Tim's approval

1. Confirm the intended Wuff owner ID, current approved collection checkpoint and dedicated private Vercel store. Verify `MISSION_CONTROL_BLOB_STORE_ID` and function OIDC access on the production project. Never substitute the shared task attachment store.
2. Check existing objects against the package. Upload missing files at their exact paths with no random suffix. Stop on mismatched existing files. The 16 theme and cover assets use the existing signed-in decoration route. Test the Daylight and Midnight headers, sidebar, cat, footer and cover. No review setting is needed.
3. Before deploying the new code, apply reviewed migration 0024 through the shared migration chain. It creates empty tables. Preserve any previous private configuration for rollback. The workspace no longer reads deployment variables for business data. Users select their own list in Settings → Mission Control → Workspace.
4. Store the verified gallery under `mission-control/galleries/<sha256>.json` in the dedicated private store. Run `node --import tsx scripts/mission-control/import-gallery.mjs /private/archive /private/prepared` to recheck the package offline. Set the confirmed Wuff owner ID only in the private import file outside Git. Keep this file and the matching evidence private.
5. For an explicitly authorized import, use the approved database connection and private store credentials. Append `--apply <confirmed-owner-id>` to the verification command. The importer requires an exact owner match, an enabled account and a verified remote object. It inserts the dated collection and approved versions in a transaction. A duplicate or conflicting import stops without overwriting existing records. No tasks, preferences, review decisions or jobs are created.
6. Have the owner select the dated collection under Workspace. Verify thumbnails, counts, links and both themes. Check a different account cannot see the collection. Clear the selection to hide it. For code rollback retain the tables and immutable objects, and revert the deployment. Never reassign a private gallery to recover from a display problem.

The snapshot is read only on the two collection pages. It contains compact WebP thumbnails and exact version identifiers. It does not include original bytes, reference art, draft decisions or the rehearsal batch. An inaccessible or mismatched snapshot leaves the existing unavailable state intact. This is a dated view, with no background synchronization.
