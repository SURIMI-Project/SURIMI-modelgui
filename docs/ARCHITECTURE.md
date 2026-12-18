# Architecture

Current frontend cleanup: 2026-11-05. The frontend uses real local authentication and fixed fixtures for
report data. Authentication and scenario availability use REST; real experiment/output integration remains next. Part 2 describes the wider
backend target. Diagram conventions: [DIAGRAMS.md](DIAGRAMS.md).

## Part 1 — Current source

```mermaid
flowchart LR
    user(("User"))
    subgraph web [This repo, branch develop]
        nginx["nginx: SPA; /api/v1/ to the API"]
        api["backend API and worker"]
        db[("PostgreSQL")]
    end
    subgraph edito [EDITO datalab, owned by the controller team]
        ctrl["SURIMI controller: surimi.v1.ControllerService"]
        models["Ecopath, market, fisheries authority, stock assessment, output creator"]
        s3[("S3 bucket project-surimi")]
    end
    user -->|HTTPS| nginx
    nginx -->|"REST/JSON"| api
    api --> db
    api -->|"gRPC over HTTP/2, TLS"| ctrl
    ctrl -->|gRPC| models
    models -->|"writes .nc and .bin"| s3
    style edito stroke-dasharray: 5 5
```

The browser no longer reaches the controller: the gRPC-Web proxy (Envoy) and
nginx's `/api/controller/` route were removed on 2026-11-17 (user), and nginx
answers that path with `410`. Only the backend calls the controller. The
current frontend still has its gRPC-Web client, so it is built with
`MOCK=true` (the compose and image default) and shows canned scenarios, run
statuses and mock output dashboards
(`apps/frontend/src/features/ScenarioOutputs/MockData/`) until phase 10 moves
it onto the backend API. **Verified** 2026-11-17 in compose: `POST
/api/controller/...` → 410, `/api/v1/` → the API.

On branch `develop` (not merged into `main`), the first part of
Part 2 runs beside this in compose: `api` (FastAPI), `worker`, `postgres`,
the `db-bootstrap` and `migrate` jobs, and `keycloak` (profile `keycloak`)
for SSO. The API serves sign-in (password and OIDC), sessions, user
administration, the scenario catalogue, harvest control rules, experiments
and their queue, outputs (charts, maps, downloads, presigned links), the
initial HCR data of a scenario (the default rule, from
the controller, with a snapshot of each distinct answer; 2026-11-23), and
experiment events to poll; the worker polls the controller, dispatches the
queue and waits for and indexes results (phases 4 to 6, 2026-11-06, polling
and `copying_results` 2026-11-12, **Verified** against `user-<developer>` and its bucket);
nginx routes `/api/v1/` to the API. The frontend does not call it yet (phase 10). **Verified** on the compose
stack, 2026-11-03. The API also serves a static page at `/api/v1/console/`
with sign-in and a home screen. The page calls only the public API
([backend-console](features/backend-console/README.md)). **Verified** in
headless Chrome on the compose stack, 2026-11-06.

### Controller API

`surimi.v1.ControllerService` at `buf.build/surimi/surimi-protocol`, all RPCs
unary. **Read from source**, exported 2026-11-03.

| RPC | Request | Response | Used by the frontend today |
| --- | --- | --- | --- |
| `SubmitExperiment` | `scenario_name`, `experiment_id`, `end_date_time`, `is_mse_run`, `regulations_definitions_summary`, `climate_scenario` | `experiment_id` | No |
| `RemoveExperiment` | `experiment_id` | `experiment_id` | No |
| `GetSimulationStatuses` | `experiment_ids[]` | `simulation_statuses[]` | No |
| `GetAllSimulationStatuses` | — | `simulation_statuses[]` | No |
| `GetSimulationContract` | `scenario_name` | `simulation` (geography, standards, items) | No |
| `GetProtocolVersion` | — | version | No |
| `GetScenarioNames` | — | `scenario_names[]` | No |

`SimulationStatus` carries `simulation_id`, `experiment_id`, `scenario_name`,
`start_date_time`, `end_date_time`, `status` (free string), `simulation_started`,
`simulation_duration`, `simulation_current`, `ecology_host`, `order`. One
experiment has one or more simulations.

What the controller does **not** offer, and the backend therefore has to:
users and ownership, authentication, a cancel RPC (only `RemoveExperiment`),
push or streaming of status changes, and an RPC that returns outputs. Outputs
are files in the bucket at `experiments/<experiment_id>/<experiment_id>.nc` and
`.bin` (layout read from the local copy in `output_folder/`; bucket path is an
open question in [ISSUES.md](ISSUES.md)).


### Controller behaviour

What the controller does, from its code and from the controller team. Code facts are **Read
from source**, `SURIMI-controller` commit `a8a7f3a` (2026-10-22); answers are
**Confirmed by the controller team, 2026-11-03**. Re-check with `/surimi-services` when the
controller changes.

| Topic | Behaviour | Evidence |
| --- | --- | --- |
| Status values | Exactly `Initialising`, `Initialised`, `Running`, `Finished`, `Error`, `Canceled` (American spelling) | Code, `SimulationManager.cs` |
| Simulations per experiment | MSE run (`is_mse_run = true`): `NR_OF_MSE_RUNS` simulations, 5 on `project-surimi`. Otherwise 1 | Code, `ExperimentManager.SubmitExperiment`; the controller team |
| Parallel simulations | All simulations of an experiment initialise in parallel, alongside the experiment services (CMSY, output creator, value chain). None runs until **all** of that is done; then all run in parallel (`Task.WhenAll`). A simulation can therefore wait in `Initialised` for the others | Read from source, SURIMI-controller `117e604`, `ExperimentManager.RunExperimentAsync` |
| Ecopath pods | One pod per simulation, `ECOPATH_NR_OF_PODS` in total, 10 on `project-surimi`. So at most 2 MSE experiments, or 10 non-MSE, or a mix (for example 1 MSE + 5 non-MSE) | Code, `SimulationDispatcher.cs`; the controller team |
| Submit | `SubmitExperiment` registers the experiment and returns at once; initialisation and the run happen in a background task | Code, `ExperimentManager.SubmitExperiment` |
| No pod free | `SimulationDispatcher.DispatchAsync` throws `Exception("No available pods")` from `EcopathServiceClient.AddInitialise`, which `InitSimulationAsync` calls **before** it registers the simulation. `SubmitExperiment` has already returned OK; the error is only logged ("Exception in Init simulation"), and the simulation is **never created**: `GetSimulationStatuses` returns nothing for the experiment, while the experiment id stays known (a second submit with it fails, `RemoveExperiment` finds it and stops nothing). In an MSE run, simulations that got a pod stay `Initialising` and keep it | Read from source 2026-11-06 (`a8a7f3a`); **Verified** 2026-11-06 on `user-<developer>`: experiment `6e996aab…` submitted OK, log "No available pods", `GetSimulationStatuses` empty. The controller team says "you get an exception", which is true in the controller log, not for the caller |
| Failed initialisation | `InitSimulationAsync` has no error handling: the status stays `Initialising`, never `Error` | Code |
| Cancel | `RemoveExperiment` = cancel the experiment: it cancels each simulation, which ends as `Canceled`. Only `Running` simulations can be cancelled; for any other state the error is logged and swallowed, and the RPC still returns success | Code, `ExperimentManager.CancelExperimentAsync`, `SimulationManager.CancelSimulationAsync`; the controller team |
| Pod release | A pod is released on finalise (`Finished`) and on cancel (`Canceled`), not on `Error` | Code, `EcopathServiceClient.cs` |
| Queue | None. The controller team: "A queue might be a good idea" | Controller team |
| State | Experiments and simulations live in in-memory dictionaries; a controller restart forgets all of them | Code, `ExperimentManager._experiments`, `SimulationManager._simulations` |
| Protocol version | `GetProtocolVersion` returns the first 12 characters of the Buf registry commit the controller was built with (`b10b05a0ca7f` on `user-<developer>`, 2026-11-03), so it can be compared with the backend's pin | Verified |
| Partial results per simulation | Asked 2026-11-03, not answered yet | Open question |
| Scenario contract | One YAML per scenario in `Includes/<scenario>/`, synced nightly from `Official-EwE/SURIMI-data_preprocessing`. Entries are `species_code` + optional `life_stage` only: no names, no list of entries that take an HCR. In `aegean_sea` (`project-surimi`, **Verified** 2026-11-27) the entries are 7 MICE functional group codes (`CCR1` … `PF2`, standard "SURIMI aegean species code"); their names and species come from a partner list, the eligible entries from the fisheries authority CSVs or by hand, see [scenario catalog](features/scenario-catalog/README.md) and [ADR 0029](decisions/0029-functional-groups-are-contract-entries-with-member-species.md) | Read from source, `.github/workflows/sync-surimi-contracts.yml`; contracts Verified 2026-11-05 on `user-<developer>` |
| Climate scenarios | Allowed codes are the contract's `items.climate_scenarios`: `RCP_2.6`, `RCP_4.5`, `RCP_8.5` for `anchovy_bay` and `northwestern_med`, none for `aegean_sea` | Verified 2026-11-05 |
| Initial HCR data | `GetInitialHCRData(scenario_name)` returns, per `species_code` + `life_stage` (+ `length_class`, `age`), the default rule (`default_biomass_limit`, `default_biomass_base`, `default_f_max`); biomass in kg. It replaced `GetInitialBiomasses` and `GetInitialFishingMortalities` (protocol `7d0953e`, 2026-11-23). SURIMI-protocol #121 (`d1a9b18`, 2026-12-18) removed `initial_biomass` and `initial_fishing_mortality` from it; the backend no longer reads or serves them (a controller whose Ecopath predates SURIMI-Ecopath `f804910` still sends them; **Verified** 2026-12-18 on `user-<developer>`). The controller passes it to Ecopath **without reserving a pod** (a scenario name is not a GUID, so `SimulationDispatcher` uses pod 0, busy or not). Ecopath reads `ecopath/<scenario>/<scenario>_initial_hrc_data.csv` from the namespace bucket on every call (the image has no copy: its Dockerfile deletes `Includes/`); since `f804910` it ignores the file's legacy `Biomass` and `Catch` columns; the defaults are EwE's MSE target-F policy (`MSEBLim`, `MSEBBase`, `MSEFmax`). The file is written by an Ecopath spin-up run with `CREATE_HCR_INITIALISE_FILES` set and kept in `SURIMI-Ecopath/Includes/<scenario>/`. `northwestern_med` has one (91 entries, 6 of them HCR-eligible) and, since 2026-11-26, `aegean_sea` (7 entries, one per functional group code, **Verified** 2026-11-27); `anchovy_bay` fails with `INTERNAL`. Members of a functional group share the group's defaults. proto3 leaves a 0 out of the JSON. The sizes look wrong; see [ISSUES.md](ISSUES.md). The backend serves it named and records each distinct answer ([ADR 0027](decisions/0027-hcr-initial-data-and-defaults-from-the-controller.md), [0028](decisions/0028-initial-hcr-data-snapshots-per-experiment.md)) | Read from source, SURIMI-protocol `7d0953e`, SURIMI-controller `782b979` (`ControllerService.GetInitialHCRData`, `SimulationDispatcher.DispatchAsync`), SURIMI-Ecopath `3819d2c` (`InitialStateFileService`, `HcrInitialisationFileService`, `Program.cs`). **Verified** 2026-11-23 on `project-surimi`, through the backend: the values equal the repo file; `anchovy_bay` and `aegean_sea` fail with "MinIO API responded with message=ecopath/<scenario>/<scenario>_initial_hrc_data.csv"; `user-<developer>` answers `UNIMPLEMENTED` |
| Request validation | The protocol declares `buf.validate` rules (HCR `0 < biomass_limit, biomass_base ≤ 3.3e12` kg, `0 < f_max ≤ 100` and, since SURIMI-protocol #121 (2026-12-18), `start_year > 0`; `scenario_name` and `climate_scenario` not empty), but the controller does not enforce them: it registers no validation interceptor and checks only `scenario_name` on `SubmitExperiment`. Only POSEIDON validates the requests it receives, and it is called only for scenarios with `POSEIDON` fleet segments (`northwestern_med`). So the backend's HCR checks are the only ones, and the empty `climate_scenario` of `aegean_sea` is accepted; see [ISSUES.md](ISSUES.md) | Read from source 2026-11-13, SURIMI-protocol `be08fd33`, SURIMI-controller `117e604` (`Program.cs`, `ControllerService`, `PoseidonServiceClient`), SURIMI-POSEIDON `ValidationInterceptor.java`; corrects the earlier "the controller rejects" (SURIMI-protocol `0c4b6c4`) |
| How an HCR becomes a TAC (fisheries authority) | `TargetFishingMortality.start_year` (SURIMI-protocol #121, 2026-12-18), the season a rule applies from, is passed on by the controller unchanged and **not read** by the fisheries authority (**Read from source** 2026-12-18, SURIMI-controller `7b46807`, SURIMI-fisheries-authority `797aaf6`): every rule applies from the start whatever its year. The backend sends it only when the user gave one. Once a year, when the controller asks for the next year's regulations (`GetRegulationsAsync`), the fisheries authority computes each regulated species' TAC (total allowable catch: the most that may be landed that year). In the **first** year the TAC is the species' value in `initial_quota.csv`, not the HCR; from the second year on it comes from EwE's `cMSEQuotaCalculator.UpdateQuotas` (package `Eii.Ecopath.EwECore` 6.7.130 from Official-EwE's GitHub feed, source Official-EwE/Eii.Ecopath `3faddf1`) with `Blim` = `biomass_limit`, `Bbase` = `biomass_base`, `Fopt` = `f_max` and the biomass estimate of the year just ended, where biomass is the sum of Ecopath's grid cells for the species (the whole model area), with a random error (CV 0.2). F = `Fopt × (Bestimate − Blim) / (Bbase − Blim)` held between 0 and `Fopt` (a hockey stick); when `Bbase ≤ Blim` the range becomes 1e-20, so F is `Fopt` above `Blim` and 0 at or below it (all-or-nothing). TAC = F × `Bestimate` × a random factor (CV 0.2). The TAC is then split between fleets by `quotashare.csv`. Monthly landings are gross catch minus live discards. **Read from source**, SURIMI-fisheries-authority `a68715a`, `Services/QuotaCalculationService.cs` (`GetRegulationsAsync`, `UpdateBiomassAsync`, `UpdateCatchDispositionAsync`), 2026-11-16; EwE `cMSEQuotaCalculator.vb` at `3faddf1`, 2026-11-18. Detail in [harvest control rules](features/harvest-control-rules/README.md#how-the-fisheries-authority-uses-the-values) |
| Where the output files are written before S3 (output creator) | During a run the output creator service records every message it receives to `experiments/<id>/<id>.bin`, relative to its working directory `/app` (so `/app/experiments/<id>/` in its container; `ExperimentRecorderManager`, `base_dir="experiments"`). When the last simulation is finalised (`FinaliseExperiment`) it starts a subprocess (`netcdf_worker_main.py`) that reads the `.bin`, writes `/app/experiments/<id>/<id>.nc`, then uploads every file of that folder to `s3://$AWS_BUCKET_NAME/output_creator/experiments/<id>/` (`S3_Storage.UploadFilesToS3`), the `.bin` too. The local copies are **not deleted** after the upload; a cancel deletes the partial `.bin`. No volume is declared in its Dockerfile, so the folder lives in the container's own filesystem unless the EDITO chart mounts one (not in the SURIMI-Project repos). **Read from source**, SURIMI-output-creator `da3ec9d` (2026-09-29), 2026-11-16 |

What this means for the backend: the queue counts **pods**, not experiments
([ADR 0015](decisions/0015-experiment-admission-queue.md)); capacity problems
show up as runs stuck in `Initialising`, not as RPC errors; cancel must check
the result in the next poll; a run the controller no longer reports must be
marked lost
([scheduler](features/simulation-status-scheduler/README.md)).

---

## Part 2 — Target

### Context

```mermaid
flowchart LR
    user(("Member"))
    admin(("Admin"))
    sys["SURIMI model GUI: frontend, backend, worker, database"]
    subgraph ext [External systems]
        direction TB
        ctrl["SURIMI controller"]
        kc["OIDC provider: Keycloak, later others"]
        store[("Output storage: S3 or local folder")]
        obs["Prometheus, Grafana, OTLP collector"]
    end
    user -->|HTTPS| sys
    admin -->|HTTPS| sys
    sys -->|"gRPC, HTTP/2"| ctrl
    sys -->|"OIDC, HTTPS"| kc
    sys -->|"S3 API or filesystem"| store
    obs -->|"scrape /metrics"| sys
    sys -->|"OTLP/HTTP traces, when configured"| obs
    style ext stroke-dasharray: 5 5
```

The backend becomes the only client of the controller. Users, ownership, roles,
history and statistics live in our database, because the controller has none of
them.

### Containers

```mermaid
flowchart TB
    browser(("Browser"))
    subgraph app [SURIMI model GUI]
        nginx["nginx: serves apps/frontend, proxies /api"]
        api["backend API: FastAPI, uvicorn"]
        worker["backend worker: poller, queue dispatcher, jobs"]
        db[("PostgreSQL 17")]
    end
    ctrl["SURIMI controller"]
    kc["OIDC provider: Keycloak, later others"]
    store[("S3 bucket or local folder")]

    browser -->|"HTTPS: REST JSON"| nginx
    nginx -->|HTTP| api
    api -->|"SQL, asyncpg"| db
    api -->|"gRPC: Submit, Remove, contract"| ctrl
    api -->|"OIDC code flow"| kc
    worker -->|"SQL, jobs, LISTEN/NOTIFY"| db
    worker -->|"gRPC: GetSimulationStatuses"| ctrl
    worker -->|"range reads: index, report"| store
    api -->|"range reads: chart and map chunks"| store
    browser -.->|"presigned URL: raw download"| store
    db -.->|"NOTIFY experiment_events"| api
```

| Container | Technology | Does | Decision |
| --- | --- | --- | --- |
| nginx | nginx 1.27 | Serves the built SPA; proxies `/api/` to the API; one origin so cookies need no CORS | [0006](decisions/0006-protocols-rest-sse-grpc.md) |
| frontend | React 19, Vite, Mantine, TanStack Query, client generated from OpenAPI | UI; no tokens in JavaScript | [0006](decisions/0006-protocols-rest-sse-grpc.md) |
| backend API | Python 3.13, FastAPI, SQLAlchemy 2 async, grpcio `aio` | REST API, auth, RBAC, events to poll, admin activity statistics and audit log; `/metrics` outside `/api/v1/`, not forwarded by nginx | [0002](decisions/0002-backend-python-fastapi.md) |
| backend worker | Same image, `surimi-backend worker`; one leader by PostgreSQL advisory lock | Polls the controller, dispatches the experiment queue, waits for the results of finished runs in the bucket and indexes them (`copying_results` → `completed`), detects stalls, purges rows past their retention once a day (ADR 0013). Serves its own `/metrics` on port 9102 | [0019](decisions/0019-worker-row-driven-with-advisory-lock.md), [0015](decisions/0015-experiment-admission-queue.md) |
| PostgreSQL | PostgreSQL 17, database `surimi_modelgui_db` | Users, sessions, harvest control rules, experiments and their queue, simulations, events, output metadata (chunk index, quality report). No output values | [0003](decisions/0003-postgresql-sqlalchemy-alembic.md), [0014](decisions/0014-postgresql-in-repo-bundled-or-external.md) |
| Output storage | S3 API or local folder through `fsspec` | Raw `.nc` and `.bin` written by the output creator; read in place by chunk, never copied | [0009](decisions/0009-output-storage-and-ingestion.md) |

### Protocols

| From → to | Protocol | Why |
| --- | --- | --- |
| Browser → backend | REST/JSON over HTTPS, OpenAPI 3.1 | Browsers speak it natively; works with cookies, caching, Bruno, generated TS types. [ADR 0006](decisions/0006-protocols-rest-sse-grpc.md) |
| Backend → browser | The browser polls `GET /api/v1/events?after=<id>` every `poll_after_seconds` (10 s) | Statuses change at most every worker poll, so a push channel saves nothing noticeable; no long-lived connections through proxies. [ADR 0021](decisions/0021-notifications-by-polling.md) (supersedes SSE, ADR 0008) |
| Backend → controller | Native gRPC over HTTP/2 with TLS | The controller only speaks gRPC; server to server, no gRPC-Web or Envoy needed. [ADR 0006](decisions/0006-protocols-rest-sse-grpc.md) |
| Backend → OIDC provider (Keycloak first) | OIDC Authorization Code with PKCE | Standard, works with any provider; the backend keeps the tokens. [ADR 0004](decisions/0004-authentication-local-and-oidc.md) |
| Browser → storage | A presigned S3 GET, from a `302` (`/outputs/download`) or as JSON (`/outputs/download-url`), `.nc`/`.bin` only (nginx `X-Accel-Redirect` in local mode) | The API only authorises; no file bytes through it; resumable. [ADR 0009](decisions/0009-output-storage-and-ingestion.md) |
| Backend → storage | S3 range requests (`s3fs`) or filesystem, through our own chunk index ([ADR 0020](decisions/0020-own-chunk-index-built-with-h5py.md)) | Same code for both through `fsspec`; only the chunks a view needs are read. [ADR 0009](decisions/0009-output-storage-and-ingestion.md) |
| API ↔ worker | PostgreSQL rows (`experiments`, `experiment_outputs`, `experiment_events`) and `NOTIFY surimi_dispatch` (wakes the worker) | No extra broker to run. [ADR 0019](decisions/0019-worker-row-driven-with-advisory-lock.md), [ADR 0021](decisions/0021-notifications-by-polling.md) |
| Prometheus → API, worker | Prometheus text format, `GET /metrics` (API port; worker port 9102), with `Authorization: Bearer <METRICS_TOKEN>` when that is set; with `WEB_CONCURRENCY` > 1 the API processes share values through `prometheus-client` multiprocess files | The format every scraper reads; per-user numbers stay in the database. [ADR 0010](decisions/0010-observability-and-activity-tracking.md) |
| API, worker → trace collector | OTLP over HTTP/protobuf (`<OTEL_EXPORTER_OTLP_ENDPOINT>/v1/traces`), batched; off unless the endpoint is set | Vendor-neutral; one exporter every collector accepts. [ADR 0010](decisions/0010-observability-and-activity-tracking.md) |

### Backend modules

```mermaid
flowchart LR
    subgraph backend [apps/backend/src/surimi_backend]
        core["core: config, db, logging, security"]
        auth["auth: local, oidc, sessions"]
        users["users"]
        catalog["catalog: scenarios, contracts, scenario catalogs, admin CSV imports (ADR 0029, 0030)"]
        exp["experiments"]
        sched["scheduler: poller, stall detection"]
        queue["queue: dispatcher, fair order, capacity"]
        outputs["outputs: storage, chunk index, charts, maps"]
        notif["notifications: events to poll"]
        obs["observability: metrics, traces, stats, retention; audit log (ADR 0010, 0013)"]
        ctrlc["integrations/controller: grpc and fake"]
    end
    auth --> users
    exp --> ctrlc
    catalog --> ctrlc
    sched --> ctrlc
    sched --> exp
    sched --> notif
    queue --> exp
    queue --> ctrlc
    outputs --> exp
    exp --> obs
    auth --> obs
```

Each module has `router.py` (HTTP), `service.py` (rules), `repository.py`
(SQL), `models.py` (tables) and `schemas.py` (Pydantic). Routers never touch
SQL; repositories never check roles, except the ownership scope described in
[ADR 0005](decisions/0005-authorization-roles-and-ownership.md).

### Data model

Full schema with types, defaults, indexes and enums:
[database/schema.dbml](database/schema.dbml); exact index definitions in
[database/indexes.sql](database/indexes.sql), and why each index exists in
[database/README.md § Indexing](database/README.md#indexing) (database `surimi_modelgui_db`,
[ADR 0014](decisions/0014-postgresql-in-repo-bundled-or-external.md)). This
overview shows tables, keys and the columns the flows below rely on.

```mermaid
erDiagram
    users ||--o{ identities : "signs in with"
    users ||--o{ sessions : has
    users ||--o{ experiments : owns
    users ||--o{ login_events : records
    users ||--o{ login_stats_monthly : "rolled up into"
    users ||--o{ audit_events : "acts in"
    experiments ||--o{ simulations : contains
    experiments ||--o{ experiment_events : logs
    experiments ||--o| experiment_outputs : produces
    users ||--o{ hcr_configurations : keeps
    catalog_scenarios ||--o{ catalog_groups : has
    catalog_groups ||--o{ catalog_group_species : "holds"
    species ||--o{ catalog_group_species : "is member"
    catalog_scenarios ||--o{ catalog_hcr_eligible : allows
    initial_hcr_snapshots |o--o{ experiments : "submitted with"
    users |o--o{ app_settings : "last changed"

    users {
        uuid id PK
        text email UK "unique on lower()"
        text username UK "unique on lower()"
        text first_name "required for local users"
        text last_name "required for local users"
        text display_name "not null"
        text password_hash "null for SSO users"
        user_role role "admin or member"
        role_source role_source "local or idp"
        timestamptz role_synced_at
        timestamptz last_login_at
        int login_count
    }
    identities {
        uuid id PK
        uuid user_id FK
        text provider "local, keycloak, ..."
        text subject "OIDC sub"
        jsonb claims_snapshot
    }
    sessions {
        uuid id PK "sid in the JWT"
        uuid user_id FK
        text refresh_token_hash UK
        timestamptz absolute_expires_at
        timestamptz revoked_at
    }
    hcr_configurations {
        uuid id PK
        uuid owner_id FK
        text scenario_name
        text name "unique per owner and scenario"
        jsonb rules "HCRs in kg (ADR 0025)"
    }
    initial_hcr_snapshots {
        uuid id PK
        text scenario_name
        text content_hash "SHA-256, unique per scenario"
        jsonb entries "GetInitialHCRData as sent (ADR 0028)"
        timestamptz first_seen_at
    }
    species {
        text species_code PK "FAO ASFIS alpha code"
        text name
        text scientific_name
        text source "asfis or manual"
    }
    catalog_scenarios {
        text scenario_name PK
        text subregion "and continent, region"
        jsonb notes
    }
    catalog_groups {
        text scenario_name PK
        text group_code PK "a contract entry (ADR 0029)"
        text group_name
    }
    catalog_group_species {
        text scenario_name PK
        text species_code PK "one group per scenario"
        text group_code FK
        text cmsy_stock_id
    }
    catalog_hcr_eligible {
        text scenario_name PK
        text species_code PK
        text life_stage PK
    }
    app_settings {
        text key PK
        jsonb value
        uuid updated_by FK
    }
    experiments {
        uuid id PK "also the controller experiment_id"
        uuid owner_id FK
        experiment_status status
        jsonb request "SubmitExperiment body"
        uuid initial_hcr_snapshot_id FK "null if the controller did not answer"
        int priority
        timestamptz queued_at
        int pods_required "5 if MSE, else 1"
        bool stalled
        timestamptz deleted_at
    }
    simulations {
        uuid id PK "controller simulation_id"
        uuid experiment_id FK
        int sim_order
        simulation_status status
        text status_raw
    }
    experiment_events {
        bigint id PK "polling cursor"
        uuid experiment_id FK
        uuid owner_id FK
        text type
    }
    experiment_outputs {
        uuid experiment_id PK
        output_state state
        bytea chunk_index "zlib JSON, ADR 0020"
        jsonb report
    }
    login_events {
        bigint id PK
        uuid user_id FK
        login_result result
        inet ip "nulled after 90 days"
    }
    login_stats_monthly {
        uuid user_id PK
        date month PK
    }
    audit_events {
        bigint id PK
        uuid actor_id FK
        text action
    }
```

Retention of each table: [ADR 0013](decisions/0013-data-retention.md).

### Experiment lifecycle

```mermaid
stateDiagram-v2
    [*] --> queued: POST /experiments
    queued --> cancelled: cancel
    queued --> submitting: dispatch_queue, capacity free
    submitting --> submit_failed: SubmitExperiment error
    submitting --> submitted: controller accepted
    submitted --> initialising: first simulation reported
    initialising --> initialised: every simulation Initialised
    initialised --> running: controller starts them all
    running --> copying_results: all simulations Finished
    copying_results --> completed: .nc in the bucket, stable, indexed
    copying_results --> failed: no .nc after OUTPUT_WAIT_MINUTES, or unreadable
    failed --> copying_results: admin re-index
    initialising --> failed: Error
    initialised --> failed: Error
    running --> failed: Error, or lost after a controller restart
    submitted --> cancelling: cancel
    initialising --> cancelling: cancel
    initialised --> cancelling: cancel
    running --> cancelling: cancel
    cancelling --> cancelled: simulations Canceled
    completed --> [*]
    failed --> [*]
    cancelled --> [*]
    submit_failed --> [*]
```

Our states, not the controller's strings: the worker maps each
`SimulationStatus.status` and derives the experiment state from all its
simulations. `queued` waits for controller capacity
([ADR 0015](decisions/0015-experiment-admission-queue.md),
[features/experiment-queue](features/experiment-queue/README.md)). `stalled`
is a flag, not a state: it is set when an experiment has made no progress for
`STALL_AFTER_MINUTES` (default 30), because the controller does not set `Error`
when initialisation fails ([ISSUES.md](ISSUES.md)). `copying_results` holds no
Ecopath pod (the controller freed it at `Finished`) and is no longer polled on
the controller; it cannot be cancelled. `finished_at` is when the run ended,
`completed_at` when its results were ready (user, 2026-11-12). Details:
[features/simulation-status-scheduler](features/simulation-status-scheduler/README.md).

### Main flows

Submit an experiment, then dispatch it when capacity frees:

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant W as Frontend
    participant A as Backend API
    participant D as PostgreSQL
    participant Q as Worker dispatch_queue
    participant C as Controller
    U->>W: Fill in and submit
    W->>A: POST /api/v1/experiments
    A->>A: Validate against cached GetSimulationContract
    A->>D: INSERT experiment (id = new UUID, status queued)
    A-->>W: 202 with experiment, queue position
    A->>Q: defer dispatch_queue
    Q->>C: GetAllSimulationStatuses (pods in use)
    Q->>D: enough pods free? claim next queued row (fair order)
    Q->>D: status submitting
    Q->>C: SubmitExperiment(experiment_id = id)
    alt accepted
        C-->>Q: experiment_id
        Q->>D: status submitted, event
    else gRPC error
        Q->>D: status submit_failed, event with error
    end
```

The row is written before the RPC and the id is ours, so a retry after a
timeout reuses the same `experiment_id` and cannot create a second run.

Status update and notification:

```mermaid
sequenceDiagram
    autonumber
    participant P as Worker poller
    participant D as PostgreSQL
    participant C as Controller
    participant A as Backend API
    participant W as Frontend
    loop every POLL_INTERVAL (10 s)
        P->>D: SELECT experiments in flight
        P->>C: GetSimulationStatuses(experiment_ids)
        C-->>P: simulation_statuses
        P->>D: upsert simulations, derive experiment status
        opt status changed
            P->>D: INSERT experiment_events
        end
    end
    loop every poll_after_seconds
        W->>A: GET /api/v1/events?after=last_id
        A->>D: SELECT events id > last_id visible to the user
        A-->>W: experiment.status_changed, ...
    end
```

Only one worker runs the poller at a time: the one holding the PostgreSQL
advisory lock ([ADR 0019](decisions/0019-worker-row-driven-with-advisory-lock.md)).
Each cycle polls, then dispatches, so a run that ends frees its pods for the
next queued one in the same cycle.

Sign-in with an OIDC provider (Keycloak first):

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant W as Frontend
    participant A as Backend API
    participant K as OIDC provider
    participant D as PostgreSQL
    U->>W: Sign in with provider
    W->>A: GET /api/v1/auth/sso/{provider}/login
    A-->>W: 302 to provider with state, nonce, PKCE challenge
    W->>K: Authorization request
    K-->>W: 302 to /api/v1/auth/sso/{provider}/callback?code
    W->>A: GET callback
    A->>A: Check state against the signed flow cookie
    A->>K: Exchange code with PKCE verifier, client secret
    K-->>A: ID token, access token
    A->>A: Verify ID token signature, issuer, audience, expiry, nonce
    A->>K: GET userinfo
    A->>D: Find identity by (provider, sub), never by e-mail
    A->>A: Map ROLE_CLAIM to admin, member or deny
    alt role found
        A->>D: New user needs a verified e-mail no other user has, else 403
        A->>D: Create user, or sync role, e-mail and names, audit the changes
        A->>D: INSERT session, login_event success
        A-->>W: Set-Cookie session, 302 to PUBLIC_BASE_URL plus next
    else no role and default deny
        A->>D: INSERT login_event no_role, revoke sessions if already linked
        A-->>W: 403 no_access
    end
```

Discovery and the provider's keys are fetched from `OIDC_<K>_DISCOVERY_URL`
(in compose `http://keycloak:8080/...`), while the browser and the token
issuer use the public URL (`http://localhost:18083`). The frontend of
phase 10 turns the 403 into a "no access" page.

The role is recomputed at every SSO sign-in
([ADR 0005](decisions/0005-authorization-roles-and-ownership.md)). Local
sign-in ends the same way: one session type for all methods, so every route
checks one thing. [ADR 0004](decisions/0004-authentication-local-and-oidc.md).

### Deployment

| Environment | How | Database |
| --- | --- | --- |
| Local | `deployments/compose.local.yml` (builds from source): nginx, api, worker, migrate, postgres; profiles `keycloak` (dev realm), `observability` (Prometheus, Grafana with the starter dashboard, Jaeger for traces). `CONTROLLER_MODE=fake` runs without the controller | `postgres:17-alpine`, database `surimi_modelgui_db`, named volume |
| Develop server | `deployments/compose.yml` in `$DEPLOY_PATH/deployments`; a push to `develop` deploys through the self-hosted runner: changed images built on the host as `:develop` (plus a commit tag), only changed services restarted ([develop-deployment](features/develop-deployment/README.md), [ADR 0026](decisions/0026-develop-deployment-self-hosted-runner-compose.md)) | the stack's own `postgres:17-alpine`, named volume |
| EDITO datalab | Images pushed by GitHub Actions; Helm chart for frontend, api, worker, migrate Job | `postgresql.enabled: true` runs PostgreSQL in the chart (official image, PVC, backup CronJob); `false` connects to `externalDatabase`. [ADR 0014](decisions/0014-postgresql-in-repo-bundled-or-external.md) |
