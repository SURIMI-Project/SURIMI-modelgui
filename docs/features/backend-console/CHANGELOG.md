# Backend console — changelog

Every change made for this feature, newest first. Each entry says what changed,
where, how it was checked and what deploying it needs. Design is in
[README.md](README.md).

---

## 2026-12-18 — Harvest control rules tab

Asked by the user on 2026-12-18: a tab to check and edit the saved harvest
control rules ("each user's own"), then for admins to see every user's.
`console/static/index.html` (tab `#/hcr` and its panel), `app.js`
(`openHcr`, `loadHcr`, `renderHcrList`, `hcrBox`, `hcrEditor`,
`hcrCatalog`), `style.css` (`.hcr-box`).

- Lists your configurations in every scenario (one `GET` per scenario) or in
  the chosen one: each box shows the scenario, rule count, saved and changed
  times, and the rules in tonnes with the start year ("from the start" when
  none) and whether the entry can still carry a rule.
- **Edit** opens the box as a form: name; per rule limit (t), base (t),
  F max, start year and Remove; a picker of the scenario's eligible entries
  not yet in it (from `GET /scenarios/{name}/catalog`, cached per sign-in,
  dropped after a groups import of that scenario) with **Add a rule**.
  **Save** sends the whole set with `PUT`; the API's refusals are listed.
  **Delete** asks first. **New configuration** needs a chosen scenario and
  `POST`s. New rows start empty here (no controller defaults).
- Admins get a **Show** picker: Mine, or Every user's (read only), from
  `GET /api/v1/admin/hcr-configurations` (ADR 0031), with the owner and no
  buttons; a scenario whose catalog could not be read is marked. That list
  is paged, 20 boxes a page (fewer than the API's default 50, as each box is
  tall), with Previous and Next like the Species tab; the count in the
  heading is the total; changing a filter goes back to page 1. Your own
  list is not paged (at most 50 per scenario).
- The rule checks (filled values, above 0, F at most 100, whole year 1 to
  9999) moved from `collectRules` into `ruleFromInputs`, shared by this tab
  and the New experiment form; the New experiment run-range check is
  unchanged.
- **Checked:** `node --check`; `test_console.py` 8 pass; the tab driven in
  jsdom (scratch script, not in the repo) against a mocked API, as a member
  and as an admin: list, New without a scenario refused, missing values and a
  bad year refused in the page, an API 422 shown with its problems, save,
  edit (start year loaded, picker without the entries already present,
  Remove), delete, and the admin's read-only list with owner and the
  unread-catalog note; the pager against 25 mocked configurations (20 then
  5, Previous and Next enabled and disabled as they should be, hidden in
  your own view). **Not checked in a real browser** or against the
  running stack: rebuild it to see the tab
  (`docker compose -f deployments/compose.local.yml up -d --build api`).

---

## 2026-12-18 — New experiment: a start year per rule

Asked by the user on 2026-12-18. `console/static/app.js`, `index.html`,
`style.css`: each rule in the HCR table has a **Start year** input (whole
year, 1 to 9999; placeholder "from the start", note "blank: from <scenario
start year>"). It is filled from a loaded configuration, sent as `start_year`
only when filled, and left alone by "Reset to default" (the controller gives
no default for it). On submit a year outside the run (scenario start year to
the year of the last simulated month) is caught in the page with the same
rule as the API; saving a configuration checks the bounds only. The
experiment detail's rules table has a **Start year** column ("from the
start" when none). The help text explains it. Checked: `node --check`,
`test_console.py` (8 pass); not checked in a browser.

---

## 2026-12-18 — New experiment: initial biomass and F removed

`console/static/app.js`, `index.html`: the species dropdown no longer shows
"initial biomass … t, F …" and the rules table lost its **Initial biomass (t)**
and **Initial F** columns; the help text above it no longer mentions them. The
API stopped serving the values (SURIMI-protocol #121, 2026-12-18; see the
[harvest control rules changelog](../harvest-control-rules/CHANGELOG.md)).
Not checked in a browser.

---

## 2026-12-08 — Manage users: edit, deactivate, delete

Asked by the user on 2026-12-08, after the create and reset screens below.
Each user row has one **Manage** button (it becomes **Close**) in place of
**Reset password**. It opens a panel under the row with three boxes:

- **Details:** role, first, last and display name; **Save details** sends
  only what changed (`PATCH /api/v1/admin/users/{id}`). "Nothing changed" and
  empty names are caught in the page.
- **Password:** the reset form from the entry below, for local users.
- **Access:** **Deactivate** (asks first) or **Activate**
  (`PATCH {is_active}`), and **Delete user** (asks first, says it cannot be
  undone and what is removed; `DELETE /api/v1/admin/users/{id}`, built the
  same day in [auth-and-users](../auth-and-users/CHANGELOG.md)). The API's
  refusals (unfinished experiments, last admin) show in the box.

On the admin's own row only names can change. An SSO user's role and names
are disabled and there is no Password form. The panel stays open after a
save, deactivation or reset (the list reloads under it) and closes after a
delete. The users table now wraps its text so the table and panel fit the
card at 1280 px: with every cell on one line, the button column was cut off.
Reasons: [README.md](README.md#decisions).

`apps/backend/src/surimi_backend/console/static/`:

- `app.js` — `manageButton`, `openManage`, `closeManage`, `managePanel`, `detailsBox`, `passwordBox` (was `resetForm`), `accessBox`, `userBox`, `userField`, `errorLine`, `showLine`, `userChanged`; `resetButton` removed.
- `index.html` — the Users card's explanation.
- `style.css` — the panel grid and boxes, disabled fields, `button.danger`, wrapping in the users table.

**Verified:** `tests/test_console.py` passes; `node --check app.js`. In Edge
(Playwright, headless, 1280 × 900) against the real app with a throwaway
PostgreSQL, the fake controller, a second admin and an SSO user, 20 checks
passed: create two users from the form; own row with role locked and no
password, deactivate or delete; Close closes the panel; SSO row with role,
names and Save disabled and no password form; "Nothing changed" and an empty
name caught; role and first name saved and the display name followed; the
panel stays open after a save; Deactivate asks, then Activate; a reset from
the panel; a dismissed delete keeps the user; delete refused while an
experiment runs, with "cancel them first" in the box; delete then succeeds,
the user leaves the list and the panel closes; the confirm says it cannot be
undone; the row is anonymised in the database; the deleted user cannot sign
in; the edited user signs in as admin; no script errors. **Not verified:**
in the compose stack behind nginx.

---

## 2026-12-08 — Create a local user and reset a password from the Users tab

Asked by the user on 2026-12-08. The **Users** tab (admins) now has:

- a **New local user** form above the list: e-mail, username, first and last
  name, display name (optional), role, password with a "Show the password"
  box, and "The user must change this password at first sign-in", checked by
  default. It calls `POST /api/v1/admin/users`; on success a notice says who
  was created and whether the password must be changed, and the list reloads.
- a **Reset password** button on every local user's row except the admin's
  own. It opens a row under the user with the password, "Show the password"
  and "The user must change this password at the next sign-in" (checked by
  default), and calls `POST /api/v1/admin/users/{id}/reset-password`. The
  notice says the user's sessions have ended.
- a **Must change** column in the list.

Both boxes use the `must_change_password` field added to the API the same day
([auth-and-users](../auth-and-users/CHANGELOG.md)). Why the defaults are
checked, why the own row has no button and why a row under the user: the
decision in [README.md](README.md#decisions).

`errorText` also reads FastAPI's own 422 body (`{"detail": [{loc, msg}]}`),
which every form of the console showed as "The API answered 422." It now
names the field, for example `username: String should match pattern …`.

`apps/backend/src/surimi_backend/console/static/`:

- `index.html` — the form, the notice, the Must change and actions columns.
- `app.js` — `loadUsers` with the actions cell, `resetButton`, `resetForm`, `checkLabel`, `showUsersNotice`, the create form's handlers; `errorText`.
- `style.css` — `form.reset-form` width.

**Verified:** `tests/test_console.py` passes (8, including every `$("id")` of
the script being on the page); `node --check app.js`. In Edge (Playwright,
headless) against the real app with a throwaway PostgreSQL and the fake
controller, 14 checks passed: no reset button on the admin's own row; a bad
username shows the field and the rule; Show the password works; creating a
user with the box unchecked shows the notice, clears the form and lists
"Must change: no"; a password containing the e-mail name is refused with the
API's message; creating an admin with the box checked lists "yes"; a
duplicate e-mail is refused; a reset with a short password is refused in the
page; a reset with the box unchecked clears a pending change; Cancel closes
the row; the created member signs in straight to the home screen and has no
Users tab; the reset user signs in with the new password; no script errors.
**Not verified:** in the compose stack behind nginx, and with SSO users in the
list (their row has no button: read from source).

---

## 2026-11-30 — Experiment details in My experiments

Asked by the user on 2026-11-30: see an experiment's details from the list,
next to its buttons. Each row of **My experiments** (every experiment, for
admins) has a **Details** button before Cancel and Download; it opens a row
under the experiment, filled from `GET /experiments/{id}`, and **Hide**
closes it. Open rows stay open across Refresh.

The row shows: id (also the controller's `experiment_id`), owner, status with
the controller's own string, error, stall reason, end date as sent (UTC),
climate scenario, run kind, simulation counts, where the rules came from
(saved configuration by name, typed, none), outputs state, protocol version,
clone source and timestamps; the rules sent (biomass in tonnes, as in the
form, ADR 0022); the simulations (status, progress, model month, start, pod);
the 50 newest events (collapsed); and the stored request as JSON (collapsed,
biomass in kg, the values the controller received).

**Why a row under the experiment:** the list stays in view and in order, and
it needs no new tab, address or dialog. Rejected: a dialog (hides the list,
and only one experiment at a time) and a separate `#/experiments/{id}` tab
(a second place to keep in step with the list; the phase 10 frontend will
have the real detail page).

- Files: `console/static/app.js` (`detailsButton`, `showDetails`,
  `renderDetails`), `style.css` (buttons spaced, the details row).
- **Verified:** `node --check app.js`; the console tests (8 pass);
  `renderDetails` run in Node with a stub DOM on a running experiment with a
  saved configuration, and on one with no rules, simulations or events. **Not
  verified** in a browser against a running API.

---

## 2026-11-27 — Scenario catalog and groups import & export tabs

Asked by the user on 2026-11-27: the console showed species but not each
scenario's functional groups. Two new tabs rather than a change to Species,
because species are global and groups are per scenario (the API splits them
the same way: `/species` and `/scenarios/{name}/catalog`).

- **Scenario catalog** (`#/catalog`, everyone): a scenario picker, then
  every entry of `GET /scenarios/{name}/catalog` with its kind, name,
  scientific name and whether it can carry a rule; a functional group opens
  to its species (code, ASFIS name, scientific name, the partner's name, CMSY
  group and stock id). Also status, counts, location, climate scenarios,
  fleets, notes and drift. A search (each word starts a word of the code,
  names or members) and an "only entries that can carry a rule" filter run
  in the page.
- **Groups import & export** (`#/groups-import`, admins): a scenario picker,
  export, a file picker that reads the header and pre-selects each column
  as the API would (partner headers as fallback), delimiter and name source,
  **Check** (dry run) with the report, **Import** only after a clean check
  of the same scenario, file and options, and a confirmation.
- Files: `console/static/index.html`, `app.js`, `style.css`;
  `tests/test_console.py` gains a check that every element the script looks
  up is on the page and every tab has its link and panel.
- **Verified:** `node --check app.js`; the console tests (8 pass); the backend gate (Ruff, format, mypy strict clean,
  350 tests pass with Docker). **Not verified** in a browser: no browser was
  available in this session.

## 2026-11-27 — New experiment shows functional groups

`console/static/app.js`, `index.html`: an entry with `kind =
functional_group` is labelled "name (code, group of N species)", the picker
says "species or functional group", and the rules table lists a group's
species in its second column (it showed the now deprecated group name).
**Not verified** in a browser; `node --check app.js` passes.

---

## 2026-11-23 — New experiment: rules start from the controller's default

Adding a species to the rules prefills its biomass limit, base (tonnes) and F
max with the controller's default (`default_*` in the experiment options), shows
the default under each input and adds a **Reset to default** button; a species
without a default starts empty. The initial biomass is shown in tonnes
(`initial_biomass_kg`). Files: `console/static/app.js`, `index.html`.
`node --check app.js` passes. **Not run in a browser.**

---

## 2026-11-18 — A biomass base at or below the limit is allowed, with a note

**Status:** built. `node --check app.js` passes. **Not run in a browser or
jsdom** (jsdom is not installed in this checkout).

- `app.js` (`collectRules`): the error "the biomass base must be above the
  biomass limit" (2026-11-16) is replaced by "the biomass base must be above
  0 t"; the API accepts a base at or below the limit since 2026-11-18
  ([harvest control rules](../harvest-control-rules/CHANGELOG.md)).
- `app.js` (`addRuleRow`): under the base input, a note appears while the
  base is at or below the limit: "Base at or below the limit: full fishing
  mortality above the limit, no fishing at or below it."

---

## 2026-11-16 — Clearer message for a biomass base below the limit

**Status:** built. `node --check app.js` passes; the jsdom check of the tab
(16 checks) passes. **Not clicked in a real browser.**

- `app.js` (`collectRules`): "the biomass base must be above the limit, both
  above 0" is split in two messages; the second names both values and what
  they mean, e.g. "HKE adult: the biomass base (2 t) must be above the biomass
  limit (34 t): below the limit no catch is allowed, above the base the full
  fishing mortality applies." (the user typed the two values the other way
  round, 2026-11-16).

---

## 2026-11-16 — End date defaults to one year

**Status:** built. `node --check app.js` passes; the jsdom check of the tab
(now 15 checks) passes, including the end date `2014-01-01` for a contract
starting 2013-01-01 and the cap at a contract maximum less than a year away.
**Not clicked in a real browser.**

- `app.js`: `defaultEndDate()` (`DEFAULT_RUN_YEARS` = 1): the end date starts
  one year after the scenario's start (asked by the user, 2026-11-16, as "the
  start date … default to 1 year"; an experiment always starts at the
  contract's start, so it is the end that is chosen), never past the
  contract's maximum. It was the maximum (2050-01-01 for `northwestern_med`).
  The hint beside it says when the run starts.

---

## 2026-11-16 — HCR species from a dropdown; nothing typed is left out

**Status:** fixed and built. `node --check app.js` passes; every element id
the script uses exists. **Verified** 2026-11-16 by driving the real
`index.html` and `app.js` in jsdom against a fake API (13 checks, script kept
outside the repo): the dropdown lists every contract species with ANE adult
disabled; adding HCR-eligible species, typing their values and submitting
sends exactly those rules (HKE juvenile 100 t → `biomass_limit_kg` 100000);
an incomplete row blocks the submit; Remove returns a species to the
dropdown; loading a configuration replaces the list (in tonnes); Save as new
sends the list; "(none)" empties it. **Not yet clicked in a real browser.**

Reported by the user, 2026-11-16: rules typed for HKE juvenile were not in
the request (`"harvest_control_rules": []`). Cause: the tick-box table sent
only rows whose **Apply** box was ticked, and dropped typed values in other
rows without a word.

- `index.html`, `app.js`: the table of every species with an Apply box is
  replaced by an **Add a species** dropdown (HCR-eligible species selectable,
  with their initial biomass and F; the others greyed, in their own group) and
  the list of added species, each with its three values and **Remove**. Every
  row of the list is sent; a line says how many rules will be sent. The
  submit and save messages name the rules (`describeRules`). Loading a
  configuration fills the list; rules no longer eligible are left out with a
  message, as before.
- `style.css`: the `not-eligible` row style is removed.

---

## 2026-11-16 — Download .nc

**Status:** built. Ruff, format, mypy strict clean; **288 tests pass, all integration tests included** (PostgreSQL 17 in Docker), 2026-11-16. `node --check app.js` passes. **Not clicked in a
browser**; the link it opens was checked from the command line (see the
[experiment-outputs CHANGELOG](../experiment-outputs/CHANGELOG.md)).

- `app.js`, `index.html`: in **My experiments**, a **Download .nc** button for
  each `completed` run. It asks `GET /api/v1/experiments/{id}/outputs/download-url`
  and opens the presigned link, so the browser downloads straight from the
  bucket; a notice gives the file name, its size and until when the link
  works (1 hour by default).

---

## 2026-11-16 — HCR configurations; every contract species

**Status:** built. Ruff, format, mypy strict clean; **286 tests pass, all integration tests included** (PostgreSQL 17 in Docker), 2026-11-16. `node --check app.js` passes; every element id the
script uses exists. **Not opened in a browser.**

- `index.html`, `app.js`, `style.css`: in the New experiment tab a
  **Configuration** picker (load one of yours into the table), a name field,
  **Save** (rename and replace the chosen one), **Save as new**, **Delete**
  (with a confirmation); a refused save lists every problem. Rules of a
  loaded configuration that can no longer carry an HCR are left out with a
  message. The table lists every species of the contract: the HCR-eligible
  ones first and editable, the others greyed, not editable, and shown with
  **Show every species of the contract**. **Save as my rules** is removed.

---

## 2026-11-16 — Save as my rules

**Status:** built. Ruff, format, mypy strict clean; **286 tests pass, all integration tests included** (PostgreSQL 17 in Docker), 2026-11-16. `node --check app.js` passes. **Not opened in a
browser.**

- `index.html`, `app.js`: in the New experiment tab, **Save as my rules**
  sends the ticked rows (tonnes × 1000 to kg) to
  `PUT /api/v1/scenarios/{name}/hcr`; nothing ticked deletes the user's saved
  rules for the scenario. A refused save lists every problem. After a save the
  form's rows keep the saved values, so a scenario switch and back starts
  from them. The heading says how many saved rules the form started from,
  instead of "your rules or the scenario defaults" (there are none, ADR 0024).

---

## 2026-11-16 — New experiment tab

**Status:** built. Ruff, format, mypy strict clean; **287 tests pass, all integration tests included** (PostgreSQL 17 in Docker), 2026-11-16. `node --check app.js` passes; every element id
the script uses exists; the page's tags balance. **Not opened in a browser.**

- `index.html`, `app.js`, `style.css`: tab **New experiment** (`#/experiments`)
  for every user. Scenario list from `GET /api/v1/scenarios`; the form from
  `GET /api/v1/scenarios/{name}/experiment-options`: name, end date limited to
  the contract's range, climate scenario when required, MSE (with its pods),
  and the HCR table (apply box, names, group, initial biomass and F, biomass
  limit and base in tonnes, fishing mortality per year), prefilled from the
  user's rules or the defaults. Submit sends `POST /api/v1/experiments` with
  the rules as shown (tonnes × 1000 to kg, ADR 0022) and lists the
  controller's objections from a 422. **My experiments**: status, progress,
  queue position, pods, a Cancel button while one is possible.
- The input for the experiment name is `exp_name`: a field called `name`
  would be hidden by the form's own `name` property.

---

## 2026-11-16 — Tabs: Home, Species, Users, Species import & export

**Status:** built. `node --check app.js` passes; every element id the script
uses exists in the page; the console tests pass (7). The page was **not
opened in a browser** (no database running for the species and users calls).

- `console/static/index.html`: a tab bar and four panels, `tab-home`
  (account, scenarios), `tab-species`, `tab-users` (admins),
  `tab-species-import` (admins).
- `console/static/app.js`: `TABS`, `currentTab()`, `openTab()` on
  `hashchange`; a member who opens an admin tab's address gets Home (the
  address is replaced, no history entry). Each tab loads its data when
  opened, instead of everything at sign-in.
- `console/static/style.css`: tab styles.

---

## 2026-11-16 — Species pages

**Status:** built. Ruff, format, mypy strict clean; 185 tests pass. The 98 integration tests were **skipped** (Docker not running): seeding, the import apply, export, CSRF on the import and the index plans are **not verified against PostgreSQL**; the console pages were **not opened in a browser**.

The user asked for them on 2026-11-16, so the "no admin editing screens"
decision now excepts species (README).

- `console/static/index.html`, `app.js`, `style.css`: a **Species** card for
  everyone (search, ISSCAAP group, family, order, sort, pager; calls
  `GET /api/v1/species`) and a **Species import and export** card for admins
  (calls `/api/v1/admin/species/export.csv` and `/import`). `call()` can send a
  file as the body (`raw`, `type`), with the CSRF header as before.
- Design: [scenario-catalog README § Console pages](../scenario-catalog/README.md#console-pages-user-2026-11-16).

---

## 2026-11-06 — Sign-in and home page served by the API

**Status:** built. The quality gate is clean: Ruff, format and mypy strict
report nothing, and 167 tests pass, 72 of them integration tests (PostgreSQL
in Docker), 7 of them new in `test_console.py`. **Verified** on the compose
stack (`--profile keycloak`, `CONTROLLER_MODE=fake`) through nginx at
`http://localhost:18080`:
- with curl: the page and its security headers, the redirect from
  `/api/v1/console`, password sign-in, `me`, scenarios, the admin user list,
  logout refused without the CSRF header (403) and accepted with it (204),
  and the SSO start redirecting to Keycloak.
- in headless Chrome (Playwright): a wrong password shows the API's message.
  Admin sign-in shows the account, the 3 scenarios and the 6 users. The
  session survives a reload. Sign-out ends it. SSO as `bob` goes through
  Keycloak and back to the console as a member, with no users section and no
  password button. No CSP violations and no script errors.

**Not verified:** the forced password change and the refresh after the
15-minute access token expires were not exercised in a browser. The SSO
callback errors (`carol`, no access) show the API's JSON (open question in
the README). Not run against EDITO.

`apps/backend/…`:

- `src/surimi_backend/console/__init__.py`: new. `install_console` mounts
  `static/` at `/api/v1/console/` with the security headers, adds the relative
  redirects from `/api/v1/console` and `/`, and keeps them out of OpenAPI.
- `src/surimi_backend/console/static/index.html`, `app.js`, `style.css`: new.
  The page: sign-in (password and SSO buttons), password change, and a home
  screen with the account, the scenarios and the users (admins).
- `src/surimi_backend/core/config.py`: `console_enabled` (default `true`).
- `src/surimi_backend/main.py`: calls `install_console`.
- `tests/test_console.py`: new. Covers the files, headers, no inline script,
  relative redirects, 404, absence from OpenAPI and the off switch.

`deployments/`:

- `compose.yml`: `CONSOLE_ENABLED` passed to `api` (default `true`).
- `.env.example`: `CONSOLE_ENABLED`.

**Deploy:** nothing; the page ships in the API image.
