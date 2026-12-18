# 0031 — Admins read every user's harvest control rule configurations, read only

**Status:** Accepted 2026-12-18 (user); amends the "no admin routes" part of [0024](0024-harvest-control-rules-only-per-user-no-defaults.md)
**Date:** 2026-12-18
**Related:** [features/harvest-control-rules](../features/harvest-control-rules/README.md), [features/backend-console](../features/backend-console/README.md), [0005](0005-authorization-roles-and-ownership.md), [0024](0024-harvest-control-rules-only-per-user-no-defaults.md), [0025](0025-several-named-hcr-configurations-per-scenario-in-jsonb.md)

## Context

- ADR 0024 (2026-11-16) removed the scenario defaults and with them every
  admin HCR route: each configuration has an owner, and only the owner reads
  or changes it (ADR 0005: someone else's is a `404`).
- The user, 2026-12-18: admins must be able to see every user's harvest
  control rules, to check what people have saved. The request is to see, not
  to change.
- Experiments already copy the rules they ran with into their stored
  request, and admins already see every experiment (`/api/v1/admin/queue`).
  A configuration that was never run is visible to nobody but its owner.
  **Read from source** (`hcr/service.py`, `experiments/router.py`).

## Decision

1. `GET /api/v1/admin/hcr-configurations`, admin only (`AdminUser`), lists
   every user's configurations with their rules, by username, scenario and
   name (then id, so no row moves between pages). Optional filters:
   `scenario_name` and `owner_id`. Paged like the other admin lists:
   `page` (from 1) and `size` (1 to 200, default 50); the answer is
   `{items, total, page, size}`, empty past the last page. Added the same day
   at the user's request (2026-12-18).
2. Each item is a configuration as its owner sees it (`HcrConfigurationOut`,
   biomass in kg) plus `owner_id`, `owner_username` and `catalog_read`.
3. A scenario whose catalog cannot be read (the controller no longer has the
   scenario, or is unreachable) does not fail the list: its configurations
   are listed with `catalog_read: false`, and their rules have
   `eligible: false`, `kind: species` and no `species_name`.
4. Read only. The owner routes under
   `/api/v1/scenarios/{name}/hcr-configurations` stay owner-only: an admin
   still gets `404` on someone else's configuration and cannot change or
   delete it. Reads are not audited, as for the other admin lists.
5. The backend console shows the list in its Harvest control rules tab
   ("Every user's (read only)"), for admins only.

## Why

- It is what the user asked for: admins see, owners edit.
- One list with filters serves both "everything" and "this user's". Unlike
  a user's own list (at most 50 per scenario, `MAX_CONFIGURATIONS`), it grows
  with the number of users, and each configuration carries its rules, so it is
  paged from the start: adding paging later would change the answer's shape.
  `page`, `size` and `{items, total, page, size}` are what
  `/api/v1/admin/audit-events` and `/api/v1/species` already use.
- Only the page's scenarios have their catalog read, so a page costs at most
  one catalog per scenario (three today), cached by the catalog service.
- Keeping the owner routes owner-only keeps ADR 0005's ownership scope where
  it is; an admin route that could change rules would need an audit trail and
  would let an admin silently change what a user runs, which ADR 0024 set out
  to prevent.
- Listing stored values even when the catalog cannot be read means a
  controller outage or a removed scenario does not hide data from an admin.

## Alternatives considered

| Option | Why not |
| --- | --- |
| Let admins through the owner routes (`GET …/hcr-configurations/{id}` for any owner) | Changes ADR 0005's scope for every route of the area; the list would still need a new route to find other users' ids |
| Admins can also edit and delete other users' configurations | Not asked for; would need auditing, and would let an admin change what a user runs without them knowing |
| One admin route per scenario (`/api/v1/admin/scenarios/{name}/hcr-configurations`) | The console wants every scenario at once; a `scenario_name` filter gives both |
| Fail the whole list (`503`) when one scenario's catalog cannot be read | One broken scenario would hide every other user's data |
| No paging (the first version, 2026-12-18) | The answer grows with every user; the user asked for paging the same day |
| Cursor (keyset) paging | The order is by username, scenario and name, so a cursor needs all four values; offset paging is what the other admin lists use, and the table is small enough that the offset costs nothing |

## Consequences

- ADR 0024's "no admin routes" now means no admin route that writes HCRs and
  no scenario defaults; the ADR index says so.
- The admin list scans `hcr_configurations` and counts it on every page (no
  index serves the unfiltered query or the username order); fine at tens of
  thousands of rows. The `owner_id` filter uses the leading column of
  `hcr_configurations_name_uq`.
- The frontend (phase 10) can add an admin view from the same route.
