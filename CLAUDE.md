# SURIMI model GUI

Web application for the SURIMI project: users set up fisheries and ecosystem
experiments (Ecopath with Ecosim, market, fisheries authority and stock
assessment models), run them on the SURIMI controller on the EDITO datalab, and
view the outputs on dashboards. Three case studies: `aegean_sea`, `anchovy_bay`,
`northwestern_med`.

## Layout

Monorepo, see [ADR 0001](docs/decisions/0001-monorepo-layout-and-tooling.md).
Phases 1 to 7 of the [plan](docs/plans/2026-11-03-monorepo-and-backend.md)
are built on branch `develop` (not merged into `main`); 9 remains, then 10. Check
[docs/features/README.md](docs/features/README.md) before assuming a path
exists.

| Path                                                                                | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/backend/`                                                                     | FastAPI API, Python 3.13, uv package `surimi-backend`; CLI `surimi-backend` with `serve`, `migrate`, `create-admin`, `version`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `apps/backend/src/surimi_backend/auth/`, `users/`, `audit/`, `integrations/oidc.py` | Sign-in (password, OIDC), sessions, CSRF, role sync; users and the admin API (delete anonymises, ADR 0013); audit log; the OIDC client                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `apps/backend/src/surimi_backend/integrations/controller/`                          | `ControllerClient` protocol, `GrpcControllerClient`, `FakeControllerClient` (`CONTROLLER_MODE`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `apps/backend/src/surimi_backend/console/`                                          | Backend console: static sign-in and home page at `/api/v1/console/` (`CONSOLE_ENABLED`), with species browse and (admins) species CSV import and export, user management (create, edit, reset password, deactivate, delete), a New experiment form and a Harvest control rules tab (own configurations; admins also read everyone's). Calls only the public API, not the phase 10 frontend                                                                                                                                                                                                                                                                    |
| `apps/backend/src/surimi_backend/core/`                                             | Settings (`config.py`), database engine, errors, logging                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `apps/backend/src/surimi_backend/catalog/`                                          | Species (`species` table, FAO ASFIS, `seed-species`, admin CSV import and export) and the per-scenario catalog (`catalog_*` tables: functional groups with their member species, HCR eligibility; shipped CSVs in `catalog/data/catalog/` loaded by `seed-catalog`, admin CSV import per scenario; ADR 0029, 0030)                                                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/backend/src/surimi_backend/hcr/`, `experiments/`                              | Harvest control rule configurations (several named per user and scenario, rules in `jsonb`, biomass in kg, no defaults, admins read only, ADR 0024, 0025, 0031); experiments, the admission queue, events                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `apps/backend/src/surimi_backend/scheduler/`                                        | The worker: poller, dispatcher, leader lock (`surimi-backend worker`, ADR 0019)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `apps/backend/src/surimi_backend/observability/`                                    | Prometheus metrics (`/metrics`, worker port 9102), OpenTelemetry traces (only with `OTEL_EXPORTER_OTLP_ENDPOINT`), admin activity statistics, retention purge (ADR 0010, 0013); the audit log list is in `audit/`                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/backend/src/surimi_backend/outputs/`, `notifications/`                        | Outputs read in place through a chunk index (S3 or local, ADR 0009, 0020), presigned links; events polled at `/api/v1/events?after=` (ADR 0021, no SSE)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `apps/backend/src/surimi_backend/migrations/`                                       | Alembic migrations, run by `surimi-backend migrate`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `packages/proto/`                                                                   | uv package `surimi-protocol`: Python controller stubs, generated by `generate.py` from the pinned `buf.build/surimi/surimi-protocol` commit. Do not edit `src/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `apps/frontend/`                                                                    | React 19 + Vite + TypeScript + Mantine app, npm workspace `@surimi/frontend`. No feature work until phase 10                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `apps/frontend/src/gen/`                                                            | TypeScript stubs from `apps/frontend/proto/surimi.binpb` (`npm run proto:gen`). Do not edit. Removed in phase 10                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `apps/frontend/src/lib/services/controller.ts`                                      | gRPC-Web client for the controller, unreachable since its proxy was removed (2026-11-17); the frontend is built with `MOCK=true` (`controllerMock.ts`) until phase 10                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `deployments/compose.yml`, `deployments/compose.local.yml`                          | Run one or the other: `compose.yml` runs images (`BACKEND_IMAGE`:`BACKEND_TAG` = `ghcr.io/surimi-project/surimi-modelgui-backend-api:develop`, `WEB_IMAGE`:`WEB_TAG` = `ghcr.io/surimi-project/surimi-modelgui-web:develop`; the develop server; not pushed), `compose.local.yml` builds them from source (`:local`, local work). Identical otherwise; CI checks it (ADR 0026). Project `surimi-modelgui`: `web`, `postgres`, `db-bootstrap`, `migrate` (also `seed-species`, `seed-catalog`), `api`, `worker`, `keycloak` (profile) and `prometheus`, `grafana`, `jaeger` (profile `observability`, config in `deployments/mounts/observability/`) |
| `deployments/mounts/`                                                               | What compose mounts into containers: configuration per service (`postgres/`, `keycloak/`, `observability/`), synced by the develop deploy, and `experiments/` (the outputs folder, data, git-ignored, never synced)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `deployments/mounts/keycloak/surimi-realm.json`                                     | Local Keycloak realm `surimi`: client `surimi-modelgui`, groups, test users alice (admin), bob (member), carol (no access)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `deployments/mounts/postgres/bootstrap.sql`                                         | Creates `surimi_modelgui_db` and its application user                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `deployments/nginx/`                                                                | nginx: SPA, `/api/v1/` to the API, `410` on the old `/api/controller/` path; copied into the web image, not mounted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `deployments/.env.example`, `apps/frontend/.env.example`                            | Compose settings; Vite settings for `npm run dev`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `pyproject.toml`, `uv.lock`                                                         | uv workspace root, Ruff config                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `package.json`, `package-lock.json`                                                 | npm workspace root; scripts delegate to the apps                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `resources/bruno/surimi-modelgui/`                                                  | Bruno: `controller/` (native gRPC, `{{urlController}}`), `api/` (backend; run `api/auth/post token` first)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `.github/workflows/ci.yml`, `.github/scripts/`                                      | Frontend build, lint (report only), image; backend lint, mypy, tests, image; stub drift check; compose files in step; `deploy-develop` on the self-hosted runner (`deploy.sh`, docs/features/develop-deployment)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `docs/`                                                                             | Documentation, described below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `output_folder/`                                                                    | Local copies of experiment outputs, 1.7 GB, git-ignored (mount it with `OUTPUTS_LOCAL_DIR=../output_folder/experiments`; the default is `deployments/mounts/experiments`)                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

Backend checks (the `/backend` quality gate, also run by CI): `uv sync --all-packages`,
then in `apps/backend` `uv run ruff check . && uv run ruff format --check . && uv run mypy && uv run pytest -q`.
Ruff rules are in the root `pyproject.toml`, mypy strict in `apps/backend/pyproject.toml`.

## Documentation — where each thing is recorded

| File                                | Holds                                                                                                                                                                                                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/ARCHITECTURE.md`              | Containers, protocols, data model, main flows, as Mermaid diagrams. Today's and the target architecture                                                                                                               |
| `docs/plans/`                       | Dated plans: phases, order of work, the decisions they rely on                                                                                                                                                        |
| `docs/decisions/NNNN-*.md`          | One architecture decision each (ADR): context, decision, why, alternatives, consequences                                                                                                                              |
| `docs/features/<name>/README.md`    | Design of one feature. Opens with a **Decisions** table (decision, why, ADR or "this file"), then use cases, behaviour, API, open questions                                                                           |
| `docs/features/<name>/CHANGELOG.md` | Every change made for that feature, newest first                                                                                                                                                                      |
| `docs/features/README.md`           | Index of features with their status                                                                                                                                                                                   |
| `docs/database/`                    | Database `surimi_modelgui_db`: `schema.dbml` (full schema), `indexes.sql` (exact indexes), README with the query behind every index. The database and user are created by `deployments/mounts/postgres/bootstrap.sql` |
| `docs/ISSUES.md`                    | Defects and open questions that are still open. Nothing else                                                                                                                                                          |
| `docs/CHANGELOG.md`                 | Notable user-visible changes and deploy steps, newest first                                                                                                                                                           |
| `docs/DIAGRAMS.md`                  | Which Mermaid diagram to use for what, with templates                                                                                                                                                                 |

## Skills

| Skill               | Use it to                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `/feature <name>`   | Start or continue a feature: read its docs, write the design (with use-case and sequence diagrams) before the code, log each step       |
| `/plan <topic>`     | Write a dated plan in `docs/plans/` with phases, decisions and risks                                                                    |
| `/decision <title>` | Record an architecture decision as an ADR in `docs/decisions/`                                                                          |
| `/issue`            | Add, rewrite or close items in `docs/ISSUES.md`                                                                                         |
| `/record`           | Close out any change: changelogs, issues, ADR status, every stale mention, Bruno                                                        |
| `/bruno`            | Keep the Bruno collection in step with the controller and backend APIs                                                                  |
| `/backend`          | Conventions for backend Python code and the quality gate (Ruff, format, mypy strict, pytest) that must pass before backend work is done |
| `/surimi-services`  | Check how the controller and model services behave in their source on GitHub (`SURIMI-Project` org) before relying on it                |

## Scope: infrastructure and backend first, frontend last

Phases 1 to 9 build infrastructure and backend only. Do not build frontend
functionality for the new features (auth, experiments, queue, notifications,
outputs, admin); the backend delivers its REST API, OpenAPI document and Bruno
requests. Structural work that keeps the existing app building (like the
phase 1 move) is fine. Feature docs list what the frontend will need under
"Frontend (phase 10)". **Phase 10, the frontend refactor, is the last phase:
before starting it, ask the user whether they want it done** (user,
2026-11-03).

**User-authorized exception, 2026-11-05:** T05 removes browser gRPC and centralizes fixed frontend fixtures before later backend phases. The user additionally approved the Axios/Zod request, REST services and TanStack server-state foundation in T06 on 2026-11-05 (ADR 0017). The user subsequently authorized local login and Docker/Vite verification; local login, guards, session restoration and sign-out are implemented. The user then authorized and verified SSO, required password completion and real scenario availability on 2026-11-05. Contract-driven inputs and real experiment/output integration remain future work. Local ignored callback settings and runtime Keycloak registration may be configured for testing; tracked backend/deployment files remain untouched. Do not change backend, protocol, CI or deployment files for frontend tasks. See `docs/implementation-plan/`.

## Before changing anything

1. If the task touches a feature, read `docs/features/<name>/README.md` and its
   `CHANGELOG.md` first.
2. Check `docs/ISSUES.md` for an open item on the same code.
3. If the task depends on how the controller or a model service behaves, check
   `docs/ARCHITECTURE.md` § "Controller behaviour" and then the service's
   source on GitHub with `/surimi-services`. Never assume controller behaviour.
4. Check `docs/decisions/` before choosing a library, protocol or pattern. Do
   not go against an accepted ADR silently: propose a new ADR that supersedes it.
5. For a new feature, use `/feature`. The design is written before the code.

## Before saying the work is done

Do this without being asked. `/record` runs the same steps.

1. Dated entry in the feature `CHANGELOG.md`: what changed, which files, what
   was verified and what was not.
2. Entry in `docs/CHANGELOG.md` when the change is user-visible or needs a
   deploy step.
3. `docs/ISSUES.md`: remove what is fixed, add what was found.
4. `docs/ARCHITECTURE.md` when a container, protocol, table or flow changed;
   `docs/database/schema.dbml` when a table, column, index or enum changed.
5. API changes update the Bruno collection (`/bruno`) and, for the backend, the
   OpenAPI examples. Config changes update `deployments/.env.example` (and
   `apps/frontend/.env.example` for Vite settings).
6. Search `docs/`, `README.md` and app READMEs for every changed name, path, env
   var or endpoint and fix each stale mention.
7. Report which doc files were touched.

## Explaining decisions

The user wants the reason for every technical choice. When you pick a library,
protocol, pattern or structure, say why, and name the alternative you rejected
and why. Record lasting choices as an ADR.

## Writing rules for the docs

- Absolute dates (`2026-11-03`), never "today" or "last week".
- Say how each statement is known: **Verified** (ran it), **Read from source**
  (read code, proto or config, not run), **Open question** (needs an answer),
  **Proposed** (a design not yet confirmed by the user).
- A fact confirmed by the user or a partner team (for example the controller team for the
  controller) is recorded as confirmed and the matching open question is deleted
  everywhere it appears.
- Diagrams are Mermaid, in the Markdown file, following `docs/DIAGRAMS.md`.

## Facts that are easy to get wrong

- The controller (`surimi.v1.ControllerService`) has no users, no auth and no
  cancel RPC; `RemoveExperiment` is the only way to stop an experiment. The
  client chooses the `experiment_id`.
- `SimulationStatus.status` is a free string, not an enum. The controller sets
  exactly `Initialising`, `Initialised`, `Running`, `Finished`, `Error`,
  `Canceled` (American spelling). A failed initialisation stays `Initialising`.
- `RemoveExperiment` cancels only `Running` simulations and returns success even
  when it cancelled nothing.
- One Ecopath pod per simulation; 10 pods on `project-surimi`. An MSE experiment
  has `NR_OF_MSE_RUNS` simulations (5 there), a non-MSE one has 1.
  "No available pods" is not returned by `SubmitExperiment`; it happens in the
  background before the simulation is created, so the controller then reports
  **nothing** for that experiment (not `Initialising`). `Error` simulations
  keep their pods until the controller restarts.
- The controller keeps all experiments in memory: a restart forgets them.
- `apps/frontend/proto/surimi.binpb` was pulled by reflection from the `user-<controller-team>` controller
  and lacks `GetSimulationStatuses`. The source of truth is
  `buf.build/surimi/surimi-protocol`.
- The `project-surimi` controller has server reflection turned off, so
  `npm run proto:pull` only works against `user-<controller-team>`.
- The docs name no persons and no personal e-mail addresses (user,
  2026-11-16): partners appear as their team (controller team, Ecopath team,
  MICE team, the project). Personal EDITO namespaces appear as
  `user-<developer>` (and bucket `oidc-<developer>`), the developer's own, and
  `user-<controller-team>`; their real names are only in the Bruno
  environments, `apps/frontend/package.json` (`proto:pull`) and the git-ignored
  `deployments/.env`.
- Roles are `admin` and `member` (the original request said SimpleUser). SSO
  users' roles come from a configurable claim and are recomputed at every
  sign-in; do not let the admin UI edit them.
- SSO is generic OIDC; Keycloak is only the first provider. No
  Keycloak-specific libraries.
- SSO and local users are separate accounts, never linked by e-mail
  ([ADR 0016](docs/decisions/0016-separate-sso-and-local-accounts.md)). An SSO
  user is found by `identities (provider, subject)`; `users.id` is the
  identifier. E-mail is unique across all users; a first SSO sign-in with a
  missing, unverified or taken e-mail is refused. An SSO user's e-mail and
  names follow the provider at every sign-in.
- No job queue library: the worker (`surimi-backend worker`) is a row-driven
  loop, one leader by PostgreSQL advisory lock
  ([ADR 0019](docs/decisions/0019-worker-row-driven-with-advisory-lock.md)).
  The experiment admission queue is the `queued` state in `experiments`
  ([ADR 0015](docs/decisions/0015-experiment-admission-queue.md)); capacity
  is counted in Ecopath pods from the controller's own list.
- HCR biomass is kg in the database, the API (`biomass_limit_kg`,
  `biomass_base_kg`), each experiment's stored request and the controller
  request; nothing converts it on the way. Tonnes appear only in the UI (the
  backend console today, phase 10 later)
  ([ADR 0022](docs/decisions/0022-hcr-biomass-in-kg-tonnes-only-in-the-ui.md)).
- A functional group is a contract entry: in `aegean_sea` the contract,
  `GetInitialHCRData` and rules use the group code (`DF2`) as
  `species_code`; its member species are only in our catalog. Responses mark
  it `kind = functional_group`. `northwestern_med` and `anchovy_bay` have no
  groups ([ADR 0029](docs/decisions/0029-functional-groups-are-contract-entries-with-member-species.md)).
- HCRs are only each user's own, per scenario: no scenario defaults, no admin
  route that writes them, no `seed-hcr`; the reference values are the
  controller's default rules (`GetInitialHCRData`)
  ([ADR 0024](docs/decisions/0024-harvest-control-rules-only-per-user-no-defaults.md),
  [0027](docs/decisions/0027-hcr-initial-data-and-defaults-from-the-controller.md)).
  Admins only read everyone's, `GET /api/v1/admin/hcr-configurations`
  ([ADR 0031](docs/decisions/0031-admins-read-every-users-hcr-configurations.md)).
- The database is `surimi_modelgui_db`. One application user, `surimi_modelgui`,
  runs the migrations and the app; the instance admin is used only by the
  bootstrap job. No PostgreSQL extensions.

## Line endings

Every text file is LF, never CRLF (user, 2026-11-03). `.gitattributes`
(`* text=auto eol=lf`) makes Git store and check out LF on every OS;
`.editorconfig` and `.vscode/settings.json` make editors write LF. When a
script writes files on Windows, write bytes, or pass `newline="\n"` to
`open()` and `Path.write_text()`: without it Python turns every `\n` into
`\r\n` there. Check with a byte-level scan, not `grep $'\r'`, which can reach
grep as an empty pattern and silently match everything.

## Git

Commit only when asked. Branch from `main` for feature work.
