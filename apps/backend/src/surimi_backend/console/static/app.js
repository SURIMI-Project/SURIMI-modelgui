// Backend console (docs/features/backend-console).
// Calls only the public JSON API. Session cookies are HttpOnly, so this script
// never sees a token. Requests that change data copy the readable surimi_csrf
// cookie into X-CSRF-Token (ADR 0004). Data from the API is written with
// textContent only, never as HTML.
"use strict";

const API = "/api/v1";
const CONSOLE = "/api/v1/console/";
const $ = (id) => document.getElementById(id);

// --- API calls ---------------------------------------------------------------

function csrfToken() {
  const m = document.cookie.match(/(?:^|;\s*)surimi_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

let refreshing = null; // one refresh at a time; parallel 401s share it

function refreshSession() {
  if (!csrfToken()) return Promise.resolve(false);
  refreshing ??= call("POST", "/auth/refresh", undefined, { retry: false })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => { refreshing = null; });
  return refreshing;
}

// `retry`: on 401, refresh the session once and repeat the call. Off for the
// calls whose 401 means something else (wrong password). `raw` sends a file
// (Blob) as the body with Content-Type `type`, instead of JSON.
async function call(method, path, body, { retry = true, raw, type } = {}) {
  const headers = { Accept: "application/json" };
  if (raw !== undefined) headers["Content-Type"] = type;
  else if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    const token = csrfToken();
    if (token) headers["X-CSRF-Token"] = token;
  }
  const res = await fetch(API + path, {
    method,
    headers,
    credentials: "same-origin",
    body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401 && retry && (await refreshSession())) {
    return call(method, path, body, { retry: false, raw, type });
  }
  return res;
}

async function errorText(res) {
  let message = `The API answered ${res.status}.`;
  try {
    const body = await res.json();
    if (body && body.error && body.error.message) message = body.error.message;
    // FastAPI's own 422 for a body that fails the schema: {"detail": [{loc, msg}]}.
    else if (body && Array.isArray(body.detail) && body.detail.length > 0) {
      message = body.detail
        .map((d) => {
          const field = Array.isArray(d.loc) ? d.loc.filter((p) => p !== "body").join(".") : "";
          return field ? `${field}: ${d.msg}` : d.msg;
        })
        .join("; ");
    }
  } catch {
    // not JSON: keep the status
  }
  const wait = res.headers.get("Retry-After");
  if (res.status === 429 && wait) message += ` Try again in ${wait} s.`;
  return message;
}

// --- page helpers ------------------------------------------------------------

const VIEWS = ["loading", "view-login", "view-password", "view-home"];

function show(id) {
  for (const v of VIEWS) $(v).hidden = v !== id;
}

function setError(id, text) {
  $(id).textContent = text || "";
  $(id).hidden = !text;
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}

function when(iso) {
  return iso ? new Date(iso).toLocaleString() : "never";
}

async function busy(button, work) {
  button.disabled = true;
  try {
    await work();
  } finally {
    button.disabled = false;
  }
}

// --- state -------------------------------------------------------------------

let me = null;

function signedOut(message) {
  me = null;
  $("bar-user").hidden = true;
  $("login-form").reset();
  setError("login-error", message);
  show("view-login");
  loadProviders();
}

function signedIn(user) {
  me = user;
  $("bar-name").textContent = `${user.display_name} (${user.role})`;
  $("bar-user").hidden = false;
  if (user.must_change_password) openPassword(true);
  else renderHome();
}

// --- sign-in -----------------------------------------------------------------

let providersLoaded = false;

async function loadProviders() {
  if (providersLoaded) return;
  const res = await fetch(`${API}/auth/providers`, { credentials: "same-origin" });
  if (!res.ok) return;
  const providers = await res.json();
  providersLoaded = true;
  const box = $("sso-buttons");
  box.replaceChildren();
  for (const p of providers) {
    const a = el("a", `Sign in with ${p.display_name}`, "button secondary");
    a.href = `${p.login_url}?next=${encodeURIComponent(CONSOLE)}`;
    box.append(a);
  }
  $("sso").hidden = providers.length === 0;
}

$("login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  setError("login-error", "");
  busy(form.querySelector("button[type=submit]"), async () => {
    const res = await call(
      "POST",
      "/auth/login",
      { login: form.login.value.trim(), password: form.password.value },
      { retry: false },
    );
    if (!res.ok) {
      setError("login-error", await errorText(res));
      form.password.value = "";
      return;
    }
    signedIn(await res.json());
  });
});

$("logout").addEventListener("click", async () => {
  await call("POST", "/auth/logout").catch(() => null);
  signedOut("");
});

// --- password ----------------------------------------------------------------

function openPassword(forced) {
  $("password-form").reset();
  $("password-form").username.value = me ? me.username : "";
  $("password-forced").hidden = !forced;
  $("password-cancel").hidden = forced;
  setError("password-error", "");
  show("view-password");
}

$("password-open").addEventListener("click", () => openPassword(false));
$("password-cancel").addEventListener("click", () => renderHome());

$("password-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  setError("password-error", "");
  busy(form.querySelector("button[type=submit]"), async () => {
    const res = await call(
      "POST",
      "/auth/password",
      { current_password: form.current_password.value, new_password: form.new_password.value },
      { retry: false },
    );
    if (!res.ok) {
      setError("password-error", await errorText(res));
      return;
    }
    const again = await call("GET", "/auth/me");
    if (!again.ok) return signedOut(await errorText(again));
    me = await again.json();
    renderHome(true);
  });
});

// --- home --------------------------------------------------------------------

function renderHome(passwordChanged = false) {
  const u = me;
  $("greeting").textContent = `Hello, ${u.first_name || u.display_name}`;
  $("password-done").hidden = !passwordChanged;

  const facts = [
    ["Name", u.display_name],
    ["E-mail", u.email],
    ["Username", u.username],
    ["Role", u.role_source === "idp" ? `${u.role} (from SSO)` : u.role],
    ["Account", u.account === "sso" ? "SSO" : "Local"],
    ["Last sign-in", when(u.last_login_at)],
    ["Sign-ins", u.login_count],
    ["Since", when(u.created_at)],
  ];
  const dl = $("account");
  dl.replaceChildren();
  for (const [k, v] of facts) dl.append(el("dt", k), el("dd", v));
  $("password-open").hidden = !u.has_password;

  const admin = u.role === "admin";
  for (const [key, tab] of Object.entries(TABS)) $(`tab-link-${key}`).hidden = tab.admin && !admin;
  show("view-home");
  openTab();
}

// --- tabs ----------------------------------------------------------------------
// One address per tab (#/home, #/species, …): Back works and a tab can be
// linked. A tab loads its data each time it is opened, not all at sign-in.

const TABS = {
  home: { admin: false, load: () => loadScenarios() },
  experiments: { admin: false, load: () => openExperiments() },
  species: { admin: false, load: () => loadSpecies(speciesPage) },
  catalog: { admin: false, load: () => openCatalog() },
  hcr: { admin: false, load: () => openHcr() },
  users: { admin: true, load: () => loadUsers() },
  "species-import": { admin: true, load: null },
  "groups-import": { admin: true, load: () => openGroupsImport() },
};

function currentTab() {
  const name = location.hash.replace(/^#\/?/, "");
  const tab = TABS[name];
  if (tab && !(tab.admin && me.role !== "admin")) return name;
  // Unknown, empty, or an admin tab for a member: Home, without a history entry.
  if (name) history.replaceState(null, "", "#/home");
  return "home";
}

function openTab() {
  if (!me || $("view-home").hidden) return;
  const name = currentTab();
  for (const key of Object.keys(TABS)) {
    const selected = key === name;
    $(`tab-${key}`).hidden = !selected;
    const link = $(`tab-link-${key}`);
    link.setAttribute("aria-selected", String(selected));
    link.classList.toggle("active", selected);
  }
  const { load } = TABS[name];
  if (load) load();
}

window.addEventListener("hashchange", openTab);

async function loadScenarios() {
  const list = $("scenarios");
  list.replaceChildren(el("li", "Loading…", "muted"));
  setError("scenarios-error", "");
  const res = await call("GET", "/scenarios");
  list.replaceChildren();
  if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
  if (!res.ok) return setError("scenarios-error", await errorText(res));
  const { scenarios } = await res.json();
  if (scenarios.length === 0) list.append(el("li", "The controller offers no scenarios.", "muted"));
  for (const s of scenarios) list.append(el("li", s.name));
}

// --- users (admins) ------------------------------------------------------------
// The list and a form to create a local user (POST /admin/users). Each user has
// a Manage button that opens a panel under the row with: details (role and
// names, PATCH /admin/users/{id}), password (POST …/reset-password, local users
// only), access (activate or deactivate, PATCH is_active) and delete
// (DELETE /admin/users/{id}). New passwords choose must_change_password, default
// true as in the API. On the admin's own row only the names can change: a reset
// or deactivation would end their own session, and the API refuses deleting
// yourself; they change their password on the Home tab. An SSO user's role and
// names come from the provider and are shown read-only. The API checks all of
// it again.

const USER_COLUMNS = 9;
let managedUser = null; // id of the user whose panel stays open across a reload

async function loadUsers() {
  const body = $("users");
  body.replaceChildren();
  setError("users-error", "");
  $("users-total").textContent = "";
  const res = await call("GET", "/admin/users?size=50");
  if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
  if (!res.ok) return setError("users-error", await errorText(res));
  const page = await res.json();
  $("users-total").textContent =
    page.total > page.items.length ? `(${page.items.length} of ${page.total})` : `(${page.total})`;
  for (const u of page.items) {
    const tr = el("tr");
    const role = el("td", u.role);
    if (u.role_source === "idp") role.append(" ", el("span", "SSO", "badge"));
    const action = el("td", undefined, "actions-cell");
    const detail = el("tr", undefined, "detail-row");
    detail.hidden = true;
    const manage = manageButton(u, detail);
    action.append(manage);
    tr.append(
      el("td", u.display_name),
      el("td", u.username),
      el("td", u.email),
      role,
      el("td", u.account === "sso" ? "SSO" : "Local"),
      el("td", u.is_active ? "yes" : "no"),
      el("td", u.has_password ? (u.must_change_password ? "yes" : "no") : "—"),
      el("td", when(u.last_login_at)),
      action,
    );
    body.append(tr, detail);
    if (u.id === managedUser) openManage(u, detail, manage, false);
  }
}

function manageButton(u, detail) {
  const button = el("button", "Manage", "secondary small-button");
  button.type = "button";
  button.setAttribute("aria-expanded", "false");
  button.addEventListener("click", () => {
    if (detail.hidden) openManage(u, detail, button, true);
    else closeManage(detail, button);
  });
  return button;
}

function openManage(u, detail, button, focus) {
  managedUser = u.id;
  detail.replaceChildren(managePanel(u, detail, button));
  detail.hidden = false;
  button.textContent = "Close";
  button.setAttribute("aria-expanded", "true");
  if (focus) detail.querySelector("h3").focus();
}

function closeManage(detail, button) {
  managedUser = null;
  detail.hidden = true;
  button.textContent = "Manage";
  button.setAttribute("aria-expanded", "false");
  button.focus();
}

// After a change: say what happened and reload the list. The panel reopens
// unless `close` (the user is gone or the panel's work is done).
function userChanged(text, close = false) {
  if (close) managedUser = null;
  showUsersNotice(text);
  loadUsers();
}

function managePanel(u, detail, opener) {
  const td = el("td");
  td.colSpan = USER_COLUMNS;
  const title = el("h3", `Manage ${u.display_name} (${u.username})`);
  title.tabIndex = -1;
  const grid = el("div", undefined, "manage-grid");
  grid.append(detailsBox(u), passwordBox(u), accessBox(u));
  const close = el("button", "Close", "secondary");
  close.type = "button";
  close.addEventListener("click", () => closeManage(detail, opener));
  const actions = el("div", undefined, "actions");
  actions.append(close);
  td.append(title, grid, actions);
  return td;
}

function userBox(heading) {
  const section = el("section", undefined, "manage-box");
  section.append(el("h4", heading));
  return section;
}

function errorLine() {
  const p = el("p", undefined, "error");
  p.setAttribute("role", "alert");
  p.hidden = true;
  return p;
}

function showLine(p, text) {
  p.textContent = text || "";
  p.hidden = !text;
}

function userField(label, name, value, { disabled = false, note, max } = {}) {
  const wrap = el("label", `${label} `);
  if (note) wrap.append(el("span", note, "muted small"));
  const input = el("input");
  input.name = name;
  input.value = value || "";
  input.disabled = disabled;
  input.autocomplete = "off";
  if (max) input.maxLength = max;
  wrap.append(input);
  return { wrap, input };
}

// Role and names (PATCH /admin/users/{id}); only the fields that changed are sent.
function detailsBox(u) {
  const section = userBox("Details");
  const form = el("form");
  form.noValidate = true;
  const sso = u.account === "sso";
  const self = u.id === me.id;

  const roleLabel = el("label", "Role ");
  const roleNote =
    u.role_source === "idp" ? "(from SSO, set at every sign-in)" : self ? "(another admin changes yours)" : "";
  if (roleNote) roleLabel.append(el("span", roleNote, "muted small"));
  const role = el("select");
  role.name = "role";
  for (const r of ["member", "admin"]) {
    const option = el("option", r);
    option.value = r;
    option.selected = r === u.role;
    role.append(option);
  }
  role.disabled = u.role_source === "idp" || self;
  roleLabel.append(role);

  const nameNote = sso ? "(from the sign-in provider)" : "";
  const first = userField("First name", "first_name", u.first_name, { disabled: sso, note: nameNote, max: 100 });
  const last = userField("Last name", "last_name", u.last_name, { disabled: sso, note: nameNote, max: 100 });
  const display = userField("Display name", "display_name", u.display_name, { disabled: sso, note: nameNote, max: 200 });

  const error = errorLine();
  const save = el("button", "Save details");
  save.type = "submit";
  save.disabled = role.disabled && sso;
  const actions = el("div", undefined, "actions");
  actions.append(save);
  form.append(roleLabel, first.wrap, last.wrap, display.wrap, error, actions);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    showLine(error, "");
    const changes = {};
    if (!role.disabled && role.value !== u.role) changes.role = role.value;
    if (!sso) {
      for (const [input, key] of [[first.input, "first_name"], [last.input, "last_name"], [display.input, "display_name"]]) {
        const value = input.value.trim();
        if (value !== (u[key] || "")) {
          if (!value) return showLine(error, "Names cannot be empty.");
          changes[key] = value;
        }
      }
    }
    if (Object.keys(changes).length === 0) return showLine(error, "Nothing changed.");
    busy(save, async () => {
      const res = await call("PATCH", `/admin/users/${u.id}`, changes);
      if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
      if (!res.ok) return showLine(error, await errorText(res));
      const updated = await res.json();
      if (self) {
        me = updated;
        $("bar-name").textContent = `${me.display_name} (${me.role})`;
      }
      userChanged(`Saved ${updated.username}: ${Object.keys(changes).join(", ").replaceAll("_", " ")}.`);
    });
  });
  section.append(form);
  return section;
}

// A new password (POST /admin/users/{id}/reset-password), local users only.
function passwordBox(u) {
  const section = userBox("Password");
  if (!u.has_password) {
    section.append(el("p", "SSO users have no password here: they sign in through their provider.", "muted small"));
    return section;
  }
  if (u.id === me.id) {
    section.append(el("p", "Change your own password on the Home tab.", "muted small"));
    return section;
  }
  const form = el("form", undefined, "reset-form");
  form.noValidate = true;

  // A hidden username field lets password managers pair the new password with the right account.
  const login = el("input");
  login.name = "username";
  login.autocomplete = "username";
  login.value = u.username;
  login.hidden = true;

  const passwordLabel = el("label", "New password ");
  passwordLabel.append(el("span", "(at least 12 characters)", "muted small"));
  const password = el("input");
  password.type = "password";
  password.name = "password";
  password.required = true;
  password.minLength = 12;
  password.autocomplete = "new-password";
  passwordLabel.append(password);

  const reveal = checkLabel("Show the password", false);
  reveal.input.addEventListener("change", () => {
    password.type = reveal.input.checked ? "text" : "password";
  });
  const mustChange = checkLabel("The user must change this password at the next sign-in", true);

  const error = errorLine();
  const submit = el("button", "Set password");
  submit.type = "submit";
  const actions = el("div", undefined, "actions");
  actions.append(submit);
  form.append(
    login,
    passwordLabel,
    reveal.label,
    mustChange.label,
    el("p", `All of ${u.username}'s sessions end, whatever you choose.`, "muted small"),
    error,
    actions,
  );

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    showLine(error, "");
    if (password.value.length < 12) return showLine(error, "The password needs at least 12 characters.");
    const must = mustChange.input.checked;
    busy(submit, async () => {
      const res = await call("POST", `/admin/users/${u.id}/reset-password`, {
        temporary_password: password.value,
        must_change_password: must,
      });
      if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
      if (!res.ok) return showLine(error, await errorText(res));
      password.value = "";
      userChanged(
        `New password set for ${u.username}: ` +
          (must ? "they must change it at the next sign-in. " : "it stays valid. ") +
          "Their sessions have ended.",
      );
    });
  });
  section.append(form);
  return section;
}

// Activate or deactivate (PATCH is_active), and delete (DELETE /admin/users/{id}).
function accessBox(u) {
  const section = userBox("Access");
  if (u.id === me.id) {
    section.append(el("p", "You cannot deactivate or delete your own account.", "muted small"));
    return section;
  }
  const error = errorLine();
  section.append(
    el(
      "p",
      u.is_active
        ? "Active: the user can sign in. Deactivating ends their sessions at once; it can be undone."
        : "Deactivated: the user cannot sign in. Activating lets them sign in again.",
      "small",
    ),
  );
  const toggle = el("button", u.is_active ? "Deactivate" : "Activate", "secondary");
  toggle.type = "button";
  toggle.addEventListener("click", () =>
    busy(toggle, async () => {
      showLine(error, "");
      if (u.is_active && !window.confirm(`Deactivate ${u.username}? They cannot sign in, and their sessions end now.`)) return;
      const res = await call("PATCH", `/admin/users/${u.id}`, { is_active: !u.is_active });
      if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
      if (!res.ok) return showLine(error, await errorText(res));
      userChanged(u.is_active ? `Deactivated ${u.username}; their sessions have ended.` : `Activated ${u.username}.`);
    }),
  );

  const remove = el("button", "Delete user", "danger");
  remove.type = "button";
  remove.addEventListener("click", () =>
    busy(remove, async () => {
      showLine(error, "");
      const sure = window.confirm(
        `Delete ${u.username}? This cannot be undone.\n\n` +
          "Their e-mail, username, names, password, sign-in identities and saved HCR " +
          "configurations are removed now, and their sessions end. Their experiments " +
          "stay, owned by “Deleted user”. The e-mail and username can be used again.",
      );
      if (!sure) return;
      const res = await call("DELETE", `/admin/users/${u.id}`);
      if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
      if (!res.ok) return showLine(error, await errorText(res));
      userChanged(`Deleted ${u.username}. Their experiments are kept.`, true);
    }),
  );
  const actions = el("div", undefined, "actions");
  actions.append(toggle, remove);
  section.append(
    actions,
    el(
      "p",
      "Delete removes the user's personal data for good. A user with experiments that have " +
        "not finished cannot be deleted: cancel them first.",
      "muted small",
    ),
    error,
  );
  return section;
}

function checkLabel(text, checked) {
  const label = el("label", undefined, "check");
  const input = el("input");
  input.type = "checkbox";
  input.checked = checked;
  label.append(input, el("span", text));
  return { label, input };
}

function showUsersNotice(text) {
  $("users-notice").textContent = text;
  $("users-notice").hidden = false;
}

$("user-create-form").show_password.addEventListener("change", (event) => {
  $("user-create-form").password.type = event.currentTarget.checked ? "text" : "password";
});

$("user-create-clear").addEventListener("click", () => {
  $("user-create-form").reset();
  $("user-create-form").password.type = "password";
  setError("user-create-error", "");
  $("user-create-done").hidden = true;
});

$("user-create-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  setError("user-create-error", "");
  $("user-create-done").hidden = true;
  const value = (name) => form[name].value.trim();
  for (const [name, label] of [
    ["email", "an e-mail"],
    ["username", "a username"],
    ["first_name", "a first name"],
    ["last_name", "a last name"],
  ]) {
    if (!value(name)) return setError("user-create-error", `Give ${label}.`);
  }
  if (form.password.value.length < 12) {
    return setError("user-create-error", "The password needs at least 12 characters.");
  }
  const must = form.must_change_password.checked;
  const request = {
    email: value("email"),
    username: value("username"),
    first_name: value("first_name"),
    last_name: value("last_name"),
    role: form.role.value,
    temporary_password: form.password.value,
    must_change_password: must,
  };
  if (value("display_name")) request.display_name = value("display_name");
  busy(form.querySelector("button[type=submit]"), async () => {
    const res = await call("POST", "/admin/users", request);
    if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
    if (!res.ok) return setError("user-create-error", await errorText(res));
    const created = await res.json();
    form.reset();
    form.password.type = "password";
    $("user-create-done").textContent =
      `Created ${created.username} (${created.role}). They sign in with the password you set` +
      (must ? " and must change it first." : "; it stays valid.");
    $("user-create-done").hidden = false;
    loadUsers();
  });
});

// --- new experiment (everyone) -------------------------------------------------
// The form is built from GET /scenarios/{name}/experiment-options: every species
// of the contract is in the "Add a species" dropdown, of which only the
// HCR-eligible ones can be added to the rules list; every row of the list is sent. Biomass is
// shown and typed in tonnes and sent in kg (ADR 0022). The request always
// carries the rules as shown, so what is on screen is what runs. Rules are kept
// in named configurations per scenario (ADR 0025,
// /scenarios/{name}/hcr-configurations); there are no scenario defaults.

const KG_PER_TONNE = 1000;
let expOptions = null;

const tonnes = (kg) => Number((kg / KG_PER_TONNE).toFixed(6));
const kilograms = (t) => Number((t * KG_PER_TONNE).toFixed(3));
const fmt = (value, digits) =>
  value === null || value === undefined
    ? "—"
    : Number(value).toLocaleString(undefined, { maximumFractionDigits: digits });
const isoDate = (iso) => (iso ? iso.slice(0, 10) : "");
const entryKey = (code, stage) => `${code.toUpperCase()}|${(stage || "").toLowerCase()}`;
const entryLabel = (code, stage) => [code, stage].filter((x) => x).join(" ");
const configsUrl = () => `/scenarios/${encodeURIComponent(expOptions.scenario_name)}/hcr-configurations`;

function dayAfter(iso) {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// The default end date: one year after the scenario's start (user, 2026-11-16),
// never past the contract's maximum. Experiments always start at the contract's
// start; only the end is chosen.
const DEFAULT_RUN_YEARS = 1;
function defaultEndDate(startIso, maxIso) {
  if (!startIso) return isoDate(maxIso);
  const d = new Date(startIso);
  d.setUTCFullYear(d.getUTCFullYear() + DEFAULT_RUN_YEARS);
  const end = d.toISOString().slice(0, 10);
  const max = isoDate(maxIso);
  return max && end > max ? max : end;
}

async function openExperiments() {
  loadMyExperiments();
  const select = $("exp-scenario");
  if (select.options.length > 1) return; // scenarios already listed
  setError("exp-options-error", "");
  const res = await call("GET", "/scenarios");
  if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
  if (!res.ok) return setError("exp-options-error", await errorText(res));
  const { scenarios } = await res.json();
  for (const s of scenarios) select.append(new Option(s.name, s.name));
}

function clearMessages() {
  $("exp-submitted").hidden = true;
  $("exp-config-notice").hidden = true;
  $("exp-config-problems").hidden = true;
  $("exp-problems").hidden = true;
  setError("exp-submit-error", "");
  setError("exp-config-error", "");
}

$("exp-scenario").addEventListener("change", async (event) => {
  const name = event.currentTarget.value;
  $("exp-form").hidden = true;
  clearMessages();
  setError("exp-options-error", "");
  expOptions = null;
  if (!name) return;
  const res = await call("GET", `/scenarios/${encodeURIComponent(name)}/experiment-options`);
  if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
  if (!res.ok) return setError("exp-options-error", await errorText(res));
  if ($("exp-scenario").value !== name) return; // another scenario chosen meanwhile
  expOptions = await res.json();
  renderExperimentForm(expOptions);
});

function numberInput(name, attrs) {
  const input = el("input");
  input.type = "number";
  input.name = name;
  input.step = "any";
  input.min = attrs.min ?? "0";
  if (attrs.max) input.max = attrs.max;
  input.className = "num";
  return input;
}

function renderExperimentForm(o) {
  const form = $("exp-form");
  form.reset();
  form.exp_name.value = `${o.scenario_name} ${new Date().toISOString().slice(0, 10)}`;
  const end = form.end_date;
  end.min = o.start_date_time ? dayAfter(o.start_date_time) : "";
  end.max = isoDate(o.maximum_end_date_time);
  end.value = defaultEndDate(o.start_date_time, o.maximum_end_date_time);
  $("exp-range").textContent =
    o.start_date_time && o.maximum_end_date_time
      ? `(the run starts ${isoDate(o.start_date_time)}; at most ${isoDate(o.maximum_end_date_time)}; one year by default)`
      : "";

  const climate = form.climate_scenario;
  climate.replaceChildren();
  for (const c of o.climate_scenarios) climate.append(new Option(c, c));
  $("exp-climate-label").hidden = !o.climate_scenario_required;

  $("exp-pods").textContent =
    `(${o.pods_mse_run} simulations, ${o.pods_mse_run} Ecopath pods; a single run takes ${o.pods_single_run})`;

  $("exp-hcr").replaceChildren();
  fillSpeciesPicker();
  showRulesState();

  fillConfigurations(o.hcr_configurations, "");
  $("exp-config-name").value = "";
  showConfigState();

  const notes = $("exp-notes");
  notes.replaceChildren();
  for (const n of o.notes) notes.append(el("li", n));
  form.hidden = false;
}

// --- species dropdown and rules list -----------------------------------------

// A rule's optional start_year (SURIMI-protocol #121): the fishing season it
// applies from. Blank: from the start of the run, and nothing is sent.
const scenarioStartYear = () =>
  expOptions && expOptions.start_date_time ? new Date(expOptions.start_date_time).getUTCFullYear() : null;
// The year of the last simulated month: an end of 2017-01-01 simulates up to 2016.
const lastRunYear = (endDate) => new Date(Date.parse(`${endDate}T00:00:00Z`) - 1000).getUTCFullYear();

// A functional group (ADR 0029) is an entry like a species: its code is what the
// controller receives, its name is in species_name, its species in members.
const isGroup = (row) => row.kind === "functional_group";
const memberNames = (row) =>
  (row.members || []).map((m) => m.species_name || m.name_in_source || m.species_code);

const speciesText = (row) => {
  const name = row.species_name || row.species_code;
  const kind = isGroup(row) ? `, group of ${(row.members || []).length} species` : "";
  return `${name} (${entryLabel(row.species_code, row.life_stage)}${kind})`;
};

// The controller's default rule for an entry (ADR 0027), in kg, or null when it
// has none: a new row starts from it, and "Reset" goes back to it.
const defaultRule = (row) =>
  row.default_biomass_limit_kg == null || row.default_biomass_base_kg == null || row.default_f_max == null
    ? null
    : {
        biomass_limit_kg: row.default_biomass_limit_kg,
        biomass_base_kg: row.default_biomass_base_kg,
        f_max: row.default_f_max,
      };

const rowsInList = () => [...$("exp-hcr").querySelectorAll("tr[data-index]")];

// Every contract species: those that can carry an HCR and are not in the list yet
// can be chosen; the others are listed, greyed, for reference.
function fillSpeciesPicker() {
  const picker = $("exp-species-pick");
  const inList = new Set(rowsInList().map((tr) => tr.dataset.index));
  const byName = (a, b) => speciesText(expOptions.species[a]).localeCompare(speciesText(expOptions.species[b]));
  const indexes = [...expOptions.species.keys()];
  const eligible = indexes.filter((i) => expOptions.species[i].hcr_eligible).sort(byName);
  const others = indexes.filter((i) => !expOptions.species[i].hcr_eligible).sort(byName);
  const free = eligible.filter((i) => !inList.has(String(i)));
  picker.replaceChildren(
    new Option(
      free.length ? "Choose a species or functional group…" : "Every entry that can carry a rule is in the list",
      "",
    ),
  );
  const group = (label, items, disabled) => {
    if (items.length === 0) return;
    const g = document.createElement("optgroup");
    g.label = label;
    for (const i of items) {
      const option = new Option(speciesText(expOptions.species[i]), String(i));
      option.disabled = disabled;
      g.append(option);
    }
    picker.append(g);
  };
  group("Can carry a harvest control rule", free, false);
  group("Other entries of the contract (no fisheries authority settings: a rule would fail)", others, true);
  $("exp-species-add").disabled = free.length === 0;
  $("exp-species-count").textContent =
    `${expOptions.species.length} entries in the contract (species or functional groups), ` +
    `${eligible.length} can carry a rule.`;
}

function showRulesState() {
  const n = rowsInList().length;
  $("exp-rules-count").textContent = n
    ? `${n} rule${n === 1 ? "" : "s"} will be sent.`
    : "No rules: the experiment runs without harvest control rules. Add species above.";
  $("exp-hcr-table").hidden = n === 0;
}

// Adds a row for species `index`; `rule` (kg) fills its values. Returns the row.
function addRuleRow(index, rule) {
  const row = expOptions.species[index];
  const tr = el("tr");
  tr.dataset.index = String(index);
  tr.dataset.key = entryKey(row.species_code, row.life_stage);
  const inputs = [numberInput("limit", {}), numberInput("base", {}), numberInput("f_max", { max: "100" })];
  // Not part of the controller's default rule: "Reset to default" leaves it alone.
  const year = numberInput("start_year", { min: "1", max: "9999" });
  year.step = "1";
  year.placeholder = "from the start";
  year.classList.add("year");
  if (rule && rule.start_year != null) year.value = String(rule.start_year);
  const first = scenarioStartYear();
  const yearNote = el("div", first ? `blank: from ${first}` : "blank: from the start", "muted small");
  const fill = (values) => {
    inputs[0].value = String(tonnes(values.biomass_limit_kg));
    inputs[1].value = String(tonnes(values.biomass_base_kg));
    inputs[2].value = String(values.f_max);
  };
  const defaults = defaultRule(row);
  if (rule) fill(rule);
  // Under each input, the controller's default it can be compared with.
  const defaultNote = (text) => el("div", defaults ? `default ${text}` : "", "muted small");
  const notes = defaults
    ? [
        defaultNote(`${fmt(tonnes(defaults.biomass_limit_kg), 3)} t`),
        defaultNote(`${fmt(tonnes(defaults.biomass_base_kg), 3)} t`),
        defaultNote(fmt(defaults.f_max, 4)),
      ]
    : [el("div"), el("div"), el("div")];
  const species = el("td", row.species_name || row.species_code, "wrap");
  species.append(el("div", entryLabel(row.species_code, row.life_stage), "muted small"));
  const remove = el("button", "Remove", "secondary small-button");
  remove.type = "button";
  const reset = el("button", "Reset to default", "secondary small-button");
  reset.type = "button";
  reset.hidden = !defaults;
  reset.addEventListener("click", () => {
    fill(defaults);
    showSwitchNote();
  });
  remove.addEventListener("click", () => {
    tr.remove();
    fillSpeciesPicker();
    showRulesState();
  });
  const cell = (...nodes) => {
    const td = el("td");
    td.append(...nodes);
    return td;
  };
  // A base at or below the limit is allowed: the fisheries authority then runs
  // the rule as all-or-nothing at the limit (see the HCR README).
  const switchNote = el("div", "", "muted small");
  const showSwitchNote = () => {
    const [limit, base] = [inputs[0].value.trim(), inputs[1].value.trim()];
    const on = limit !== "" && base !== "" && Number(base) <= Number(limit);
    switchNote.textContent = on
      ? "Base at or below the limit: full fishing mortality above the limit, no fishing at or below it."
      : "";
    switchNote.hidden = !on;
  };
  inputs[0].addEventListener("input", showSwitchNote);
  inputs[1].addEventListener("input", showSwitchNote);
  showSwitchNote();
  tr.append(
    species,
    el("td", isGroup(row) ? memberNames(row).join(", ") : "—", "wrap"),
    cell(inputs[0], notes[0]),
    cell(inputs[1], notes[1], switchNote),
    cell(inputs[2], notes[2]),
    cell(year, yearNote),
    cell(reset, remove),
  );
  $("exp-hcr").append(tr);
  return tr;
}

$("exp-species-add").addEventListener("click", () => {
  const value = $("exp-species-pick").value;
  if (!expOptions || value === "") return;
  // A new row starts from the controller's default rule, when it has one.
  const tr = addRuleRow(Number(value), defaultRule(expOptions.species[Number(value)]));
  fillSpeciesPicker();
  showRulesState();
  tr.querySelector("input[name=limit]").focus();
});

// --- HCR configurations -------------------------------------------------------

function fillConfigurations(summaries, selected) {
  const select = $("exp-config");
  select.replaceChildren(new Option("(none: start empty)", ""));
  for (const c of summaries) {
    select.append(new Option(`${c.name} (${c.rule_count} rule${c.rule_count === 1 ? "" : "s"})`, c.id));
  }
  select.value = selected;
  expOptions.hcr_configurations = summaries;
}

function showConfigState() {
  const chosen = $("exp-config").value !== "";
  $("exp-config-save").disabled = !chosen;
  $("exp-config-delete").disabled = !chosen;
  const n = expOptions.hcr_configurations.length;
  $("exp-rules-source").textContent = n
    ? `(${n} saved configuration${n === 1 ? "" : "s"} for this scenario)`
    : "(no saved configurations for this scenario)";
}

// Replaces the list with a configuration's rules; returns the rules left out
// because their entry can no longer carry a rule here.
function applyRules(rules) {
  $("exp-hcr").replaceChildren();
  const left = [];
  for (const rule of rules) {
    const key = entryKey(rule.species_code, rule.life_stage);
    const index = expOptions.species.findIndex(
      (row) => row.hcr_eligible && entryKey(row.species_code, row.life_stage) === key,
    );
    if (index === -1) left.push(entryLabel(rule.species_code, rule.life_stage));
    else addRuleRow(index, rule);
  }
  fillSpeciesPicker();
  showRulesState();
  return left;
}

$("exp-config").addEventListener("change", async (event) => {
  clearMessages();
  const id = event.currentTarget.value;
  showConfigState();
  if (!id) {
    $("exp-config-name").value = "";
    applyRules([]);
    return;
  }
  const res = await call("GET", `${configsUrl()}/${id}`);
  if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
  if (!res.ok) return setError("exp-config-error", await errorText(res));
  const config = await res.json();
  if ($("exp-config").value !== id) return; // another one chosen meanwhile
  $("exp-config-name").value = config.name;
  const left = applyRules(config.rules);
  if (left.length) {
    setError("exp-config-error", `Left out, no longer able to carry a rule here: ${left.join(", ")}. Saving drops them.`);
  }
});

// The rules to send (every row of the list), or an error message for the first
// row that is not complete. With `endDate` (submit), a start year must also lie
// within the run, as the API checks; a saved configuration has no end date.
// One rule from a row's inputs (tonnes typed, kg sent), or the reason it is
// refused. Shared by the experiment form and the Harvest control rules tab.
function ruleFromInputs(code, stage, value) {
  const label = entryLabel(code, stage);
  const [limit, base, fmax] = [value("limit"), value("base"), value("f_max")].map(Number);
  if (![value("limit"), value("base"), value("f_max")].every((v) => v !== "")) {
    return { error: `${label}: fill in the biomass limit, the biomass base and the fishing mortality, or remove it.` };
  }
  if (!(limit > 0)) return { error: `${label}: the biomass limit must be above 0 t.` };
  if (!(base > 0)) return { error: `${label}: the biomass base must be above 0 t.` };
  if (!(fmax > 0 && fmax <= 100)) return { error: `${label}: the fishing mortality must be above 0 and at most 100.` };
  const yearText = value("start_year");
  const startYear = Number(yearText);
  if (yearText !== "" && !(Number.isInteger(startYear) && startYear >= 1 && startYear <= 9999)) {
    return { error: `${label}: the start year must be a whole year, for example 2025, or blank.` };
  }
  return {
    rule: {
      species_code: code,
      life_stage: stage,
      biomass_limit_kg: kilograms(limit),
      biomass_base_kg: kilograms(base),
      f_max: fmax,
      ...(yearText !== "" ? { start_year: startYear } : {}),
    },
  };
}

function collectRules(endDate) {
  const rules = [];
  for (const tr of rowsInList()) {
    const row = expOptions.species[Number(tr.dataset.index)];
    const value = (name) => tr.querySelector(`input[name=${name}]`).value.trim();
    const { rule, error } = ruleFromInputs(row.species_code, row.life_stage, value);
    if (error) return { error };
    if (rule.start_year !== undefined && endDate) {
      const [first, last] = [scenarioStartYear() ?? 1, lastRunYear(endDate)];
      if (rule.start_year < first || rule.start_year > last) {
        const label = entryLabel(row.species_code, row.life_stage);
        return { error: `${label}: the start year must be within the run, ${first} to ${last}, or blank.` };
      }
    }
    rules.push(rule);
  }
  return { rules };
}

const describeRules = (rules) =>
  rules.length === 0
    ? "no harvest control rules"
    : `${rules.length} harvest control rule${rules.length === 1 ? "" : "s"} (${rules
        .map((r) => entryLabel(r.species_code, r.life_stage))
        .join(", ")})`;

// Shows a refused request: every problem when the API lists them.
async function showRefusal(res, errorId, listId, intro) {
  const body = await res.clone().json().catch(() => null);
  const problems = body && body.error && body.error.details && body.error.details.problems;
  if (Array.isArray(problems)) {
    $(listId).replaceChildren(...problems.map((p) => el("li", p)));
    $(listId).hidden = false;
    return setError(errorId, intro);
  }
  return setError(errorId, await errorText(res));
}

async function refreshConfigurations(selected) {
  const res = await call("GET", configsUrl());
  if (!res.ok) return;
  const { configurations } = await res.json();
  fillConfigurations(
    configurations.map((c) => ({ id: c.id, name: c.name, rule_count: c.rules.length, updated_at: c.updated_at })),
    selected,
  );
  showConfigState();
}

async function saveConfiguration(button, asNew) {
  clearMessages();
  if (!expOptions) return;
  const name = $("exp-config-name").value.trim();
  if (!name) return setError("exp-config-error", "Give the configuration a name.");
  const { rules, error } = collectRules();
  if (error) return setError("exp-config-error", error);
  const id = $("exp-config").value;
  busy(button, async () => {
    const res = asNew
      ? await call("POST", configsUrl(), { name, rules })
      : await call("PUT", `${configsUrl()}/${id}`, { name, rules });
    if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
    if (!res.ok) return showRefusal(res, "exp-config-error", "exp-config-problems", "The configuration was not saved:");
    const saved = await res.json();
    await refreshConfigurations(saved.id);
    $("exp-config-notice").textContent = `Saved “${saved.name}” with ${describeRules(saved.rules)}.`;
    $("exp-config-notice").hidden = false;
  }).then(showConfigState); // busy() re-enables the button; Save needs a chosen one
}

$("exp-config-save").addEventListener("click", (event) => saveConfiguration(event.currentTarget, false));
$("exp-config-new").addEventListener("click", (event) => saveConfiguration(event.currentTarget, true));

$("exp-config-delete").addEventListener("click", (event) => {
  clearMessages();
  const id = $("exp-config").value;
  if (!expOptions || !id) return;
  const name = $("exp-config-name").value.trim() || "this configuration";
  if (!window.confirm(`Delete “${name}”? Experiments already submitted keep their rules.`)) return;
  busy(event.currentTarget, async () => {
    const res = await call("DELETE", `${configsUrl()}/${id}`);
    if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
    if (!res.ok && res.status !== 404) return setError("exp-config-error", await errorText(res));
    await refreshConfigurations("");
    $("exp-config-name").value = "";
    $("exp-config-notice").textContent = `Deleted “${name}”. The rules stay on screen until you change them.`;
    $("exp-config-notice").hidden = false;
  }).then(showConfigState);
});

// --- submit -------------------------------------------------------------------

$("exp-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  clearMessages();
  if (!expOptions) return;
  if (!form.exp_name.value.trim()) return setError("exp-submit-error", "Give the experiment a name.");
  if (!form.end_date.value) return setError("exp-submit-error", "Choose an end date.");
  const { rules, error } = collectRules(form.end_date.value);
  if (error) return setError("exp-submit-error", error);
  const request = {
    name: form.exp_name.value.trim(),
    scenario_name: expOptions.scenario_name,
    end_date_time: `${form.end_date.value}T00:00:00Z`,
    is_mse_run: form.is_mse_run.checked,
    climate_scenario: expOptions.climate_scenario_required ? form.climate_scenario.value : null,
    harvest_control_rules: rules,
  };
  busy($("exp-submit"), async () => {
    const res = await call("POST", "/experiments", request);
    if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
    if (!res.ok) return showRefusal(res, "exp-submit-error", "exp-problems", "The controller would refuse this experiment:");
    const created = await res.json();
    const where = created.queue_position ? `, position ${created.queue_position} in the queue` : "";
    $("exp-submitted").textContent =
      `“${created.name}” is ${created.status}${where}, with ${describeRules(rules)}. ` +
      `It takes ${created.pods_required} Ecopath pod(s).`;
    $("exp-submitted").hidden = false;
    loadMyExperiments();
  });
});

// --- my experiments --------------------------------------------------------------

const CANCELLABLE = new Set(["queued", "submitting", "submitted", "initialising", "initialised", "running"]);

async function loadMyExperiments() {
  const body = $("exp-list");
  setError("exp-list-error", "");
  const res = await call("GET", "/experiments?size=20&sort=-created_at");
  if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
  if (!res.ok) return setError("exp-list-error", await errorText(res));
  const page = await res.json();
  $("exp-total").textContent = page.total > page.items.length ? `(${page.items.length} of ${page.total})` : `(${page.total})`;
  body.replaceChildren();
  if (page.items.length === 0) {
    const td = el("td", "No experiments yet.", "muted");
    td.colSpan = 8;
    const tr = el("tr");
    tr.append(td);
    body.append(tr);
    return;
  }
  for (const e of page.items) {
    const tr = el("tr");
    const status = el("td", e.status);
    if (e.stalled) status.append(" ", el("span", "stalled", "badge"));
    if (e.error) status.title = e.error;
    const action = el("td", undefined, "actions-cell");
    const detail = el("tr", undefined, "detail-row");
    detail.hidden = true;
    action.append(detailsButton(e, detail));
    if (CANCELLABLE.has(e.status)) {
      const cancel = el("button", "Cancel", "secondary small-button");
      cancel.type = "button";
      cancel.addEventListener("click", () =>
        busy(cancel, async () => {
          if (!window.confirm(`Cancel “${e.name}”?`)) return;
          const r = await call("POST", `/experiments/${e.id}/cancel`);
          if (!r.ok) return setError("exp-list-error", await errorText(r));
          loadMyExperiments();
        }),
      );
      action.append(cancel);
    }
    if (e.status === "completed") action.append(downloadButton(e));
    tr.append(
      el("td", e.name, "wrap"),
      el("td", e.scenario_name),
      status,
      el("td", e.progress === null || e.progress === undefined ? "—" : `${Math.round(e.progress * 100)} %`),
      el("td", e.queue_position ?? "—"),
      el("td", e.pods_required),
      el("td", when(e.created_at)),
      action,
    );
    body.append(tr, detail);
    if (openDetails.has(e.id)) showDetails(e.id, detail, action.firstChild);
  }
}

// --- experiment details ------------------------------------------------------------
// A row under the experiment, filled from GET /experiments/{id}: the stored request
// (what was sent to the controller), its simulations and newest events. Open rows
// stay open across Refresh.

const openDetails = new Set();

function detailsButton(e, detail) {
  const button = el("button", "Details", "secondary small-button");
  button.type = "button";
  button.setAttribute("aria-expanded", "false");
  button.addEventListener("click", () =>
    busy(button, async () => {
      if (!detail.hidden) {
        detail.hidden = true;
        openDetails.delete(e.id);
        button.textContent = "Details";
        button.setAttribute("aria-expanded", "false");
        return;
      }
      openDetails.add(e.id);
      await showDetails(e.id, detail, button);
    }),
  );
  return button;
}

async function showDetails(id, detail, button) {
  const cell = el("td");
  cell.colSpan = 8;
  cell.append(el("p", "Loading…", "muted"));
  detail.replaceChildren(cell);
  detail.hidden = false;
  button.textContent = "Hide";
  button.setAttribute("aria-expanded", "true");
  const res = await call("GET", `/experiments/${encodeURIComponent(id)}`);
  if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
  if (!res.ok) {
    cell.replaceChildren(el("p", await errorText(res), "error"));
    return;
  }
  cell.replaceChildren(...renderDetails(await res.json()));
}

function facts(pairs) {
  const dl = el("dl", undefined, "facts");
  for (const [label, value] of pairs) {
    if (value === null || value === undefined || value === "") continue;
    dl.append(el("dt", label), el("dd", value));
  }
  return dl;
}

function table(headers, rows) {
  const t = el("table");
  const head = el("tr");
  for (const h of headers) head.append(el("th", h));
  const thead = el("thead");
  thead.append(head);
  const tbody = el("tbody");
  for (const cells of rows) {
    const tr = el("tr");
    for (const c of cells) tr.append(el("td", c));
    tbody.append(tr);
  }
  t.append(thead, tbody);
  const wrap = el("div", undefined, "table-wrap");
  wrap.append(t);
  return wrap;
}

function renderDetails(d) {
  const r = d.request || {};
  const rules = r.harvest_control_rules || [];
  const source = {
    configuration: `saved configuration “${r.hcr_configuration_name ?? "?"}”`,
    request: "typed in the request",
    none: "none",
  }[r.harvest_control_rules_source] ?? r.harvest_control_rules_source;
  const counts = Object.entries(d.simulation_counts || {}).map(([k, n]) => `${n} ${k}`).join(", ");
  const parts = [
    facts([
      ["Experiment id", d.id],
      ["Owner", d.owner_username ?? d.owner_id],
      ["Status", d.controller_status_raw ? `${d.status} (controller: ${d.controller_status_raw})` : d.status],
      ["Error", d.error],
      ["Stalled", d.stalled ? d.stalled_reason || "yes" : null],
      ["Scenario", r.scenario_name ?? d.scenario_name],
      ["End (UTC, as sent)", r.end_date_time],
      ["Climate scenario", r.climate_scenario || "none"],
      ["Run", d.is_mse_run ? `MSE, ${d.pods_required} simulations` : "single simulation"],
      ["Simulations", counts],
      ["Rules", source],
      ["Outputs", d.outputs_state],
      ["Protocol version", d.protocol_version],
      ["Cloned from", d.cloned_from_id],
      ["Created", when(d.created_at)],
      ["Submitted", d.submitted_at ? when(d.submitted_at) : null],
      ["Started", d.started_at ? when(d.started_at) : null],
      ["Finished", d.finished_at ? when(d.finished_at) : null],
      ["Completed", d.completed_at ? when(d.completed_at) : null],
      ["Cancel requested", d.cancel_requested_at ? when(d.cancel_requested_at) : null],
    ]),
    el("h4", `Harvest control rules (${rules.length})`),
  ];
  parts.push(
    rules.length === 0
      ? el("p", "No rules were sent.", "muted small")
      : table(
          ["Entry", "Life stage", "Biomass limit (t)", "Biomass base (t)", "F max", "Start year"],
          rules.map((x) => [
            x.species_code,
            x.life_stage || "—",
            fmt(tonnes(x.biomass_limit_kg), 3),
            fmt(tonnes(x.biomass_base_kg), 3),
            fmt(x.f_max, 4),
            x.start_year != null ? String(x.start_year) : "from the start",
          ]),
        ),
  );
  parts.push(el("h4", `Simulations (${(d.simulations || []).length})`));
  parts.push(
    !d.simulations || d.simulations.length === 0
      ? el("p", "The controller has reported none yet.", "muted small")
      : table(
          ["#", "Status", "Progress", "Model month", "Started", "Pod"],
          d.simulations.map((s) => [
            s.order,
            s.status_raw,
            `${Math.round(s.progress * 100)} %`,
            s.simulation_current ? s.simulation_current.slice(0, 7) : "—",
            s.simulation_started ? when(s.simulation_started) : "—",
            s.ecology_host ?? "—",
          ]),
        ),
  );
  const events = el("details");
  events.append(el("summary", `Events (${(d.events || []).length}, newest first)`));
  events.append(
    table(
      ["When", "Event", "Data"],
      (d.events || []).map((v) => [when(v.at), v.type, JSON.stringify(v.data)]),
    ),
  );
  const raw = el("details");
  raw.append(
    el("summary", "Request as stored (JSON, biomass in kg; the controller gets the same values)"),
    el("pre", JSON.stringify(d.request, null, 2)),
  );
  parts.push(events, raw);
  return parts;
}

// The .nc through a presigned link (GET .../outputs/download-url): the browser fetches
// it from the bucket directly; the link works for PRESIGNED_URL_TTL_SECONDS (1 hour by
// default). In local mode (no S3) the link is the API's own download path.
function downloadButton(e) {
  const button = el("button", "Download .nc", "secondary small-button");
  button.type = "button";
  button.addEventListener("click", () =>
    busy(button, async () => {
      setError("exp-list-error", "");
      $("exp-list-notice").hidden = true;
      const r = await call("GET", `/experiments/${e.id}/outputs/download-url?file=nc`);
      if (r.status === 401) return signedOut("Your session has ended. Sign in again.");
      if (!r.ok) return setError("exp-list-error", await errorText(r));
      const link = await r.json();
      const size = (link.size_bytes / 1024 / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 });
      const until = link.expires_at ? `; the link works until ${when(link.expires_at)}` : "";
      $("exp-list-notice").textContent = `Downloading ${link.file_name} (${size} MB)${until}.`;
      $("exp-list-notice").hidden = false;
      window.location.assign(link.url); // Content-Disposition: attachment, so the page stays
    }),
  );
  return button;
}

$("exp-refresh").addEventListener("click", (event) => busy(event.currentTarget, loadMyExperiments));

// --- species (everyone) ------------------------------------------------------

const SPECIES_PAGE_SIZE = 25;
let speciesPage = 1;

function speciesQuery(page) {
  const form = $("species-filter");
  const params = new URLSearchParams();
  for (const name of ["q", "isscaap_group", "family", "order_or_higher_taxa"]) {
    const value = form[name].value.trim();
    if (value) params.set(name, value);
  }
  params.set("sort", form.sort.value);
  params.set("page", String(page));
  params.set("size", String(SPECIES_PAGE_SIZE));
  return params;
}

async function loadSpecies(page) {
  const body = $("species");
  setError("species-error", "");
  const res = await call("GET", `/species?${speciesQuery(page)}`);
  if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
  if (!res.ok) {
    body.replaceChildren();
    return setError("species-error", await errorText(res));
  }
  const result = await res.json();
  speciesPage = result.page;
  const pages = Math.max(1, Math.ceil(result.total / result.size));
  $("species-total").textContent = `(${result.total.toLocaleString()})`;
  $("species-page").textContent = `Page ${result.page.toLocaleString()} of ${pages.toLocaleString()}`;
  $("species-prev").disabled = result.page <= 1;
  $("species-next").disabled = result.page >= pages;
  body.replaceChildren();
  if (result.items.length === 0) {
    const td = el("td", "No species match.", "muted");
    td.colSpan = 7;
    const tr = el("tr");
    tr.append(td);
    body.append(tr);
    return;
  }
  for (const s of result.items) {
    const tr = el("tr");
    tr.append(
      el("td", s.species_code),
      el("td", s.name ?? "—", "wrap"),
      el("td", s.scientific_name ?? "—", "wrap"),
      el("td", s.family ?? "—"),
      el("td", s.order_or_higher_taxa ?? "—", "wrap"),
      el("td", s.isscaap_group ?? "—"),
      el("td", s.source),
    );
    body.append(tr);
  }
}

$("species-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadSpecies(1);
});
$("species-filter").sort.addEventListener("change", () => loadSpecies(1));
$("species-clear").addEventListener("click", () => {
  $("species-filter").reset();
  loadSpecies(1);
});
$("species-prev").addEventListener("click", () => loadSpecies(speciesPage - 1));
$("species-next").addEventListener("click", () => loadSpecies(speciesPage + 1));

// --- species import and export (admins) --------------------------------------

const SPECIES_COLUMNS = [
  "species_code", "name", "scientific_name", "family", "order_or_higher_taxa", "isscaap_group", "source",
];
// As the API: a table column takes the file column of its own name, else its
// ASFIS header, so FAO's ASFIS file needs no mapping.
const ASFIS_HEADERS = {
  species_code: "Alpha3_Code",
  name: "English_name",
  scientific_name: "Scientific_Name",
  family: "Family",
  order_or_higher_taxa: "Order or higher taxa",
  isscaap_group: "ISSCAAP_Group",
};
const normHeader = (h) => h.trim().split(/\s+/).join(" ").toLowerCase();

let importFile = null;
let checkedKey = null; // file and options of the last clean dry run

// The first line of a CSV, with quoted cells.
function parseHeader(text, delimiter) {
  const line = text.replace(/^﻿/, "");
  const sep = delimiter === "tab" ? "\t" : delimiter;
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      cells.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") break;
    else cell += ch;
  }
  cells.push(cell.trim());
  return cells.filter((c) => c);
}

function importParams(dryRun) {
  const form = $("species-import");
  const params = new URLSearchParams({
    mode: form.mode.value,
    dry_run: String(dryRun),
    delimiter: form.delimiter.value,
    default_source: form.default_source.value,
  });
  // Every column explicitly: what the form shows is what the API uses.
  for (const select of $("species-mapping-rows").querySelectorAll("select")) {
    params.append("map", `${select.name}:${select.value}`);
  }
  return params;
}

function importKey() {
  if (!importFile) return null;
  const f = importFile;
  return JSON.stringify([f.name, f.size, f.lastModified, importParams(true).toString()]);
}

function resetCheck() {
  checkedKey = null;
  $("species-apply").disabled = true;
}

async function readHeader() {
  resetCheck();
  $("species-report").hidden = true;
  setError("species-import-error", "");
  const form = $("species-import");
  importFile = form.file.files[0] || null;
  const box = $("species-mapping-rows");
  box.replaceChildren();
  if (!importFile) {
    $("species-mapping").hidden = true;
    return;
  }
  const headers = parseHeader(await importFile.slice(0, 65536).text(), form.delimiter.value);
  for (const target of SPECIES_COLUMNS) {
    const label = el("label", target);
    const select = document.createElement("select");
    select.name = target;
    select.append(new Option("(not mapped)", ""));
    for (const h of headers) select.append(new Option(h, h));
    const asfis = ASFIS_HEADERS[target];
    const guess =
      headers.find((h) => normHeader(h) === normHeader(target)) ??
      (asfis ? headers.find((h) => normHeader(h) === normHeader(asfis)) : undefined);
    select.value = guess ?? "";
    select.addEventListener("change", resetCheck);
    label.append(select);
    box.append(label);
  }
  $("species-mapping").hidden = false;
}

function countText(c) {
  if (c.count === 0) return "0";
  const more = c.count > c.codes.length ? ", …" : "";
  return `${c.count.toLocaleString()} (${c.codes.join(", ")}${more})`;
}

function showReport(r) {
  $("species-report").hidden = false;
  $("species-report-title").textContent = r.applied
    ? "Imported"
    : r.errors.length
      ? r.dry_run ? "Check: the file has errors, nothing would change" : "Not imported: the file has errors"
      : "Check: ready to import";
  const facts = [
    ["Mode", r.mode],
    ["Rows read", r.rows_read.toLocaleString()],
    ["Inserted", countText(r.inserted)],
    ["Updated", countText(r.updated)],
    ["Unchanged", r.unchanged.toLocaleString()],
    ["Deleted", countText(r.deleted)],
    ["Mapping", Object.entries(r.mapping).map(([t, h]) => `${t} ← ${h}`).join("; ") || "none"],
    ["Default source", r.default_source],
  ];
  const dl = $("species-report-facts");
  dl.replaceChildren();
  for (const [k, v] of facts) dl.append(el("dt", k), el("dd", v));
  const errors = $("species-report-error-list");
  errors.replaceChildren();
  for (const e of r.errors) errors.append(el("li", e.line ? `Line ${e.line}: ${e.message}` : e.message));
  $("species-report-errors").hidden = r.errors.length === 0;
  const warnings = $("species-report-warning-list");
  warnings.replaceChildren();
  for (const w of r.warnings) warnings.append(el("li", w));
  $("species-report-warnings").hidden = r.warnings.length === 0;
}

async function runImport(dryRun) {
  setError("species-import-error", "");
  if (!importFile) return setError("species-import-error", "Choose a CSV file first.");
  const key = importKey();
  const res = await call("POST", `/admin/species/import?${importParams(dryRun)}`, undefined, {
    raw: importFile,
    type: "text/csv",
  });
  if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
  let report = null;
  if (res.ok) report = await res.json();
  else if (res.status === 422) {
    const body = await res.json().catch(() => null);
    const details = body && body.error && body.error.details;
    if (details && details.mode) report = details;
    else {
      const message = body && body.error ? body.error.message : "The API answered 422.";
      return setError("species-import-error", message);
    }
  } else return setError("species-import-error", await errorText(res));
  showReport(report);
  if (dryRun) {
    checkedKey = report.errors.length === 0 ? key : null;
    $("species-apply").disabled = checkedKey === null;
  } else if (report.applied) {
    resetCheck();
    loadSpecies(speciesPage);
  }
}

$("species-import").file.addEventListener("change", readHeader);
$("species-import").delimiter.addEventListener("change", readHeader);
$("species-import").mode.addEventListener("change", resetCheck);
$("species-import").default_source.addEventListener("change", resetCheck);

$("species-check").addEventListener("click", (event) => {
  busy(event.currentTarget, () => runImport(true));
});

$("species-apply").addEventListener("click", (event) => {
  const button = event.currentTarget;
  if (importKey() !== checkedKey) {
    resetCheck();
    return setError("species-import-error", "The file or the options changed: check again first.");
  }
  if (
    $("species-import").mode.value === "replace" &&
    !window.confirm("Replace the whole species table with this file? Rows not in it will be deleted.")
  ) return;
  busy(button, () => runImport(false));
});

$("species-export").addEventListener("click", (event) => {
  busy(event.currentTarget, async () => {
    setError("species-import-error", "");
    const res = await call("GET", "/admin/species/export.csv");
    if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
    if (!res.ok) return setError("species-import-error", await errorText(res));
    const url = URL.createObjectURL(await res.blob());
    const a = el("a");
    a.href = url;
    a.download = "species.csv";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
});

// --- scenario catalog (everyone) ---------------------------------------------
// One scenario's entries: species, or functional groups with their species
// (ADR 0029). The list is filtered here; the API answers it whole.

let catalogData = null;
let scenarioNames = null;

// The scenario names, asked once per sign-in, into each scenario picker.
async function fillScenarioPicker(select) {
  if (!scenarioNames) {
    const res = await call("GET", "/scenarios");
    if (res.status === 401) {
      signedOut("Your session has ended. Sign in again.");
      return false;
    }
    if (!res.ok) throw new Error(await errorText(res));
    scenarioNames = (await res.json()).scenarios.map((s) => s.name);
  }
  if (select.options.length === 0) {
    for (const name of scenarioNames) select.append(new Option(name, name));
  }
  return scenarioNames.length > 0;
}

async function openCatalog() {
  setError("catalog-error", "");
  try {
    if (!(await fillScenarioPicker($("catalog-filter").scenario))) return;
  } catch (err) {
    return setError("catalog-error", err.message);
  }
  await loadCatalog();
}

async function loadCatalog() {
  const name = $("catalog-filter").scenario.value;
  const loading = el("tr");
  const cell = el("td", "Loading…", "muted");
  cell.colSpan = 6;
  loading.append(cell);
  $("catalog-entries").replaceChildren(loading);
  setError("catalog-error", "");
  const res = await call("GET", `/scenarios/${encodeURIComponent(name)}/catalog`);
  if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
  if (!res.ok) {
    $("catalog-entries").replaceChildren();
    return setError("catalog-error", await errorText(res));
  }
  catalogData = await res.json();
  renderCatalog();
}

function membersCell(entry) {
  const td = el("td", "", "wrap");
  if (!isGroup(entry)) {
    td.textContent = "—";
    return td;
  }
  const details = el("details");
  details.append(el("summary", `${entry.members.length} species`));
  const table = el("table");
  const head = el("tr");
  for (const h of ["Code", "Name", "Scientific name", "Name in the partner list", "CMSY group", "CMSY stock id"]) {
    head.append(el("th", h));
  }
  table.append(head);
  for (const m of entry.members) {
    const tr = el("tr");
    for (const v of [m.species_code, m.species_name, m.scientific_name, m.name_in_source, m.cmsy_group, m.cmsy_stock_id]) {
      tr.append(el("td", v || "—"));
    }
    table.append(tr);
  }
  details.append(table);
  td.append(details);
  return td;
}

// Words of the search must each start a word of the code, name, scientific
// name or (for a group) a member's code or names, as the species search does.
function entryMatches(entry, words) {
  const text = [
    entry.species_code, entry.life_stage, entry.name, entry.scientific_name,
    ...entry.members.flatMap((m) => [m.species_code, m.species_name, m.scientific_name, m.name_in_source]),
  ]
    .filter((x) => x)
    .join(" ")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u);
  return words.every((w) => text.some((t) => t.startsWith(w)));
}

function renderCatalog() {
  const c = catalogData;
  if (!c) return;
  const form = $("catalog-filter");
  const words = form.q.value.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w);
  const shown = c.species.filter((s) => (!form.eligible.checked || s.hcr_eligible) && entryMatches(s, words));
  const groups = c.species.filter(isGroup);
  const place = [c.location.subregion, c.location.region, c.location.continent].filter((x) => x).join(", ");
  $("catalog-total").textContent = `(${shown.length} of ${c.species.length})`;
  const facts = [
    ["Status", c.status === "complete" ? "complete: every entry has a name" : "partial: see notes and differences"],
    ["Entries", `${c.species.length} (${groups.length} functional groups, ${c.species.length - groups.length} species)`],
    ["Can carry a rule", String(c.species.filter((s) => s.hcr_eligible).length)],
    ["Where", place || "—"],
    ["Climate scenarios", c.climate_scenarios.join(", ") || "none"],
    ["Fleets", c.fleets.map((f) => `${f.gear_code} ${f.country_code}`).join(", ") || "none"],
  ];
  const dl = $("catalog-facts");
  dl.replaceChildren();
  for (const [k, v] of facts) dl.append(el("dt", k), el("dd", v));
  for (const [box, list, items] of [
    ["catalog-notes-box", "catalog-notes", c.notes],
    ["catalog-drift-box", "catalog-drift", c.drift],
  ]) {
    $(list).replaceChildren(...items.map((n) => el("li", n)));
    $(box).hidden = items.length === 0;
  }
  const body = $("catalog-entries");
  body.replaceChildren();
  if (shown.length === 0) {
    const tr = el("tr");
    const td = el("td", "No entry matches.", "muted");
    td.colSpan = 6;
    tr.append(td);
    body.append(tr);
  }
  for (const s of shown) {
    const tr = el("tr");
    const kind = el("td");
    kind.append(el("span", isGroup(s) ? "functional group" : "species", "badge"));
    tr.append(
      el("td", entryLabel(s.species_code, s.life_stage)),
      kind,
      el("td", s.name || "—", "wrap"),
      el("td", s.scientific_name || "—", "wrap"),
      el("td", s.hcr_eligible ? "yes" : "no"),
      membersCell(s),
    );
    body.append(tr);
  }
}

$("catalog-filter").addEventListener("submit", (event) => event.preventDefault());
$("catalog-filter").scenario.addEventListener("change", loadCatalog);
$("catalog-filter").q.addEventListener("input", renderCatalog);
$("catalog-filter").eligible.addEventListener("change", renderCatalog);

// --- functional groups import and export (admins) ----------------------------

const GROUP_COLUMNS = [
  "group_code", "group_name", "name_source", "species_code", "name_in_source",
  "cmsy_group", "cmsy_stock_id", "continent", "region", "subregion", "scientific_name",
];
// As the API: a column takes the file column of its own name, else the
// partner list's header.
const PARTNER_HEADERS = {
  group_code: "Stock",
  group_name: "GroupMICE",
  species_code: "Species",
  name_in_source: "Name",
  cmsy_group: "GroupCMSY",
  cmsy_stock_id: "SpecCode",
  continent: "Continent",
  region: "Region",
  subregion: "Subregion",
  scientific_name: "ScientificName",
};

let groupsFile = null;
let groupsCheckedKey = null; // scenario, file and options of the last clean dry run

const groupsScenario = () => $("groups-import").scenario.value;

async function openGroupsImport() {
  setError("groups-import-error", "");
  try {
    await fillScenarioPicker($("groups-import").scenario);
  } catch (err) {
    setError("groups-import-error", err.message);
  }
}

function groupsParams(dryRun) {
  const form = $("groups-import");
  const params = new URLSearchParams({
    dry_run: String(dryRun),
    delimiter: form.delimiter.value,
    name_source: form.name_source.value,
  });
  for (const select of $("groups-mapping-rows").querySelectorAll("select")) {
    params.append("map", `${select.name}:${select.value}`);
  }
  return params;
}

function groupsKey() {
  if (!groupsFile) return null;
  const f = groupsFile;
  return JSON.stringify([groupsScenario(), f.name, f.size, f.lastModified, groupsParams(true).toString()]);
}

function resetGroupsCheck() {
  groupsCheckedKey = null;
  $("groups-apply").disabled = true;
}

async function readGroupsHeader() {
  resetGroupsCheck();
  $("groups-report").hidden = true;
  setError("groups-import-error", "");
  const form = $("groups-import");
  groupsFile = form.file.files[0] || null;
  const box = $("groups-mapping-rows");
  box.replaceChildren();
  if (!groupsFile) {
    $("groups-mapping").hidden = true;
    return;
  }
  const headers = parseHeader(await groupsFile.slice(0, 65536).text(), form.delimiter.value);
  for (const target of GROUP_COLUMNS) {
    const label = el("label", target === "scientific_name" ? "scientific_name (checked only)" : target);
    const select = document.createElement("select");
    select.name = target;
    select.append(new Option("(not mapped)", ""));
    for (const h of headers) select.append(new Option(h, h));
    const partner = PARTNER_HEADERS[target];
    const guess =
      headers.find((h) => normHeader(h) === normHeader(target)) ??
      (partner ? headers.find((h) => normHeader(h) === normHeader(partner)) : undefined);
    select.value = guess ?? "";
    select.addEventListener("change", resetGroupsCheck);
    label.append(select);
    box.append(label);
  }
  $("groups-mapping").hidden = false;
}

function showGroupsReport(r) {
  $("groups-report").hidden = false;
  $("groups-report-title").textContent = r.applied
    ? `Imported into ${r.scenario_name}`
    : r.errors.length
      ? r.dry_run ? "Check: the file has errors, nothing would change" : "Not imported: the file has errors"
      : `Check: ready to replace the groups of ${r.scenario_name}`;
  const facts = [
    ["Rows read", r.rows_read.toLocaleString()],
    ["Groups in the file", countText(r.groups)],
    ["Species in the file", r.species.toLocaleString()],
    ["Groups added", countText(r.added)],
    ["Groups removed", countText(r.removed)],
    ["Groups changed", countText(r.changed)],
    ["Mapping", Object.entries(r.mapping).map(([t, h]) => `${t} ← ${h}`).join("; ") || "none"],
  ];
  const dl = $("groups-report-facts");
  dl.replaceChildren();
  for (const [k, v] of facts) dl.append(el("dt", k), el("dd", v));
  $("groups-report-error-list").replaceChildren(
    ...r.errors.map((e) => el("li", e.line ? `Line ${e.line}: ${e.message}` : e.message)),
  );
  $("groups-report-errors").hidden = r.errors.length === 0;
  $("groups-report-warning-list").replaceChildren(...r.warnings.map((w) => el("li", w)));
  $("groups-report-warnings").hidden = r.warnings.length === 0;
}

async function runGroupsImport(dryRun) {
  setError("groups-import-error", "");
  if (!groupsFile) return setError("groups-import-error", "Choose a CSV file first.");
  const key = groupsKey();
  const path = `/admin/scenarios/${encodeURIComponent(groupsScenario())}/groups/import?${groupsParams(dryRun)}`;
  const res = await call("POST", path, undefined, { raw: groupsFile, type: "text/csv" });
  if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
  let report = null;
  if (res.ok) report = await res.json();
  else if (res.status === 422) {
    const body = await res.json().catch(() => null);
    const details = body && body.error && body.error.details;
    if (details && details.scenario_name) report = details;
    else {
      const message = body && body.error ? body.error.message : "The API answered 422.";
      return setError("groups-import-error", message);
    }
  } else return setError("groups-import-error", await errorText(res));
  showGroupsReport(report);
  if (dryRun) {
    groupsCheckedKey = report.errors.length === 0 ? key : null;
    $("groups-apply").disabled = groupsCheckedKey === null;
  } else if (report.applied) {
    resetGroupsCheck();
    if (catalogData && catalogData.scenario_name === report.scenario_name) catalogData = null;
    hcrCatalogs.delete(report.scenario_name);
  }
}

$("groups-import").file.addEventListener("change", readGroupsHeader);
$("groups-import").delimiter.addEventListener("change", readGroupsHeader);
$("groups-import").name_source.addEventListener("change", resetGroupsCheck);
$("groups-import").scenario.addEventListener("change", () => {
  resetGroupsCheck();
  $("groups-report").hidden = true;
});

$("groups-check").addEventListener("click", (event) => {
  busy(event.currentTarget, () => runGroupsImport(true));
});

$("groups-apply").addEventListener("click", (event) => {
  const button = event.currentTarget;
  if (groupsKey() !== groupsCheckedKey) {
    resetGroupsCheck();
    return setError("groups-import-error", "The scenario, the file or the options changed: check again first.");
  }
  const scenario = groupsScenario();
  if (!window.confirm(`Replace every functional group of ${scenario} with this file? Groups not in it are deleted.`)) {
    return;
  }
  busy(button, () => runGroupsImport(false));
});

$("groups-export").addEventListener("click", (event) => {
  busy(event.currentTarget, async () => {
    setError("groups-import-error", "");
    const scenario = groupsScenario();
    if (!scenario) return setError("groups-import-error", "Choose a scenario first.");
    const res = await call("GET", `/admin/scenarios/${encodeURIComponent(scenario)}/groups/export.csv`);
    if (res.status === 401) return signedOut("Your session has ended. Sign in again.");
    if (!res.ok) return setError("groups-import-error", await errorText(res));
    const url = URL.createObjectURL(await res.blob());
    const a = el("a");
    a.href = url;
    a.download = `${scenario}.groups.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
});

// --- harvest control rules ---------------------------------------------------
// Your configurations in every scenario (one GET /scenarios/{name}/hcr-configurations
// per scenario) or in one. Each can be edited (PUT: its name and its whole set of
// rules) or deleted, and a new one saved (POST) for the chosen scenario. Biomass
// is typed and shown in tonnes and sent in kg (ADR 0022). New rows start empty:
// the controller's defaults prefill rows only in the New experiment form.
// Admins can switch to every user's, read only (GET /admin/hcr-configurations,
// ADR 0031), HCR_PAGE_SIZE at a time with Previous and Next: only the owner changes
// a configuration. The API checks it all again.

const hcrCatalogs = new Map(); // scenario name -> its catalog, for names and the entry picker
let hcrShown = { configurations: [], all: false, total: 0 };
let hcrPage = 1; // page of the admins' every-user list
const HCR_PAGE_SIZE = 20; // boxes are tall: fewer than the API's default 50
let hcrEditing = null; // id of the configuration open in the editor, "new", or null

const hcrUrl = (scenario) => `/scenarios/${encodeURIComponent(scenario)}/hcr-configurations`;
const sessionEnded = () => signedOut("Your session has ended. Sign in again.");

async function openHcr() {
  setError("hcr-error", "");
  const form = $("hcr-filter");
  const admin = me.role === "admin";
  form.whose.closest("label").hidden = !admin;
  if (!admin) form.whose.value = "mine";
  try {
    if (!(await fillScenarioPicker(form.scenario))) return;
  } catch (err) {
    return setError("hcr-error", err.message);
  }
  if (form.scenario.options[0].value !== "") {
    form.scenario.prepend(new Option("All scenarios", ""));
    form.scenario.value = "";
  }
  await loadHcr();
}

async function loadHcr(page = 1) {
  hcrEditing = null;
  const form = $("hcr-filter");
  const scenario = form.scenario.value;
  const all = form.whose.value === "all";
  $("hcr-new").hidden = all;
  $("hcr-pager").hidden = true;
  $("hcr-list").replaceChildren(el("p", "Loading…", "muted"));
  $("hcr-total").textContent = "";
  setError("hcr-error", "");
  const configurations = [];
  if (all) {
    const params = new URLSearchParams({ page: String(page), size: String(HCR_PAGE_SIZE) });
    if (scenario) params.set("scenario_name", scenario);
    const res = await call("GET", `/admin/hcr-configurations?${params}`);
    if (res.status === 401) return sessionEnded();
    if (!res.ok) {
      $("hcr-list").replaceChildren();
      return setError("hcr-error", await errorText(res));
    }
    const result = await res.json();
    hcrPage = result.page;
    const pages = Math.max(1, Math.ceil(result.total / result.size));
    $("hcr-page").textContent = `Page ${result.page.toLocaleString()} of ${pages.toLocaleString()}`;
    $("hcr-prev").disabled = result.page <= 1;
    $("hcr-next").disabled = result.page >= pages;
    $("hcr-pager").hidden = pages <= 1;
    hcrShown = { configurations: result.items, all, total: result.total };
    return renderHcrList();
  } else {
    const names = scenario ? [scenario] : scenarioNames;
    const answers = await Promise.all(names.map((name) => call("GET", hcrUrl(name))));
    if (answers.some((res) => res.status === 401)) return sessionEnded();
    const failed = [];
    for (const [i, res] of answers.entries()) {
      if (res.ok) configurations.push(...(await res.json()).configurations);
      else failed.push(`${names[i]}: ${await errorText(res)}`);
    }
    if (failed.length) setError("hcr-error", `Not read: ${failed.join("; ")}`);
  }
  hcrShown = { configurations, all, total: configurations.length };
  renderHcrList();
}

function renderHcrList() {
  const { configurations, all, total } = hcrShown;
  const list = $("hcr-list");
  list.replaceChildren();
  $("hcr-total").textContent = `(${total.toLocaleString()})`;
  if (hcrEditing === "new") list.append(hcrEditor(null));
  if (configurations.length === 0 && hcrEditing !== "new") {
    list.append(
      el(
        "p",
        all
          ? "No user has saved a configuration here."
          : "You have no configurations here yet: choose a scenario and press New configuration.",
        "muted",
      ),
    );
  }
  for (const c of configurations) list.append(c.id === hcrEditing ? hcrEditor(c) : hcrBox(c, all));
}

function smallButton(text) {
  const button = el("button", text, "secondary small-button");
  button.type = "button";
  return button;
}

function hcrBox(c, all) {
  const box = el("div", undefined, "manage-box hcr-box");
  box.append(el("h4", c.name));
  box.append(
    facts([
      ["Owner", all ? c.owner_username || c.owner_id : null],
      ["Scenario", c.scenario_name],
      ["Rules", c.rules.length],
      ["Saved", when(c.created_at)],
      ["Changed", when(c.updated_at)],
    ]),
  );
  if (all && !c.catalog_read) {
    box.append(el("p", "The scenario's catalog could not be read: names and eligibility are unknown.", "muted small"));
  }
  if (c.rules.length > 0) {
    box.append(
      table(
        ["Entry", "Name", "Biomass limit (t)", "Biomass base (t)", "F max", "Start year", "Can carry a rule"],
        c.rules.map((r) => [
          entryLabel(r.species_code, r.life_stage),
          r.species_name || "—",
          fmt(tonnes(r.biomass_limit_kg), 3),
          fmt(tonnes(r.biomass_base_kg), 3),
          fmt(r.f_max, 6),
          r.start_year ?? "from the start",
          r.eligible ? "yes" : "no: saving it again is refused",
        ]),
      ),
    );
  }
  if (all) return box;
  const actions = el("div", undefined, "actions");
  const edit = smallButton("Edit");
  edit.addEventListener("click", () => {
    hcrEditing = c.id;
    renderHcrList();
  });
  const remove = smallButton("Delete");
  remove.addEventListener("click", () => {
    if (!window.confirm(`Delete the configuration "${c.name}" of ${c.scenario_name}?`)) return;
    busy(remove, async () => {
      const res = await call("DELETE", `${hcrUrl(c.scenario_name)}/${c.id}`);
      if (res.status === 401) return sessionEnded();
      if (!res.ok && res.status !== 404) return setError("hcr-error", await errorText(res));
      await loadHcr();
    });
  });
  actions.append(edit, remove);
  box.append(actions);
  return box;
}

async function hcrCatalog(scenario) {
  if (!hcrCatalogs.has(scenario)) {
    const res = await call("GET", `/scenarios/${encodeURIComponent(scenario)}/catalog`);
    if (res.status === 401) {
      sessionEnded();
      return null;
    }
    if (!res.ok) throw new Error(await errorText(res));
    hcrCatalogs.set(scenario, await res.json());
  }
  return hcrCatalogs.get(scenario);
}

// The editor of one configuration (c), or of a new one for the chosen scenario
// (c null). Only one is open at a time; Save sends the whole set.
function hcrEditor(c) {
  const scenario = c ? c.scenario_name : $("hcr-filter").scenario.value;
  const form = el("form", undefined, "manage-box hcr-box");
  form.noValidate = true;
  form.append(el("h4", c ? `Edit "${c.name}" (${scenario})` : `New configuration for ${scenario}`));

  const nameLabel = el("label", "Name");
  const name = el("input");
  name.name = "name";
  name.maxLength = 100;
  name.value = c ? c.name : "";
  nameLabel.append(name);
  form.append(nameLabel);

  const tbody = el("tbody");
  const head = el("tr");
  for (const h of ["Entry", "Name", "Biomass limit (t)", "Biomass base (t)", "F max", "Start year", ""]) {
    head.append(el("th", h));
  }
  const thead = el("thead");
  thead.append(head);
  const t = el("table", undefined, "hcr");
  t.append(thead, tbody);
  const wrap = el("div", undefined, "table-wrap");
  wrap.append(t);
  form.append(wrap);

  const picker = el("select");
  picker.setAttribute("aria-label", "Entry to add");
  const add = smallButton("Add a rule");
  const pickRow = el("div", undefined, "actions");
  pickRow.append(picker, add);
  form.append(pickRow);

  const inEditor = () => new Set([...tbody.rows].map((tr) => entryKey(tr.dataset.code, tr.dataset.stage)));
  let entries = [];
  const fillPicker = () => {
    const taken = inEditor();
    const free = entries.filter((e) => e.hcr_eligible && !taken.has(entryKey(e.species_code, e.life_stage)));
    picker.replaceChildren(
      ...free.map((e) => new Option(`${e.name || e.species_code} (${entryLabel(e.species_code, e.life_stage)})`, entryKey(e.species_code, e.life_stage))),
    );
    picker.disabled = add.disabled = free.length === 0;
    if (free.length === 0) picker.append(new Option(entries.length ? "Every eligible entry has a rule" : "Loading…", ""));
  };

  const addRow = (r) => {
    const tr = el("tr");
    tr.dataset.code = r.species_code;
    tr.dataset.stage = r.life_stage;
    const input = (field, attrs, value) => {
      const i = numberInput(field, attrs);
      if (value !== null && value !== undefined) i.value = String(value);
      return i;
    };
    const limit = input("limit", {}, r.biomass_limit_kg != null ? tonnes(r.biomass_limit_kg) : null);
    const base = input("base", {}, r.biomass_base_kg != null ? tonnes(r.biomass_base_kg) : null);
    const fmax = input("f_max", { max: "100" }, r.f_max);
    const year = input("start_year", { min: "1", max: "9999" }, r.start_year);
    year.step = "1";
    year.placeholder = "from the start";
    year.classList.add("year");
    const label = entryLabel(r.species_code, r.life_stage);
    for (const [i, what] of [[limit, "biomass limit"], [base, "biomass base"], [fmax, "F max"], [year, "start year"]]) {
      i.setAttribute("aria-label", `${label} ${what}`);
    }
    const remove = smallButton("Remove");
    remove.addEventListener("click", () => {
      tr.remove();
      fillPicker();
    });
    const cells = [el("td", label), el("td", r.species_name || "—")];
    for (const node of [limit, base, fmax, year, remove]) {
      const td = el("td");
      td.append(node);
      cells.push(td);
    }
    tr.append(...cells);
    tbody.append(tr);
  };
  for (const r of c ? c.rules : []) addRow(r);

  add.addEventListener("click", () => {
    const entry = entries.find((e) => entryKey(e.species_code, e.life_stage) === picker.value);
    if (!entry) return;
    addRow({ species_code: entry.species_code, life_stage: entry.life_stage, species_name: entry.name });
    fillPicker();
  });

  const problems = el("ul", undefined, "list error");
  problems.id = "hcr-edit-problems";
  problems.hidden = true;
  const error = el("p", undefined, "error");
  error.id = "hcr-edit-error";
  error.hidden = true;
  const actions = el("div", undefined, "actions");
  const save = el("button", c ? "Save" : "Save new configuration");
  save.type = "submit";
  const cancel = smallButton("Cancel");
  cancel.addEventListener("click", () => {
    hcrEditing = null;
    renderHcrList();
  });
  actions.append(save, cancel);
  form.append(error, problems, actions);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    busy(save, async () => {
      setError("hcr-edit-error", "");
      problems.hidden = true;
      if (!name.value.trim()) return setError("hcr-edit-error", "Give the configuration a name.");
      const rules = [];
      for (const tr of tbody.rows) {
        const value = (field) => tr.querySelector(`input[name=${field}]`).value.trim();
        const { rule, error: refused } = ruleFromInputs(tr.dataset.code, tr.dataset.stage, value);
        if (refused) return setError("hcr-edit-error", refused);
        rules.push(rule);
      }
      const body = { name: name.value.trim(), rules };
      const res = c
        ? await call("PUT", `${hcrUrl(scenario)}/${c.id}`, body)
        : await call("POST", hcrUrl(scenario), body);
      if (res.status === 401) return sessionEnded();
      if (!res.ok) return showRefusal(res, "hcr-edit-error", "hcr-edit-problems", "The API refused these rules:");
      await loadHcr();
    });
  });

  fillPicker();
  hcrCatalog(scenario)
    .then((catalog) => {
      if (!catalog) return;
      entries = catalog.species;
      fillPicker();
    })
    .catch((err) => setError("hcr-edit-error", `The catalog could not be read, so no rule can be added: ${err.message}`));
  setTimeout(() => name.focus());
  return form;
}

$("hcr-filter").addEventListener("change", () => loadHcr());
$("hcr-prev").addEventListener("click", () => loadHcr(hcrPage - 1));
$("hcr-next").addEventListener("click", () => loadHcr(hcrPage + 1));

$("hcr-new").addEventListener("click", () => {
  setError("hcr-error", "");
  if (!$("hcr-filter").scenario.value) return setError("hcr-error", "Choose a scenario first: a configuration belongs to one.");
  hcrEditing = "new";
  renderHcrList();
});

// --- start -------------------------------------------------------------------

(async function start() {
  try {
    const res = await call("GET", "/auth/me");
    if (res.ok) return signedIn(await res.json());
    signedOut(res.status === 401 ? "" : await errorText(res));
  } catch {
    signedOut("The API cannot be reached.");
  }
})();
