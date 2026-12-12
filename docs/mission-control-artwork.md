# Restore Mission Control artwork

Restore the approved Daylight and Midnight design and the existing collection independently of the review queue. Keep private assets outside the public repository. Existing approvals must never create pending reviews, export jobs or new decisions.

- [ ] Verify approved originals against the private catalog and dated checklist.
- [ ] Deliver the collection cover, five preview tiles and full gallery to the configured owner.
- [ ] Preserve the existing list checkpoint when no verified gallery is available.
- [ ] Verify both themes and gallery access on the signed-in deployment.

## Cloud preparation

Use the approved private archive only. From the repository root run `node --import tsx scripts/mission-control/prepare-gallery.mjs /private/archive /private/new-output`. Keep both paths outside Git. The archive contains the theme derivatives, version catalog, thumbnails and originals. Its parent holds the dated collection evidence used by the existing verifier. The command checks the original digests, approval and checklist counts, matching thumbnail names and image headers. It writes no database records and sends no network requests.

The output has two parts. Only the `mission-control/` folder belongs in the dedicated **private** store. The separate `private-config.json` contains source links and must stay private. It starts with a null owner, which prevents activation.

## Activation after Tim's approval

1. Confirm the intended Wuff owner ID, current approved collection checkpoint and dedicated private Vercel store. Verify `MISSION_CONTROL_BLOB_STORE_ID` and function OIDC access on the production project. Never substitute the shared task attachment store.
2. Check existing objects against the package. Upload missing files at their exact paths with no random suffix. Stop on mismatched existing files. The 16 theme and cover assets use the existing signed-in decoration route. Test the Daylight and Midnight headers, sidebar, cat, footer and cover. No review setting is needed.
3. For the gallery, store the single private snapshot under `mission-control/galleries/<sha256>.json`. Set the exact enabled Wuff user ID in the private configuration and bind the JSON as the server-only `MISSION_CONTROL_GALLERY` value. Never use a public-prefixed variable. If there is a separate list checkpoint, reconcile its collection, date and count before enabling. The existing list checkpoint takes precedence.
4. Redeploy after review. As the configured owner, verify Collections, the five-image preview and the complete Artwork tab. Check both themes on small and large displays. Confirm a different account receives no gallery thumbnails and a signed-out request cannot load decorations. Compare the count and names to the dated approval record. Review drafts and submission remain independent.
5. Roll back by removing the gallery binding or restoring its previous value and redeploying. Retain the immutable snapshot. The existing list and review workflow continue independently.

The snapshot is read only on the two collection pages. It contains compact WebP thumbnails and exact version identifiers. It does not include original bytes, reference art, draft decisions or the rehearsal batch. An inaccessible or mismatched snapshot leaves the existing unavailable state intact. This is a dated view, with no background synchronization.
