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

Planned coverage includes authorization, missing selections, stale versions, import validation and adapter parity.

## Preview

No isolated Neon backend confirmed. No production test writes.

## Verification

Pending.

## Review findings

Pending.
