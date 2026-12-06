# Solution decisions

## Scope and priorities

First deliver the five minimum scenarios (1, 2, 4, 7, 10) through documented HTTP interfaces and a seeded scenario runner. Correctness under retries and process failure precedes UI polish. No scenario currently passes.

## Derived requirements and assumptions

- Each exam fee is one obligation per applicant and exam. Waivers settle the obligation without a charge. Timeout means pending, never permission to create another payment intent. Gateway idempotency keys are required; local deduplication cannot prevent a remote provider charging twice.
- Conflicting gateway observations enter reconciliation. A verified success is not downgraded by a late pending/failure observation. Refunds have separate unique business keys and reconcile ambiguous responses.
- Interpret the schedule as six sittings (three shifts on each of two days), with capacity tracked per centre and sitting. Papers and scoring cohorts are identified explicitly by sitting. This assumption requires confirmation because the brief also refers to three papers/shifts.
- Allocation uses an immutable eligible-applicant and capacity snapshot. Process preference rounds 1, 2 and 3, with application timestamp and applicant ID as stable ordering. Reserve accessible capacity before general allocation. Publish only a complete feasible plan; insufficient suitable seats blocks completion and produces an exception report. Exactly-one-seat applies to eligible candidates after a successful allocation, not draft applications.
- Ground-floor and scribe requirements are explicit seat/resource constraints. A cancellation moves only affected candidates; if sufficient suitable seats do not exist, do not silently relax accessibility or displace other candidates.
- Attendance is versioned by source sequence. Unknown attendance leaves sheets pending; absent sheets are flagged and not scored. Unreadable/corrupt sheets do not block independent scoring but block final publication until resolved or explicitly adjudicated under a recorded board decision.
- Scan identity uses exam, sitting and candidate plus a canonical sheet identity. Hashes detect byte duplicates; conflicting scans for the same logical sheet require review rather than silently overwriting evidence.
- Raw marks use integer quarter-points. Dropped questions award +1; any accepted option in a multiple-answer key earns +1. Normalisation uses population standard deviation across eligible scored candidates, calculated from unrounded raw marks; round half-up only at the final two-decimal output. A zero-variance cohort blocks publication pending an explicit approved policy.
- Merit uses published two-decimal normalised marks, fewer wrong answers, then earlier date of birth. Applicant ID provides stable display ordering for otherwise exact ties; selection at a tied cutoff needs an explicit board policy. Category reservations and post preferences are unspecified and will not be invented.
- A final scoring run fixes the cohort, final key versions for every sitting and normalisation policy. Publication requires all expected sheets reconciled and scored against those versions. A late sheet invalidates readiness; it cannot silently enter a published revision.
- Corrections create immutable numbered revisions with reasons and per-candidate differences. Selection and card verification consult current revocation state. QR codes expose validity and minimal public verification data, never private photos or sheets.
- Publication visibility is gated by one authoritative scheduled timestamp and a committed ready revision. No candidate result endpoint bypasses this gate. Exact visibility at every client is subject to network latency; shared server-side eligibility begins at the announced instant.
- 900,000 SMS at 100/second takes 9,000 seconds (150 minutes). The 30-minute requirement needs at least 500 confirmed deliveries/second across channels. Prefer a higher-throughput alternative channel, use SMS within its cap, and track receipts. Exactly-once delivery cannot be guaranteed with a provider lacking idempotency and delivery lookup; the simulator will expose these capabilities and missing evidence triggers reconciliation/fallback.
- All roles authenticate; candidate resources enforce ownership server-side. Demo data is synthetic.

## Architecture

```mermaid
flowchart LR
  UI[React UI] --> API[Service HTTP APIs]
  API --> A[Applications and payments]
  API --> B[Allocation and cards]
  API --> C[Sheets and scoring]
  API --> D[Publication and delivery]
  A --> MQ[RabbitMQ]
  B --> MQ
  C --> MQ
  D --> MQ
  MQ --> A
  MQ --> B
  MQ --> C
  MQ --> D
  B --> S3[SeaweedFS S3 objects]
  C --> S3
  D --> R[Redis cache]
```

Each service owns a separate PostgreSQL database and credentials. One local PostgreSQL container hosts them for convenience. Services never query another service's database. Workers share only their owning service's database. Read projections consume events and have their own owned tables.

## Decision records

1. TypeScript npm workspace, Express, Drizzle, PostgreSQL, React/Vite: matches the mandated stack with shared contract types and explicit SQL constraints.
2. RabbitMQ durable queues, publisher confirms and manual acknowledgements: supports independent workers and back-pressure. Transactional outbox closes the database/broker crash gap; consumer inboxes make repeated delivery safe.
3. Separate urgent and bulk card queues with reserved urgent workers: urgent work cannot wait behind bulk jobs. Version checks stop stale jobs from activating replaced cards.
4. PostgreSQL is authoritative; Redis accelerates disposable reads. Immutable result projections remain available when scoring stops.
5. SeaweedFS S3 stores immutable images/PDFs under versioned keys. Database manifests track checksums, upload completion and active artifact versions.
6. Durable run/task records and unique business keys make batch jobs resumable. Completion barriers count expected tasks and validate version coverage, not merely empty queues.
7. Append-only domain history supports projection rebuilds. Rebuilds use recorded scoring inputs, policies and published rank snapshots; replay has no external payment or notification side effects.

## Scenario status

All scenarios 1-18: not implemented, not tested. Update individually only after automated evidence exists.

## AI usage

Codex assisted with assessment extraction, planning and initial documentation. Implementation and test evidence will be recorded as work proceeds. The author must review and be able to explain submitted code.

## Current implementation deviations

The initial scaffold uses a shared codebase configured as four service processes. Database migrations currently use pg and an idempotent SQL bootstrap; adopt Drizzle and versioned migration tracking before domain migrations. Local databases currently share development credentials; restrict each service to its own database before deployment. Authentication, injected time, delayed retries, domain handlers, Redis/SeaweedFS S3 integration and integration recovery tests remain unfinished. The scaffold is not evidence that any assessment scenario passes.

## Infrastructure verification (5 December 2026)

All 16 Compose containers are running: four healthy APIs, eight workers and four infrastructure components. Infrastructure smoke verifies API readiness, Redis, signed S3 operations, transactional outbox delivery across service databases, duplicate inbox deduplication, and restart of a killed scoring consumer. Fixed CRLF shell initialization, RabbitMQ cookie ownership and concurrent bootstrap migration races. No business invariants or full assessment scenarios are proven by these checks.


## Payment verification update

Scenario 1 timeout/duplicate/hour-late flow passed against Docker twice using seeds independent-v1 and independent-v2. Provider owns a separate database and application uses HTTP only. A direct database assertion for independent-v1 found exactly one FeeSettled outbox event after both callbacks and reconciliation. The test clock persists in the gateway database; callback delivery is explicitly triggered by the runner. HMAC rejects unsigned callbacks. This does not establish the other money invariants: waiver/refund flows and candidate access control remain pending. Scenarios 2-18 are still unimplemented.

## Allocation engine progress

`npm run build && node --max-old-space-size=4096 tools/allocation-scale.mjs` exercises the allocation engine on 900,000 applicants and 450 centres across six sittings. Measured on this development machine: first run 4,233 ms, reversed-input rerun 2,678 ms; identical SHA-256 digest d24cfe2e305b3222d10d1d6c01f1198960892ac73afc552a9fbd276f62881198. This is an in-memory algorithm measurement, not database/queue end-to-end throughput.

Policy: reserve capacity for candidates needing both ground-floor and scribe resources, then ground-floor, then scribe, then general candidates. Within each group allocate preference rounds 1-3 in application-time/ID order. Capacity IDs provide stable centre/sitting choice. Accessibility priority is an explicit exception to general application-time order. Scribe counts represent available compatible resources within a centre/sitting; individual scribe identities are not modeled.

The greedy policy conservatively rejects incomplete plans, including cases that might be feasible after exchanging earlier choices. It does not prove global feasibility and must not be described as a general matching solver. No partial plan is returned on failure. Duplicate input identities and malformed capacities are rejected. Database persistence, immutable snapshots, queued execution and atomic active-plan replacement are still pending; scenario 2 is not yet complete.

Six unit tests currently pass, including 100 seeded random demand cases. These algorithm tests do not yet cover concurrent database actions.

## Durable allocation verification

The Docker scenario tools/scenario-2.mjs passed with seed durable-v1. It exercises duplicate requests, stopped-consumer recovery, deterministic output from reversed snapshots, and infeasible-plan isolation. Allocation activation is atomic with its outbox event. Initial plans are exclusive per exam; replacing a plan is intentionally blocked until a versioned relocation workflow exists. End-to-end 900,000 ingestion, mid-computation termination, normalized seat constraints and transient retry automation are not yet verified/implemented. Snapshot inputs are immutable through the API, not protected against administrator database writes.

## Full-scale allocation evidence

Chunked HTTP ingestion, normalized assignment persistence and mid-write SIGKILL recovery passed for 900,000 applicants (seed scale-crash-v1). Upload: 24.277 seconds. Total including injected failure: 121.420 seconds. Activation digest matched the independent deterministic benchmark. No uncommitted assignments were visible before termination; recovered state had 900,000 unique candidates, no capacity/accessibility violations, and one AllocationActivated outbox event. Explicit SQL checked persisted accessibility flags against generated needs with zero mismatches. The small allocation regression passed afterward. These observations supersede earlier statements that full-scale ingestion and mid-run termination were unverified. Memory-bound computation and a long transaction remain operational limits; greedy matching can reject a feasible input rather than find a global rearrangement.

## Admit-card evidence and limitations

The 20-candidate live Docker test passed (seed cards-v1). It kills a worker after S3 PutObject but before committing ready state, then verifies restart completion with one ready card and one readiness event per candidate. A photo change revokes the old version, blocks its download, invalidates public QR verification and regenerates only the changed candidate. A generated PDF was rendered with Poppler and visually inspected. Test photos are synthetic QR fixtures. This is not a 900,000-card test; scenario 4 remains partial. Card generation uses a PostgreSQL priority queue, not broker-delivered jobs, and source photos still need migration from database bytes into object storage. Production candidate ownership, isolated validity projections, retry backoff, international names and urgent-worker reservation remain pending.

## Card hardening verification

Source photo storage moved to S3 with content-addressed keys. Existing bytea photos migrate before the exams API becomes ready; upload precedes conditional metadata replacement and byte removal. An urgent-only worker is reserved independently of the bulk worker. Retry scheduling uses next_attempt_at and exponential delay; three failures produce a durable operator-visible failure record and transactional AdmitCardFailed event. Live test hard-v1 passed for S3-only profiles, urgent generation with bulk stopped, delayed retries, one terminal failure and continued healthy processing. Card queue remains PostgreSQL-backed; these changes do not constitute the 900,000-card load proof.

## Scan ingestion verification

Live Docker runner tools/scenario-7.mjs passed with seeds scans-v1 and scans-v2. It interrupts an upload between chunks and restarts the scoring API, resumes from acknowledged chunk metadata, repeats a batch from another hub concurrently, repeats chunks and completion, and checks exactly one logical sheet and SheetIngested event. The second run additionally verifies a distinct batch referencing the same scan reuses the sheet and reads the final S3 object back byte-for-byte. Conflicting sheet bytes are rejected without replacing the original. A corrupt image is durably marked review_corrupt, then a healthy upload completes independently. This establishes the initial scenario 7 flow; no claim is made for machine response extraction, scoring deduplication, review adjudication or nightly throughput. PNG decoding references: https://www.npmjs.com/package/pngjs .

## Revised scoring evidence

Scenario-10 runner passed with seeds scoring-v1 and scoring-varied-v2. Nine synthetic images across three sittings extracted via events, provisional marks were persisted, and three changed answers plus one dropped question triggered an explicitly requested new run. The second fixture uses different shift distributions and independently verifies every normalised mark. Previous run output remains identical. Per-question details explain raw mark differences; provenance includes sheet ID, checksum/object key, answer key ID and normalisation version. Eight unit tests pass. Synthetic fixed-grid extraction is intentionally limited; manual review, attendance, automatic revised-key workflow, a candidate explanation UI, large-run recovery and full publication are pending. The core scenario-10 scoring path is implemented, but this is not a claim that the end-to-end exam platform is complete.

## Scenario 11 verified

The 300,000-logical-sheet live Docker crash test passed (seed crash300k-v1; recovered run 56490ec7-bb9b-43d7-8d57-5caf2ff88bc1). A worker was killed after a 1,000-row uncommitted scoring batch. Revised marks were invisible before commit. Recovery produced exactly 300,000 unique sheet marks with expected raw quarter-points, wrong counts and normalised marks; exactly one ScoringCompleted event; and no change to the provisional baseline fingerprint. The smaller varied-shift scenario-10 regression also passed after the optimisations.

The first attempt timed out. Investigation found repeated join work and poor normalisation plans; bounded materialised page lookups, per-run key caching, statistics refresh and materialised aggregate CTEs resolved the test. The final runner resumed existing fixture data, so its elapsed time is not a clean performance measurement. Recovery recomputes a whole run transaction. Long transactions, database IO and replay cost remain limitations; per-sheet durable checkpoints and orchestration are future work. No real candidate data was used.

## Publication verification and current limits

Scenario-12 passed with seeds release-v2/release-v3. The publication service owns a result projection built from source outbox events. It rejects provisional keys, missing DOB, source cohort inconsistency, past schedules and missed preparation deadlines. All nine test candidates are hidden before release and accessible at release; candidate-scoped tokens reject another candidate's lookup. Replayed export events preserve one readiness event. The source exam freezes further key/new-sheet changes after export. Scoring API, worker and outbox were stopped during lookup tests; publication kept serving from its own database.

Short samples: 1,000 lookups at concurrency 25 yielded 291 req/s (p95 158 ms) and 284 req/s (p95 109 ms, p99 853 ms). These synthetic samples do not meet/prove 556 req/s average demand or unknown peak bursts. Projection assembly currently loads all received chunks into worker memory and one transaction, so full-size publication is unverified. Attendance reconciliation, authoritative registration roster, review adjudication, real candidate login, correction/unsealing, department delivery and notification scheduling are pending. Sealing deliberately blocks new key versions until a safe correction workflow exists. Result revision metadata is immutable through current APIs, but rebuild tooling is not yet implemented.

## Result lookup performance update

Publication lookup now separates the authoritative release/ready gate from immutable candidate bodies. Each request verifies its signed candidate scope, queries the publication database for eligible revision IDs, then resolves bodies from a bounded process cache, shared Redis cache or owned database. Cache keys include immutable publication UUID and candidate hash; corrected revisions cannot reuse old payload keys. A warm body never bypasses release/ownership checks. Redis outages fall back to SQL; local test clock rewind and cross-candidate access tests pass. Redis is disposable and limited to 256MiB with allkeys-lru; the process cache is bounded to 5,000 entries with a five-minute TTL. Cache diagnostics count body reads only, not mandatory gate queries.

Longer baseline samples (one hot result, before cache changes) reached 865/858/606 req/s at concurrency 25/50/100 over 20 seconds each, zero failures. This shows that the previous three-second 284-291 req/s samples understated sustained throughput. A subsequent 900,000-row read-model fixture produced 694/988/943 req/s at 25/50/100 over 30 seconds each, zero failures, with p95 69/89/211ms. Scoring services were stopped for all these sweeps. This is not an apples-to-apples cache benefit comparison: fixture size and system state changed. No causal speedup is claimed.

The wide fixture copies synthetic mark payloads and varies candidate IDs. It is deliberately independent of scoring/export; those domains have separate scenario tests. The client signs candidate-scoped development tokens and checks exact candidate ownership for every response. Full heterogeneous 900,000-candidate export and first-hour production bursts remain unverified. An earlier cached hot concurrency-100 sample stalled for 503 seconds and recorded 100 failures; no cause was established. It is retained in the evidence. Its repeated 20-second run passed at 897 req/s with zero failures. The observed wide-fixture knee is around 50 concurrent clients: doubling concurrency reduced throughput and increased p95 from 89 to 211ms. This identifies local queuing/saturation behaviour, not an exact production capacity bound.

## Reproducible small-scenario suite

A Docker-only runner now executes scenarios 1/2/4/7/10 with deterministic input seeds and records logs/summary. The combined run rest-20261206-v1 passed all five flows plus ten random payment action sequences (320 actions with concurrency/reordering), proving one charge and one settlement event per fee in those generated sequences. Small fixtures are explicitly distinguished from full-volume evidence. Card tests use run-scoped temporary workers and cannot drain the paused large queue. Default Compose startup excludes bulk/urgent card services unless explicitly selected; the tools profile supplies scoped workers as needed.

The generated OpenAPI specification describes implemented endpoints and request schemas, including development authentication, simulator/clock controls and publication gates. Responses allow additive service-state fields; this is documentation of the current APIs, not unimplemented features. The large storage audit was removed per user request; the optional full-generation runner now checks database counts/uniqueness and five sample objects only. No claim is made that the paused 900,000-card run has finished.
