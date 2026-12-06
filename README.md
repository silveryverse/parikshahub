# ParikshaHub

Algohire full-stack assessment: four event-driven services, a plain React portal and failure-oriented scenario tests. The scope prioritizes minimum scenarios **1, 2, 4, 7 and 10**. See [solution and scenario matrix](docs/solution.md) for evidence and omissions. Public deployment/video are not yet available; this is not a claim that every assessment requirement is complete.

## Start from a fresh clone

Install Docker with Compose, clone this repository, open a terminal in its directory, and run:

```sh
docker compose --profile cards up --build -d
```

This starts the APIs, workers, broker, databases, Redis, S3 stores, gateway simulator, portal and idempotent synthetic demo seed. No Node/Python installation is required. First startup builds images and downloads dependencies. Check readiness with `docker compose ps --all`; the seed exits successfully after creating a submitted, paid application.

Open [http://localhost:8088](http://localhost:8088). `PORTAL_PORT` can override the port; 8080 conflicts with EnterpriseDB on the development machine. Default startup without `--profile cards` leaves generation workers off. The card services do not automatically restart when Docker Desktop restarts; start them explicitly when needed.

| Role | Local username | Local password |
| --- | --- | --- |
| Candidate | `demo-candidate` | `Demo-candidate-2026!` |
| Board | `board` | `Local-demo-2026!` |
| Finance | `finance` | `Local-demo-2026!` |
| Scanner | `scanner` | `Local-demo-2026!` |
| Expert | `expert` | `Local-demo-2026!` |

All data/accounts are synthetic. The seed creates `demo-recruitment-2026`, a candidate profile/photo, submitted application and settled fee. Allocation and bulk PDFs are deliberate actions, not automatically seeded. Department login and notification simulators are not implemented.

APIs: applications 3001, exams/cards 3002, scans/scoring 3003, publication/results 3004. Gateway simulator: 3010. RabbitMQ console: 15672 (`pariksha / local`). Source S3: 8333; card PDF S3: 8334. API readiness: `/health/ready`. Development operator APIs also accept `Bearer local-demo-token`; gateway API uses `Bearer local-gateway-secret`. These defaults must not be used for a public production deployment. Staff roles/candidate ownership are enforced server-side; see [authentication and portal scope](docs/portal.md).

## Docker-only checks

```sh
# Unit tests
docker compose run --rm --no-deps --entrypoint npm scenarios test

# Seeded, small failure fixtures for the five minimum scenarios
docker compose run --rm scenarios --minimum --seed review-small

# A single small scenario
docker compose run --rm scenarios --scenario 7 --seed review-upload

# Required-scale allocation and card generation with fault injection
docker compose run --rm scenarios --minimum --full-scale --seed review-full

# Infrastructure and small result-publication check
docker compose run --rm --no-deps --entrypoint node scenarios tools/smoke.mjs
docker compose run --rm --no-deps --entrypoint node scenarios tools/scenario-12.mjs review-publication

# Small hot-result load test after scenario-12 has created a result
docker compose run --rm --no-deps --entrypoint node scenarios tools/result-sweep.mjs hot
```

Use a new seed for a fresh test. The default `--minimum` suite uses small fixtures and is **not** full-scale qualification. `--full-scale` uses 900,000 allocation/card records, kills a card worker near halfway and verifies completeness/uniqueness plus five PDF samples, including the interrupted card. It does not enumerate every object. Full generation takes substantial local CPU/storage time. Fault scenarios stop/restart components: run them sequentially against a dedicated Compose project, not concurrently with another fault or large generation run.

Tests require Docker socket access so they can inject failures. Logs and summaries are saved under `tmp/scenarios/<seed>`. The scenario CLI exits nonzero on failure. Unit tests also run locally with Node 22 using `npm ci && npm test`; frontend build: `npm ci --prefix web && npm run build --prefix web`.

## Workers, persistence and recovery

```sh
# Scale one independent worker type
docker compose up -d --scale scoring-worker=2
docker compose --profile cards up -d --scale card-worker=3 card-worker card-urgent-worker

# Stop/resume only card generation
docker compose stop card-worker card-urgent-worker
docker compose start card-worker card-urgent-worker
```

The urgent worker reserves replacement-card capacity independently. Card work uses a PostgreSQL SKIP LOCKED queue; allocation/scoring/publication use RabbitMQ. Workers own only their service database. Drizzle applies ordered SQL migrations on startup, under a session advisory lock. A byte-identical legacy bootstrap can be adopted without replaying its DDL. Do not edit an applied migration; add a new journal entry/SQL file.

Database/broker/source objects use Docker volumes. Card PDFs persist under `data/card-objectstore` on the workspace drive. **Do not delete this folder or prune volumes to restart a test.** The current full-run state is in `tmp/card-scale-state.json`; its supported host resume command is `CARD_RESUME=1 node tools/scenario-4-full.mjs <seed>` (PowerShell: set `$env:CARD_RESUME='1'` first). Temporary full-test workers are run-scoped and cleaned up afterward.

## Evidence and known limits

- [Minimum small-scenario results](docs/scenario-results.json), [solution/scenario matrix](docs/solution.md), and [operations/performance interpretation](docs/operations.md).
- [Result load measurements, including failures](docs/performance.json).
- Full-card evidence is written to `docs/card-scale-evidence.json` only after successful required-scale recovery. Until that file reports PASS, full scenario 4 is not claimed complete.
- 15 unit tests and live role/ownership, application/payment/allocation and upload recovery checks have passed. Native browser file selection remains unverified because automation stalled; manual capacity save and desktop/mobile forms were checked.
- Fixed-grid synthetic recognition, greedy allocation feasibility limitations, manual cutoff/backlog handling and whole-run transaction replay are explicit limits. Attendance, manual adjudication, objections/refunds, notification delivery, centre cancellation, corrected department delivery and merit rebuild are unfinished. There is no SMS/WhatsApp/department simulator. v2 event compatibility is not implemented.
- Public URL and <=3-minute walkthrough video remain submission tasks. The recording should show architecture, one candidate through the events/queues, and scenario 4 or 11 with a real worker kill; it should not be only a screen tour.

## Documents

- [Solution, decisions, scenario status and AI use](docs/solution.md)
- [OpenAPI](docs/openapi.yaml)
- [Event and queue catalogue](docs/events.md)
- [Operations and measurements](docs/operations.md)
- [Portal setup and limitations](docs/portal.md)
- [Current work checkpoint](docs/checkpoint.md)
