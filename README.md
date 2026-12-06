# ParikshaHub

Recruitment exam platform for the Algohire assessment. Backend workflows and a plain React staff portal run locally. Candidate registration/sign-in and own-record access are available. Candidate profiles, photographs and examination application submission are available. Public deployment remains in progress.

## Start locally

```sh
docker compose up --build -d
docker compose ps
```

Portal: [localhost:8088](http://localhost:8088). Local usernames: `board`, `finance`, `scanner`, `expert`; password: `Local-demo-2026!`. See [portal setup and limitations](docs/portal.md). APIs: applications `3001`, exams/cards `3002`, scans/scoring `3003`, publication/results `3004`; gateway simulator `3010`. Health: `/health/ready`. RabbitMQ console: `http://localhost:15672`, development credentials `pariksha / local`. S3-compatible SeaweedFS runs on port `8333`; PDFs use the dedicated card store on `8334`, persisted under `data/card-objectstore`.

All data is synthetic. Operator APIs use `Authorization: Bearer local-demo-token`. Gateway simulator uses `local-gateway-secret`. Candidate result tokens are issued by the operator's `/api/result-access` endpoint and restricted to one exam/candidate for one hour. These are development credentials, not production authentication.

Compose runs the portal, four service APIs, independent workers, PostgreSQL, RabbitMQ, Redis, S3 and the gateway simulator. APIs apply the idempotent SQL bootstrap on startup. The tools profile creates small scenario fixtures using Docker only. Card generation workers are excluded from default startup; the large run stays paused.

## Checks and scenarios

Local tooling requires Node 22:

```sh
npm ci
npm run build
npm test
npm run test:infra
node tools/scenario-1.mjs
node tools/scenario-2.mjs
node --max-old-space-size=4096 tools/allocation-scale.mjs
node tools/scenario-2-full.mjs
node tools/scenario-4.mjs
node tools/scenario-cards-hardening.mjs
node tools/scenario-7.mjs
node tools/scenario-10.mjs
node tools/scenario-11.mjs
node tools/scenario-12.mjs
```

Use a unique optional seed argument for a fresh scenario. Run fault scenarios sequentially: they intentionally stop/kill/restart shared containers. They restore stopped components in cleanup. The full allocation runner uses 900,000 applicants; scoring recovery uses 300,000 logical sheets. `SHEETS` can reduce the latter to a multiple of 3, at least 9. The 300,000-sheet fixture uses three generated source images and bypasses upload ingestion; it isolates scoring, not recognition/ingestion throughput.

```sh
docker compose up -d --scale scoring-worker=2
docker compose run --rm -e CARD_RUN_ID=<allocation-run-uuid> card-worker
```

`card-urgent-worker` reserves replacement-card capacity independently of bulk workers. Cards currently use PostgreSQL queues; generic allocation/scoring workflows use RabbitMQ events with outbox/inbox processing.

## Current verification

| Flow | Evidence | Remaining limits |
| --- | --- | --- |
| Payment (1) | Timeout after charging, concurrent retries, signed duplicate/hour-late callbacks; one charge/event | Waivers, refunds and candidate account controls pending |
| Allocation (2) | 900,000 applicants; deterministic digest, capacity/accessibility checks, mid-write SIGKILL recovery | Greedy policy can reject globally feasible arrangements |
| Cards (4/5, partial) | 20-card recovery, S3 photos/PDFs, QR revocation, urgent lane, delayed retries | 900,000-card throughput untested; PostgreSQL work queue |
| Scan ingestion (7) | Resume after API restart, duplicate hubs/batches/chunks, byte-exact S3 readback | PNG only; large nightly throughput unmeasured |
| Revised scoring (10) | Three sittings, changed answers/drop, recalculated normalisation, historical provenance | Fixed synthetic grid; review and attendance pending |
| Scoring recovery (11) | 300,000 logical sheets; SIGKILL after uncommitted batch, complete recovery, one event | Whole-run transaction and replay costs |
| Publication (12, partial) | Final-key/DOB checks, exact test-clock boundary, private result tokens, lookups with scoring stopped | Full-size event export, real login, attendance and deployment pending |

Ten unit tests currently pass. Scenario runners supply additional live integration evidence; the unit test count alone does not establish the scenarios.

## Result performance

After `scenario-12` has created a publication, a hot-fixture sweep is:

```sh
node tools/result-sweep.mjs hot
```

For a wide read-model benchmark:

```sh
node tools/result-wide-fixture.mjs
```

Then in PowerShell:

```powershell
$env:SWEEP_FIXTURE='tmp/publication-wide-fixture.json'
$env:SWEEP_CONCURRENCY='25,50,100'
$env:SWEEP_SECONDS='30'
node tools/result-sweep.mjs wide
```

The wide fixture contains 900,000 distinct candidate rows with copied synthetic mark payloads. It does **not** execute scoring or publication export, and makes no merit correctness claim. The load client generates valid development tokens per candidate and verifies that each response belongs to the requested candidate. Sweeps stop scoring processes, set the publication test clock, and restore both afterward.

Measured random lookups over that fixture: **694 / 988 / 943 requests/second** at concurrency **25 / 50 / 100**, each for 30 seconds, with zero failures. At 50, p95 was 89ms; at 100 it rose to 211ms while throughput dipped. These exceed the brief's average 556 lookups/second in this local experiment, not a first-hour production or full-pipeline qualification. Raw results and failed/interrupted samples are recorded in [performance evidence](docs/performance.json).

Immutable result bodies use a 5,000-entry in-process cache and Redis (five-minute TTL, 256MiB eviction limit). Every request still checks candidate scope and the authoritative database release gate. Redis failure falls back to the publication database. Operator-only `/api/result-cache/status` and `/api/result-cache/clear` expose diagnostics/clear the local cache. Counters measure body reads, not the mandatory gate query. No causal cache speedup is claimed from the non-identical before/after experiments.

## Documents and known gaps

- [Solution and decisions](docs/solution.md)
- [Implementation checklist](docs/implementation-plan.md)
- [Events](docs/events.md)
- [Operations and measurements](docs/operations.md)

Attendance, human review adjudication, objection refunds, notifications, departments, source correction/unsealing, projection rebuild tooling, OpenAPI, React/Vite UI, real role logins, public deployment and video remain unfinished. The minimum submission scope is not yet complete: full-scale card generation remains unproven.

Local clock/simulator controls must be disabled for deployment (`ENABLE_PUBLICATION_CLOCK`, `ENABLE_SCORING_SIMULATOR`). Source exams seal after publication export, rejecting new sheets/key edits until a reviewed correction workflow exists. Exact remaining merit ties share rank; no unspecified post/reservation policy is invented. SQL bootstrap must still be replaced with tracked Drizzle migrations and service-specific database credentials before deployment.

## Docker-only backend and scenario setup

```sh
docker compose --profile tools up --build -d
docker compose logs -f scenarios
```

The first command starts backend services and runs the five small mandatory scenarios to create synthetic fixtures. The runner waits for health checks and builds scoped card-worker images if missing. Its final JSON reports each result; exit 0 means all checks passed. It controls this Compose project's containers through the mounted Docker socket, so use the trusted local tools profile only.

Run the suite or one scenario again, with a fresh seed:

```sh
docker compose --profile tools run --rm scenarios --minimum --seed example2
docker compose --profile tools run --rm scenarios --scenario 4 --seed cards2
docker compose --profile tools run --rm --no-deps --entrypoint npm scenarios test
docker compose --profile tools run --rm --no-deps --entrypoint npm scenarios run test:infra
```

Scenarios 1, 2, 4, 7 and 10 passed together on 6 December using seed rest-20261206-v1. Scenario 1 also runs ten seeded random action sequences (320 actions) checking one charge/settlement per obligation. These are small failure fixtures: they are not a claim of full-scale card generation. Results/logs are saved under tmp/scenarios/<seed>/; a verified summary is in docs/scenario-results.json.

Bulk card workers are now excluded from default startup (cards profile). The small card scenario starts temporary workers restricted by CARD_RUN_ID and cleans them up; it cannot consume the paused 871,100-card backlog. The large run stays paused. As requested, full-scale verification code now uses database completeness/uniqueness checks and five sample PDFs, not an exhaustive object-store inventory.

[OpenAPI specification](docs/openapi.yaml) covers implemented routes. Regenerate it with npm run docs:api. Real role login, React UI and public deployment remain pending; this command prepares a backend demo/test environment, not a completed assessment submission.


