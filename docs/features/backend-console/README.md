# Backend console

**Status:** Built 2026-11-06 on `develop`, not merged into `main`; species pages, tabs and the experiment tab 2026-11-16; Scenario catalog and Groups import & export tabs 2026-11-27; user management in the Users tab (create, edit role and names, reset password, activate or deactivate, delete) 2026-12-08
**Plan:** none; a helper for phases 3 to 9 of [2026-11-03-monorepo-and-backend](../../plans/2026-11-03-monorepo-and-backend.md)
**ADRs:** [0004](../../decisions/0004-authentication-local-and-oidc.md), [0005](../../decisions/0005-authorization-roles-and-ownership.md), [0006](../../decisions/0006-protocols-rest-sse-grpc.md)
**Changes:** [CHANGELOG.md](CHANGELOG.md)

A small web page that the backend serves itself at `/api/v1/console/`. It has a
sign-in screen (password, and a button per SSO provider) and a home screen
that shows the signed-in user, the scenarios the controller offers and, for
admins, the users, with a form to create a local user and a panel per user to
change role and names, reset the password, activate or deactivate, and delete. Members and admins can use it to try the backend in a
browser, with real cookies, CSRF and SSO redirects, before the phase 10
frontend exists. It is not the product frontend. It only calls the public REST
API and has no endpoints or permissions of its own.

| File | Purpose |
| --- | --- |
| [README.md](README.md) | Use cases, design, decisions, open questions |
| [CHANGELOG.md](CHANGELOG.md) | Dated log of every change made for this feature |

---

## Decisions

| Decision | Why | Recorded in |
| --- | --- | --- |
| Static HTML, CSS and plain JavaScript in the backend package, served with Starlette `StaticFiles` | No build step and no new dependency. The page goes out in the same image as the API | this file |
| Served at `/api/v1/console/` | nginx already forwards `/api/v1/` to the API and `/` to the SPA. Same origin as the API, so the session cookies and CSRF work unchanged | this file |
| The page only calls the existing JSON API (`/api/v1/auth/*`, `/api/v1/scenarios`, `/api/v1/admin/users` (list, create, change, reset password, delete), `/api/v1/species`, `/api/v1/admin/species/*`, `/api/v1/scenarios/{name}/hcr-configurations`, `/api/v1/admin/hcr-configurations`) | It tests the real sign-in flow and cannot do more than the API allows. No second login path to keep secure | this file |
| Strict Content-Security-Policy, no inline script, data written with `textContent` only | User names and e-mails come from SSO providers, so they must never be read as HTML | this file |
| `CONSOLE_ENABLED`, default `true` | Can be turned off where the phase 10 frontend is the only UI | this file |
| Not the phase 10 frontend: no queue, output or admin editing screens, **except** species (a browser for everyone, CSV import and export for admins), the **scenario catalog** (a scenario's entries, functional groups with their species, for everyone; the groups CSV import and export for admins, 2026-11-27) a **New experiment** tab (choose a scenario, set its options and HCRs, load and save named HCR configurations, submit; see and cancel your experiments, open each one's details: the stored request, simulations and events, 2026-11-30) a **Harvest control rules** tab (your configurations in every scenario: view, edit, delete, new; admins also read every user's, 2026-12-18) and, in the Users tab, **user management**: create a local user, change role and names, reset a password, activate or deactivate, delete (2026-12-08) | CLAUDE.md: frontend features wait for phase 10. The user asked for the species pages and the experiment tab on 2026-11-16, for the user management screens on 2026-12-08, and for the Harvest control rules tab and the admins' view of everyone's rules on 2026-12-18, to use these features before phase 10 | this file, CLAUDE.md, [scenario-catalog](../scenario-catalog/README.md#console-pages-user-2026-11-16) |
| The home view is split into tabs, one address each: Home (account, scenarios), New experiment, Species, Scenario catalog, Harvest control rules, and for admins Users, Species import & export and Groups import & export (`#/home`, `#/experiments`, `#/species`, `#/catalog`, `#/hcr`, `#/users`, `#/species-import`, `#/groups-import`); a tab loads its data when opened | Asked by the user, 2026-11-16, to keep each subject on its own page. One page with hash addresses keeps one sign-in and session code, the Back button and links work, and nothing loads that is not shown. Rejected: one HTML file per page (sign-in, refresh and header repeated) | this file |
| Users tab: a **New local user** form above the list, and one **Manage** button per user that opens a panel under the row with three boxes: **Details** (role, first, last and display name; only changed fields are sent), **Password** (local users; new password with a "must change" box, checked by default as in the API) and **Access** (Activate or Deactivate, Delete user) | Asked by the user, 2026-12-08. One button per row keeps the table inside the card (four buttons per row did not fit at 1280 px); the panel under the row keeps the list in view, as the experiment details do. Rejected: a dialog (no other part of the console has one) and a separate tab per user. The "must change" defaults match the API, so the console never weakens a password by accident | this file |
| On the admin's own row only names can change: the role is locked, and there is no password, deactivate or delete. An SSO user's role and names are shown disabled, with no password box | A reset or deactivation would end the admin's own session, demoting yourself loses the page mid-task, and the API refuses deleting or deactivating yourself; the own password is changed on the Home tab. SSO values come from the provider at every sign-in (ADR 0005, 0016); the API refuses those changes too | this file |
| Deactivate and Delete ask first (`window.confirm`); Delete's question says it cannot be undone, what is removed and that experiments stay. Activate does not ask | Both end sessions at once and Delete cannot be undone. `confirm` is what the experiment Cancel already uses; a typed confirmation was rejected as more than a helper console needs. The API's refusal (unfinished experiments, last admin) is shown in the Access box | this file |
| Harvest control rules tab: a list of boxes, one per configuration, with its rules in tonnes, Edit and Delete; Edit opens the box as a form (name, then per rule limit, base, F max, start year and Remove, then a picker of the scenario's eligible entries not yet in it); one editor open at a time; Save sends the whole set (`PUT`, or `POST` for New). The Scenario filter defaults to All (one `GET` per scenario); New needs one scenario. Admins get a Show picker: Mine, or Every user's (read only), which adds the owner, has no buttons and is paged (20 a page, Previous and Next). New rows start empty, not from the controller's defaults | Asked by the user, 2026-12-18 ("each user's own", then admins see all). Boxes rather than one flat table: each configuration's rules form a table of their own. Read-only for admins because the API is (ADR 0031). Rejected: prefilling defaults here (one more controller call per scenario; the New experiment form already does it) | this file, [ADR 0031](../../decisions/0031-admins-read-every-users-hcr-configurations.md) |
| Session: 15-minute access cookie, refreshed once through `POST /auth/refresh` when a call returns 401 | Same rules as the future frontend (ADR 0004) | [ADR 0004](../../decisions/0004-authentication-local-and-oidc.md) |

---

## Use cases

```mermaid
flowchart LR
    member(("Member"))
    admin(("Admin"))
    idp(("SSO provider"))
    subgraph system [Backend console]
        uc1(["Sign in with password"])
        uc2(["Sign in with SSO"])
        uc3(["Change a temporary or own password"])
        uc4(["See own account"])
        uc5(["See scenarios"])
        uc6(["Manage users: list, create, edit, reset password, deactivate, delete"])
        uc7(["Sign out"])
        uc8(["Browse species: search, filter, sort"])
        uc10(["Configure and submit an experiment, see, cancel and inspect mine"])
        uc9(["Import and export species (CSV)"])
    end
    member --> uc1
    member --> uc2
    member --> uc3
    member --> uc4
    member --> uc5
    member --> uc7
    member --> uc8
    member --> uc10
    admin --> uc6
    admin --> uc9
    uc2 --- idp
```

Admins can do everything members can. The users, the species import and the
groups import are limited to admins, and the API checks that, not the page.

| Use case | Actor | Pre-conditions | Main flow | Failure cases |
| --- | --- | --- | --- | --- |
| Sign in with password | Any local user | Console enabled | Login and password → `POST /auth/login` → home | 401 wrong credentials, 403 inactive, 429 with the wait in seconds: the API's message is shown on the form |
| Sign in with SSO | Any SSO user | Provider configured | Button → `GET /auth/sso/<key>/login?next=/api/v1/console/` → provider → callback → back on the console, signed in | The callback's errors (400, 403, 502) are JSON from the API, not a page (open question) |
| Change password | Local user | Signed in | Current and new password → `POST /auth/password`. If the account must change its password, nothing else is shown until it is done | 401 wrong current password, 422 weak password |
| See own account | Any | Signed in | `GET /auth/me`: name, e-mail, username, role and where it comes from, account kind, last sign-in, sign-in count | Session ended → sign-in screen |
| See scenarios | Any | Signed in, password changed | `GET /scenarios` | 503 controller unavailable: shown in the section |
| See users | Admin | Signed in as admin | `GET /admin/users?size=50`: name, username, e-mail, role, account, active, must change password, last sign-in | Members do not see the tab |
| Create a local user | Admin | Users tab | E-mail, username, first and last name, display name (optional), role, password, "must change this password at first sign-in" (checked by default) → `POST /admin/users` → notice and the list reloads | Duplicate e-mail or username → 409, weak password → 422 `weak_password`, a field that fails the schema → 422 with the field named: the API's message is shown on the form |
| Edit role and names | Admin | Users tab → Manage | Change role (not for SSO users or yourself) or first, last or display name (not for SSO users) → **Save details** → `PATCH /admin/users/{id}` with only the changed fields → notice, list reloads, panel stays open | Nothing changed or an empty name → said in the box, nothing sent; last admin → 409 `last_admin` |
| Reset a password | Admin | Users tab → Manage, a local user other than themself | Password, "must change this password at the next sign-in" (checked by default) → `POST /admin/users/{id}/reset-password` → notice, the user's sessions end | Weak password → 422; SSO-only users have no Password form (the API would answer 409 `no_local_password`) |
| Deactivate or activate | Admin | Users tab → Manage, not themself | **Deactivate** → confirm → `PATCH {is_active: false}`, their sessions end; **Activate** → `PATCH {is_active: true}` | Last active admin → 409 |
| Delete a user | Admin | Users tab → Manage, not themself | **Delete user** → confirm → `DELETE /admin/users/{id}` → notice, the user leaves the list, the panel closes | Unfinished experiments → 409 `user_has_unfinished_experiments` ("cancel them first"); last active admin → 409 |
| Sign out | Any | Signed in | `POST /auth/logout` with the CSRF header → sign-in screen | Already ended → sign-in screen anyway |

---

## Current state

**Read from source**, 2026-11-06.

- [console/__init__.py](../../../apps/backend/src/surimi_backend/console/__init__.py)
  mounts `console/static/` at `/api/v1/console/` when `CONSOLE_ENABLED` is
  true. It adds the security headers to every file it serves, redirects
  `/api/v1/console` and `/` to `/api/v1/console/`, and leaves all of this out
  of the OpenAPI document.
- [static/index.html](../../../apps/backend/src/surimi_backend/console/static/index.html),
  [app.js](../../../apps/backend/src/surimi_backend/console/static/app.js),
  [style.css](../../../apps/backend/src/surimi_backend/console/static/style.css):
  the page.

---

## Target behaviour

### Static files in the backend, not server-side templates

The console is three static files. The browser does the rendering and calls
the JSON API with `fetch`. **Why:** the API already has every route the page
needs, with the CSRF double submit built for a browser. Static files add no
dependency and no build step.

Rejected:
- **Jinja2 templates with HTML form posts.** A new dependency, and a form post
  sign-in would be a second login path with its own CSRF handling next to
  `POST /auth/login`.
- **A route in the React app.** That is phase 10 work, and it would not test
  the backend on its own.
- **FastAPI's `/api/v1/docs` (Swagger UI) only.** It cannot follow the SSO
  redirect and back, and it does not send the CSRF header from the cookie, so
  cookie sessions cannot be tried with it.

### Path `/api/v1/console/`

**Why:** in compose the browser talks to nginx. nginx sends `/api/v1/` to the
API and everything else to the SPA, so this path works with no nginx change.
Because the page has the same origin as the API, the `SameSite=Lax` cookies and
the readable `surimi_csrf` cookie work as they will for the frontend. The
rejected option was `/console/`, which would need its own nginx `location`.

The redirect from `/api/v1/console` to `/api/v1/console/` is relative
(`Location: /api/v1/console/`). Starlette's own slash redirect builds an
absolute URL from the `Host` header, and nginx forwards `$host` without the
port, which would send the browser to `http://localhost/` instead of
`http://localhost:18080/`. `/` redirects to the console as well. This only
matters when the API is opened directly (`http://127.0.0.1:18082/`), because
nginx serves `/` itself.

### Security headers

Every console response carries:

| Header | Value | Why |
| --- | --- | --- |
| `Content-Security-Policy` | `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` | Only the console's own script runs and it talks only to its own origin. Stops injected script and framing (clickjacking) |
| `X-Content-Type-Options` | `nosniff` | Files are used only as the type they are served as |
| `Referrer-Policy` | `same-origin` | The console URL is not sent to SSO providers or other sites |
| `Cache-Control` | `no-cache` | A new image's page is used right away; the browser revalidates with the ETag |

The script never builds HTML from data. Every value goes into the page through
`textContent`.

### Session handling in the page

- On load: `GET /auth/me`. A 401 leads to one `POST /auth/refresh` with the
  CSRF header, then a second `GET /auth/me`. If that also fails, the sign-in
  screen is shown.
- Any other call that returns 401 also refreshes once and retries. The calls
  that use 401 for something else are excluded: login, refresh, and password
  change (wrong current password).
- Requests that change data (`POST`) copy the `surimi_csrf` cookie into the
  `X-CSRF-Token` header (ADR 0004).
- If `must_change_password` is set, only the password form is shown. The API
  refuses everything else with 403 `password_change_required` until the
  password is changed.

### `CONSOLE_ENABLED`

Default `true`, including in compose. **Why:** in phases 3 to 9 the console is
the only way to try sign-in in a browser. Production can set it to `false`
once the frontend is live. The page grants nothing the API does not already
allow, so leaving it on costs nothing. The rejected option was default
`false`, which would need an extra step on every local setup just to see the
sign-in.

---

## Flows

### Password sign-in

```mermaid
sequenceDiagram
    actor U as User
    participant B as Browser (console)
    participant N as nginx
    participant A as API
    participant P as PostgreSQL
    U->>B: open /api/v1/console/
    B->>N: GET /api/v1/console/
    N->>A: GET /api/v1/console/
    A-->>B: index.html, app.js, style.css (CSP)
    B->>A: GET /api/v1/auth/me (via nginx)
    A-->>B: 401 not_authenticated
    B->>A: GET /api/v1/auth/providers
    A-->>B: SSO buttons
    U->>B: login and password
    B->>A: POST /api/v1/auth/login
    A->>P: check password, create session
    A-->>B: 200 UserOut, Set-Cookie access, refresh, csrf
    B->>A: GET /api/v1/scenarios, GET /api/v1/admin/users (admin)
    A-->>B: data for the home screen
```

Every call after the page load goes through nginx like the first one. The page
holds no token: the cookies are HttpOnly and the browser sends them.

### SSO sign-in

```mermaid
sequenceDiagram
    actor U as User
    participant B as Browser (console)
    participant A as API
    participant K as SSO provider
    U->>B: click the provider button
    B->>A: GET /api/v1/auth/sso/keycloak/login?next=/api/v1/console/
    A-->>B: 302 to the provider, flow cookie
    B->>K: sign in
    K-->>B: 302 to /api/v1/auth/sso/keycloak/callback?code&state
    B->>A: callback with the flow cookie
    A->>K: token exchange
    A-->>B: 302 to PUBLIC_BASE_URL + /api/v1/console/, session cookies
    B->>A: GET /api/v1/auth/me
    A-->>B: 200 UserOut
```

`next` is checked by `safe_next` (a local path only). The user comes back to
`PUBLIC_BASE_URL`, so SSO through the console works only when the console is
opened on that origin (nginx in compose: `http://localhost:18080`).

---

## API

No new API endpoints. The console's own paths are left out of the OpenAPI
document.

| Method | Path | Role | Response |
| --- | --- | --- | --- |
| GET | `/api/v1/console/` (and its files) | public | The page; 404 when `CONSOLE_ENABLED=false` |
| GET | `/api/v1/console` | public | 307 to `/api/v1/console/` |
| GET | `/` | public | 307 to `/api/v1/console/` (direct access to the API only) |

The page calls: `GET /auth/me`, `GET /auth/providers`, `POST /auth/login`,
`POST /auth/refresh`, `POST /auth/logout`, `POST /auth/password`,
`GET /auth/sso/<key>/login`, `GET /scenarios`, `GET /admin/users`,
`POST /admin/users`, `PATCH /admin/users/{id}`,
`POST /admin/users/{id}/reset-password`, `DELETE /admin/users/{id}`.

---

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `CONSOLE_ENABLED` | `true` | Serve the console at `/api/v1/console/` |

`COOKIE_SECURE=false` is needed on plain http (compose default). Browsers drop
`Secure` cookies on `http://`, and the console then signs in and immediately
loses the session.

---

## Where the changes are

| Area | File | Change |
| --- | --- | --- |
| Backend | `apps/backend/src/surimi_backend/console/__init__.py` | Mount, security headers, redirects |
| Backend | `apps/backend/src/surimi_backend/console/static/` | `index.html`, `app.js`, `style.css` |
| Backend | `apps/backend/src/surimi_backend/core/config.py` | `console_enabled` |
| Backend | `apps/backend/src/surimi_backend/main.py` | `install_console(app, settings)` |
| Tests | `apps/backend/tests/test_console.py` | Files, headers, redirects, off switch, not in OpenAPI |
| Deploy | `deployments/compose.yml`, `deployments/.env.example` | `CONSOLE_ENABLED` |

---

## Observability

Nothing new. Requests to the console show up in the normal request logs, and
sign-ins are recorded by the auth routes (`login_events`, audit).

---

## How to test

1. `docker compose -f deployments/compose.local.yml up -d`, with `ADMIN_*` set in
   `deployments/.env` (or `--profile keycloak` for SSO).
2. Open `http://localhost:18080/api/v1/console/`.
3. Sign in as the admin: the home screen shows the account and the scenarios.
   In the Users tab, create a local user with "must change" unchecked, sign
   out and sign in as that user: the home screen opens with no password form.
   With **Manage** on another user: change the name, deactivate and activate,
   reset the password, then delete (it is refused while they have a running
   experiment). Sign out.
4. With Keycloak: click the Keycloak button and sign in as `alice` (admin) or
   `bob` (member). You land back on the console, signed in. `carol` gets the
   API's 403 `no_access`.
5. Unit tests: `cd apps/backend && uv run pytest tests/test_console.py`.

---

## What has been verified

See the newest entry in [CHANGELOG.md](CHANGELOG.md).

---

## Open questions

| Question | Who |
| --- | --- |
| SSO callback errors (`no_access`, `email_taken`, `sso_failed`) are JSON from the API. Should the callback redirect to `next` with an error code instead, so the console and the phase 10 frontend can show a message? That changes the auth API, so it belongs to auth-and-users | User |
| Keep the console after phase 10 (as an ops tool, switched off in production), or remove it? | User, at phase 10 |
