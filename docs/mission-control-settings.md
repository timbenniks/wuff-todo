# Mission Control workspace settings

## Feature brief

Follow root and apps/web AGENTS.md. Use the existing Empire settings panel so each member can choose a Todo list and a verified collection independently. Remove deployment-level business data. Keep the approved studio design, existing URLs, immutable private artwork, review permissions and job boundaries.

- [ ] Choose or clear an accessible list without affecting any tasks or other users.
- [ ] Select an owned, verified collection without linking it to unrelated review batches.
- [ ] Reject stale writes, cross-account references and revoked list access.
- [ ] Verify first use, retries, HTTP and MCP parity and mobile layout.

## Scope

Mission Control contracts, module manifest, shared domain, Neon tables and Drizzle migration, web settings and workspace, authenticated adapters and offline import. No production writes or worker changes. Tim reviews migration, permissions and private import before rollout.

## API, MCP and connections

GET/PUT /api/v1/mission-control/settings and get_mission_control_settings / update_mission_control_settings use the same domain and explicit settings permissions plus lists:read. Existing grants must not gain access. Text choices and IDs suffice for MCP. No embedded editor, external provider or connection changes.

## Unit tests

- `tests/mission-control-settings.test.ts` covers revoked selections, strict requests, version conflicts, consent, disabled tools, adapter parity with a stub service, cross-origin rejection and mismatched artwork.
- `tests/mission-control-settings-ui.test.ts` mounts the real panel with a synthetic API in Chromium. It checks keyboard use, long titles, clearing a source, operation ID reuse after a lost response and 320, 390 and 1280 pixel viewports.
- `tests/mission-control-settings.integration.test.ts` requires the existing isolated Neon development endpoint and migration 0024. It covers shared list revocation, cross-owner access, receipt replay and competing writes. Never run this suite against production.

## Preview

No isolated Neon backend confirmed. No production test writes.

## Verification

Local typecheck and production build passed. Both settings suites passed. The full local suite lacked the named Chrome executable for ten existing tests. All ten passed separately using installed Chromium. The archive import matched 25 versions offline without contacting storage or Neon. See the PR for current CI.

## Rollout and remaining risks

1. Confirm the isolated development connection, apply the reviewed additive migration there and run the integration suite. Verify signed-in HTTP and MCP reads, changes, revocation and retries against the same account. Verify a separate user sees no private collection data.
2. With Tim’s explicit operational approval, apply 0024 before deploying the code. A release without the tables will break workspace reads. Deploy via the normal main branch workflow. No business-data environment values are required.
3. Choose a list from Settings → Mission Control → Workspace and verify the live tasks. The selection starts empty by design. Confirm a second device reads the same saved choice.
4. Follow [private artwork activation](mission-control-artwork.md) separately. Select the verified import and compare progress and image versions. This does not enroll review batches or start workers. Automated synchronization, new collection authoring and review-worker activation remain separate.
5. For rollback, revert the release and retain additive tables, private files and existing production configuration. Do not drop data.

## Review findings

Pending.
