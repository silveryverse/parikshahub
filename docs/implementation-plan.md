# Implementation checklist

## Phase 1 - requirements and foundation

- [x] Extract assessment requirements and submission deadline.
- [x] Define explicit assumptions and service ownership.
- [x] Establish phased delivery and honest scenario status.
- [ ] Confirm schedule interpretation and cutoff tie policy with the board if possible.

## Phase 2 - executable infrastructure

- [ ] npm workspace: apps/web, services/applications, services/exams, services/scoring, services/publication, packages/contracts, packages/runtime, tools/scenarios.
- [ ] Docker Compose: four APIs, independent workers, PostgreSQL databases, RabbitMQ, Redis, MinIO and simulators.
- [ ] One command starts migrations, seed data and health-checked services.
- [ ] Outbox dispatcher uses locked batches, publisher confirms and retry-safe dispatch.
- [ ] Consumers commit inbox and domain state atomically before acknowledging messages.
- [ ] Authentication, role/ownership checks, structured logs and injectable time.

## Phase 3 - minimum acceptance

- [x] Scenario 1: timeout, duplicate and hour-late callbacks; one settled fee obligation and one gateway charge (live Docker test; wider fee/waiver/refund scope remains pending).
- [x] Scenario 2: seeded allocation at 900,000 applicants; capacity/accessibility checks, deterministic digest, chunk ingestion and mid-write kill/recovery verified (greedy feasibility limitation documented).
- [ ] Scenario 4: kill a card worker; restart and verify one active artifact for every candidate without gaps.
- [x] Scenario 7: interrupt/resume uploads, duplicate batch from another hub; verify complete manifests, byte-exact S3 object and one logical sheet (live Docker tests; extraction/scoring remain pending).
- [ ] Scenario 10: change three answers/drop one; rescore all affected sheets and recompute cohort statistics with provenance.

## Phase 4 - stronger recovery and publication

- [x] Scenario 11: 300,000 logical sheets, SIGKILL after uncommitted writes, complete recovery and unchanged baseline verified.
- [ ] Complete scenarios 16, 12, 3, 5, 9 and 13 (partial corruption/urgent-card tests exist).
- [ ] Property tests for capacity, unique seat/card and sheet deduplication under random actions.
- [ ] Versioned publication barrier, candidate explanations and independent lookup service.

## Phase 5 - submission

- [ ] OpenAPI, event catalogue, operations measurements and limitations.
- [ ] Repeatable scenario CLI, full test command and scaled lookup load test.
- [ ] Public deployment and role logins; verify links in private browsing.
- [ ] Under-three-minute walkthrough with worker termination.
- [ ] Fresh-clone one-command smoke test and meaningful commit history.
- [ ] Submit before 6 December 2026, 23:59 IST; no pushes after deadline.





## Current next steps (6 December)

The abandoned full-volume card run is not resumed by normal startup or small tests. Exhaustive storage enumeration has been removed. Backend small mandatory scenarios now pass together using Docker-only tooling; OpenAPI is generated. Full-volume cards remain unverified. A plain React/Vite staff portal now has board, finance, scanner and expert sign-ins with server-enforced roles. Candidate registration/sign-in and server-scoped own fees, cards and released results now work. Candidate profiles/photos and examination drafts/submission now feed fee and allocation projections. Centre-capacity/allocation setup plus scan/key upload forms are now implemented. Next product work is attendance/manual review, remaining assessment workflows, required ORM migrations and public deployment; outstanding assessment workflows are still listed in README.
