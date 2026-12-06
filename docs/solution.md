# ParikshaHub solution

## Scope and evidence

The implementation prioritizes the assessment's minimum scenarios 1, 2, 4, 7 and 10. A plain React/Vite portal supports five roles: candidate, board, finance, scanner and expert. Four Express/TypeScript services own separate PostgreSQL databases. RabbitMQ, independent workers, transactional outboxes/inboxes, Redis and S3-compatible storage run in Docker Compose. A gateway simulator injects payment failures. The automatic demo seed submits and settles a synthetic candidate application; it does not launch bulk generation.

The scenario matrix below distinguishes small automated tests from required-scale evidence. The full card recovery run is in progress; it must not be called passed until `docs/card-scale-evidence.json` records 900,000 ready cards and a halfway SIGKILL. Public deployment and the walkthrough video are not completed. This document does not claim the Strong or Outstanding levels.

## Requirements derived and decisions

| Issue | Decision and consequence |
| --- | --- |
| Incomplete application rules | The board configures application windows and district options. Candidates save a profile/photo and three distinct preferences, then freeze a submitted application. Qualification/document verification rules are unspecified and not invented. |
| Accessibility versus application-time ordering | Allocate candidates needing both resources first, then ground-floor, scribe and general groups; use preference rounds and application time/ID within groups. Accessibility is an explicit ordering exception. |
| Insufficient suitable capacity | Reject the whole plan with an error; never publish a partial plan or overfill a centre. The greedy algorithm can reject some globally feasible arrangements. |
| Repeated payment and disagreeing callbacks | One obligation per candidate/exam, one gateway idempotency key per obligation. Validate signed success/amount, lock the obligation and settle once. Reconciliation queries the independent gateway. Waiver/refund rules are not implemented. |
| Eligibility cutoff and delayed events | Join submission and settlement events in either order. Current eligibility requires settlement by the frozen closing time. A late reconciliation is treated as late settlement because the simulator lacks an authoritative original payment timestamp. Final snapshot cutoff/backlog readiness remains a manual board responsibility. |
| Three shifts over two days | Sittings and capacities are explicit input, not hard-coded calendar assumptions. The scale fixture uses 450 centres with six capacity slots each; actual board setup can supply another sitting schedule. |
| Card replacement and crash after upload | Card identities/versioned object keys are stable. A successful object write is not active until its metadata and event commit. Public QR validation checks current profile and active allocation. Interrupted uncommitted jobs retry against the same key. |
| Corrupt versus unreadable scan | Byte corruption is quarantined at ingestion. Valid PNGs outside the synthetic recognition layout produce extraction-review records. Human adjudication and attendance reconciliation remain unfinished. |
| Marks and key changes | Keys are immutable versions; raw marks use integer quarter-points. A revised-key scoring run freezes its cohort and recomputes all shift/overall statistics. Earlier run output stays unchanged. Rescoring is explicitly requested rather than an automatic key-change saga. |
| Normalisation precision | PostgreSQL numeric population statistics; round to two decimals at final output. A zero-variance cohort blocks completion pending an approved policy. |
| Merit ties | Normalised marks descending, wrong answers ascending, DOB ascending. Exact ties share rank; stable candidate ordering is for display only. Category/post reservation rules are not modeled. |
| Announced publication minute | Prepare an immutable projection before release. Check the authoritative ready/time gate on every lookup, even cache hits. Late preparation is rejected. This is server-side eligibility, not a promise of zero network latency to every client. |
| Notifications within 30 minutes at 100 SMS/s | The numbers conflict: 900,000 SMS need at least 150 minutes. A production design needs alternate channels and receipt reconciliation. SMS/WhatsApp/department simulators and delivery are not implemented. |

## Architecture and ownership

```mermaid
flowchart LR
  UI[React portal] --> A[Applications API]
  UI --> E[Exams API]
  UI --> S[Scoring API]
  UI --> P[Publication API]
  A --> AP[(Applications DB)]
  E --> EP[(Exams DB)]
  S --> SP[(Scoring DB)]
  P --> PP[(Publication DB)]
  AP --> AO[Applications outbox]
  EP --> EO[Exams outbox]
  SP --> SO[Scoring outbox]
  PP --> PO[Publication outbox]
  AO & EO & SO & PO --> MQ[RabbitMQ durable queues]
  MQ --> EW[Allocation consumer]
  MQ --> SW[Extraction / scoring consumer]
  MQ --> PW[Publication consumer]
  EP --> CW[Scoped bulk / urgent card workers]
  CW --> CS[(Card PDF S3 store)]
  A & S --> OS[(Photo / scan S3 store)]
  P --> R[(Redis disposable cache)]
  A --> G[Gateway simulator + independent DB]
```

Applications owns accounts, catalog, profiles, drafts/submissions and fee obligations. Exams owns submitted/settled projections, capacities, allocation snapshots/runs and admit-card state. Scoring owns scan evidence, extraction, keys, cohorts, marks and export seals. Publication owns numbered preparation attempts, exported chunks/manifests, immutable result rows and the release clock. No service business code connects to another service's database. Verification tools may query databases to assert invariants.

One local PostgreSQL container hosts the four databases. Development credentials are shared and the shared SQL baseline creates unused tables in each database; production should restrict credentials/schema surface. Each deployed process still queries only its owning database. The gateway has a separate PostgreSQL container. S3 files are outside the database; the large PDF store is persisted on the workspace drive.

## Decision records

1. **Required stack:** React/Vite, Express/TypeScript, PostgreSQL with Drizzle runtime SQL migrations, Redis and RabbitMQ. Drizzle journals ordered SQL and rejects edits to already applied history. Startup migrations serialize with a session advisory lock. Existing byte-identical bootstrap versions can be adopted without schema replay; CRLF/LF equivalence is handled during this one-time adoption.
2. **Service ownership through events:** transactional outboxes announce committed state; consumers insert inbox and domain changes in the same transaction before acknowledging. All queues/exchanges are durable and messages persistent. Publisher confirms precede outbox completion. Duplicate or interrupted delivery is safe through business keys and inbox constraints.
3. **Independent workers:** allocation, scoring and publication consumers are separate processes. Card workers use an exams-owned PostgreSQL SKIP LOCKED work queue with separate bulk/urgent lanes. This is a deliberate broker-fed-card deviation: other required service interactions use RabbitMQ, while card job durability/claim/retry remains in PostgreSQL.
4. **Failure handling:** card attempts back off 1s/2s before terminal failure on the third attempt, with history and an event. Invalid/non-crash RabbitMQ failures go to dead-letter queues; automatic DLQ replay is not implemented. Process crashes requeue unacknowledged messages. Allocation/scoring recovery replays whole transactions, which is correct but can be expensive.
5. **Back-pressure:** prefetch bounds consumers; object-store operations and locked batches bound card concurrency. Non-card outbox messages dispatch ahead of card-ready notifications so bulk PDF history cannot starve a new allocation/payment/scoring request. The outbox retains the backlog durably.
6. **Publication reads:** publication owns an immutable read model independent of scoring. A bounded local cache and Redis accelerate body lookup but never bypass ready/time/candidate checks. Redis failure falls back to SQL. Full 900,000-person event export/rebuild has not been qualified.
7. **Authentication:** staff sessions enforce roles in every owning API. Candidate identities are generated server-side and own-record routes derive scope from signed sessions. Result-scope tokens bind candidate/exam/expiry. Local demo credentials are explicitly development-only; production requires configured accounts, secrets and TLS. Sessions are held in browser memory, not persistent storage.
8. **Simple UI:** forms, tables and standard controls expose actual APIs. Capacity/key JSON examples and PNG upload constraints are explicit. Native file chooser automation was unreliable, so browser file selection is not claimed verified; API upload integrity/recovery is verified.

## Scenario status

| # | Status | Evidence or remaining work |
| --- | --- | --- |
| 1 | PASS | Timeout after charge, concurrent retry, signed duplicate/hour-late callbacks; one charge and settlement. Ten random sequences/320 actions also passed. |
| 2 | PASS at 900,000 | Deterministic digest, accessibility/capacity/unique seat checks, chunked ingestion, mid-write crash and recovery. Also covered by the small runner. |
| 3 | Not implemented | Cancelled-centre selective reallocation and notification. |
| 4 | Small PASS; full IN PROGRESS | Required-scale run resumes its existing 900,000 jobs; final evidence must include halfway crash and full completion. No exhaustive object inventory. |
| 5 | Partial | Profile-version revocation and reserved urgent card worker tested; candidate corrections after submission are currently locked. |
| 6 | Partial | Candidate card status and authenticated PDF download exist; thousands of concurrent card downloads not qualified. |
| 7 | PASS | Interrupted/resumed multi-chunk PNG, duplicate hubs/batches/chunks, conflicts and exact S3 bytes. |
| 8 | Partial | Extraction/byte review records exist; human adjudication and cohort policy unfinished. |
| 9 | Not implemented | Paid objections, uphold decisions and exactly-once refunds. |
| 10 | PASS core flow | Nine sheets/three sittings; three changed answers/drop, full rescoring, new normalisation, provenance and unchanged old marks. Candidate result API exposes revision differences; automatic saga remains unfinished. |
| 11 | PASS at 300,000 logical sheets | Mid-write SIGKILL, no partial output, restart completion, one completion event and unchanged baseline. Three shared generated source images isolate scoring rather than upload throughput. |
| 12 | Partial | Exact release gate and lookups with scoring stopped passed. Synthetic 900,000-row read-model load passed; full end-to-end export/release at that size unverified. |
| 13 | Not implemented | Rate-limited SMS, silent-drop detection, receipts, alternate channel and deduplication. |
| 14 | Not implemented | Corrected revision workflow, post-publication unsealing and department retry delivery. |
| 15 | Not implemented | Offline/out-of-order attendance reconciliation. |
| 16 | Partial | Corrupt PNG quarantine does not block later ingestion; actual operator notification delivery unfinished. |
| 17 | Not implemented | v1 envelope validation exists; old/new incompatible schemas side-by-side are not supported. |
| 18 | Not implemented | Exact merit reconstruction from retained history. |

The ten invariants are not all claimed complete. Exam-fee idempotency, capacity, deterministic seats, logical scan deduplication, scoring provenance, release/privacy gates and QR version checks have focused evidence. Refunds, complete attendance-aware publication, corrected department selections and notification delivery do not.

## Running and verification

See README for one-command setup, demo logins, Docker-only tests/scenario commands and worker scaling. `--minimum` runs small failure fixtures; `--minimum --full-scale` selects the required 900,000 allocation/card paths. Fault scenarios must run sequentially against a project. Temporary card workers are scoped to their run and cleaned up. A full card run can take substantial local CPU/storage time.

`docs/scenario-results.json` records the small suite. `docs/card-scale-evidence.json`, once present with PASS, records required card-scale evidence. `docs/performance.json` retains result-load results and failures rather than only favorable samples. The tests include actual browser/API role and ownership checks, application/fee/event/allocation integration and upload recovery.

## Performance and operational limits

A synthetic 900,000-row result read model sustained 694/988/943 requests per second at 25/50/100 concurrent clients over 30 seconds, with no failures and p95 69/89/211ms, while scoring services were stopped. Around 50 concurrent clients was the observed local knee. These figures are not proof of a heterogeneous full export or an unknown first-hour burst profile. An earlier hot-cache run stalled and failed; it remains in the performance evidence.

Full allocation and scoring use whole-run transactions; recovery is replay, not incremental checkpoints. Public deployment, TLS, hardened secrets/credentials, all-role department access and comprehensive trace propagation remain unfinished. Request correlation headers exist, but causation and correlation are not propagated uniformly through every workflow. Card status/QR are served by exams and do not yet have independent rebuildable read services. SQL migration rollback is not automated. The final application cutoff/backlog protocol is manual.

## AI use and validation

Codex assisted with requirements extraction, implementation, SQL, UI, simulators, tests and documentation throughout this repository. Its output was checked using TypeScript builds, 15 unit tests, seeded live failure scenarios, randomized payment sequences, direct database assertions, object SHA checks, rendered PDF/QR decoding, API role/ownership tests and bounded desktop/mobile inspection. Passing tests are evidence for the cases exercised, not a claim of complete correctness. The submitting author must review, understand and be able to modify every submitted line during the interview.
