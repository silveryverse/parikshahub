# Paused work checkpoint

Current work: full-scale admit-card generation and verification. Paused at the user's request on 5 December 2026.

## Saved state

- Allocation run: cf7efeca-85fa-4b22-b778-2e536cdff40a (900,000 real allocation assignments).
- 28,900 cards ready; 871,100 queued; 0 failed.
- Bulk and urgent card workers are stopped. The temporary fault-worker container was stopped and removed.
- Completed PDFs remain in the dedicated S3-compatible card store, whose data is bound to D:/assignment/data/card-objectstore. Do not delete this directory.
- Job/profile/state data remains in PostgreSQL. Supporting APIs, databases, broker and stores remain running.
- State file: tmp/card-scale-state.json. Progress log: tmp/cards/full-progress.ndjson.
- The intended halfway SIGKILL has NOT happened yet. Full-scale completion is unverified. Exhaustive storage checks were dropped per user request. Full scenario 4 is NOT complete.

## Resume

With Docker running, in PowerShell from D:/assignment:

```powershell
$env:CARD_RESUME='1'
node tools/scenario-4-full.mjs cards900k-v1
```

The runner resumes existing jobs, injects SIGKILL after roughly 450,000 ready cards, finishes the run, checks database completeness/uniqueness and five sample PDFs, and decodes a rendered PDF QR. It restores a single bulk worker after success. Do not run other card fault scenarios concurrently.

If rebuilding code first, preserve data volumes and the data/card-objectstore bind directory. The new card store is port 8334; source photos/scans remain in the original store on 8333. Existing 45 PDFs were copied to the new store and originals retained. Do not prune volumes or regenerate this fixture just to resume.

## Changes completed before pausing

- Batched card claims/writes and bounded generation concurrency; immutable-photo cache.
- Frozen centre/sitting values on card jobs instead of reloading allocation snapshots for every card.
- Vector QR rendering and deterministic PDF bytes for the same version/issuance time.
- PDF object byte count, SHA-256 and acknowledged ETag recorded with ready state/outbox event.
- Dedicated card object storage on workspace drive to avoid exhausting the Docker drive.
- Durable retry-attempt history; backoff scheduled from failure update time.
- Schema bootstrap hashes tracked, so worker restarts skip already-applied DDL.
- Uninterested services acknowledge card-ready events without retaining redundant histories; publication retains them.

Verification already passed: build, 10 unit tests (including deterministic PDF retry), 20-card SIGKILL recovery, rendered QR decode, urgent-lane behaviour, durable retry checks and corrupt-photo isolation. Full-scale verification remains ongoing; no full-scale pass is claimed.

## Subsequent minimum-scope work

After full-scale card verification: run mandatory scenarios 1/2/4/7/10 together, add a unified reproducible scenario command, complete interface documentation and container-only setup/test tooling. Frontend, real role login, deployment and remaining assessment features are still unfinished.


The large generation run remains paused. New small scenario-4 tests use run-scoped workers and do not consume that backlog. Default Compose startup excludes card workers; they require an explicit service or cards profile.


## Staff portal completed (6 December 2026)

The plain React/Vite portal runs at http://localhost:8080. Staff accounts board, finance, scanner and expert use the local-only password Local-demo-2026!. Signed one-hour sessions and backend role checks cover the existing operations. See docs/portal.md for configuration, scope and production limitations. Candidate accounts and setup/upload editors remain pending.

Validation: backend TypeScript build and all 12 unit tests passed; the portal production Docker build passed; portal smoke verified four logins, wrong-password/tampered-token rejection, cross-service access restrictions, and fee creation/read. Browser verified finance sign-in and a real fee response. Desktop/mobile fee-state review returned ship after amount was formatted as INR. Card workers remained absent from running services. No bulk card work was resumed.

Next: candidate registration and own-record access, followed by setup/upload forms and the remaining assessment workflows.

## Candidate accounts completed (6 December 2026)

Added persistent candidate registration/sign-in with asynchronous salted scrypt passwords, server-generated UUID identity and one-hour signed sessions. Candidate routes derive ownership from the session and cannot accept another candidate ID. Candidates can create/list/pay/reconcile their own fees, list/download current active admit cards, and view released results with question marks and rank. Existing staff/operator routes remain protected. Existing fixture identities cannot be claimed by registration.

Validation: backend build and 13 unit tests passed, React production build passed, staff regression smoke passed. Two-account candidate smoke verifies duplicate username rejection, password failure, canonical username login, tampered sessions, denied staff operations, cross-account fee/card denial, settlement, actual PDF SHA, and before/after-release result ownership. Tiny test fixtures seed read models directly; they do not verify card/scoring pipeline generation. Browser verified account creation, fee creation, empty cards, unreleased message and released result. Browser download-event instrumentation stalled; API PDF bytes passed.

No bulk card workers were started. Next: examination application/profile workflow and staff setup/upload editors. Password recovery, email/phone verification, existing candidate identity linking and public deployment remain pending.

Candidate desktop/mobile finish review: ship. Documentation comparison confirmed the existing design tokens and components were preserved; no design-system changes.

## Profile and application phase completed (6 December 2026)

Plain board examination setup and candidate profile/photo, draft preferences/accessibility, review and final submission are implemented. Submission locks profile/application edits, creates one fee and emits an outbox event atomically. The exams worker joins submission and fee events in either order, projects card profiles, and supplies board-owned eligible snapshots to the allocation engine. No card workers start automatically.

Backend build, 15 unit tests, React production build and applications-smoke passed. The new smoke covers concurrent retries, ownership, deadlines, actual PNG validation/storage, immutable submission, payment ordering and a real allocated seat. Staff/candidate regression smokes pass. Browser verified board create, profile save retaining an API-seeded photo, draft and final submit, fee display. Native file selection remains untested in browser. Layout reviewer returned ship; design documentation updated for select/checkbox controls.

Remaining in this area: profile corrections, exam edits, centre-capacity UI and final cutoff/backlog protocol. Next phase: centre-capacity/allocation setup and staff upload forms. Large card generation remains paused.

## Centre capacity and upload phase (6 December 2026)

Centre capacities can be saved/imported, frozen with eligible applicants, and allocated through the plain portal. Added resumable PNG scan form and versioned answer-key file form with example files. Backend build and 15 unit tests pass. Capacity integration test proves role/resource/duplicate checks, two-candidate allocation and snapshot isolation after capacities are changed. Staff upload smoke proves interrupted/resumed multi-chunk PNG, duplicate hub/batch deduplication, conflicts and key versions. Browser manual capacity save/list passes; native file-picker automation hung and remains unverified.

Important operational changes: portal moved to localhost:8088 because 8080 conflicts with EnterpriseDB. Docker startup restarted old card containers unexpectedly; they were stopped and their runtime policies plus Compose were changed to restart:no. Latest paused run counts: 151360 ready, 748640 queued, no failed rows (previously 28900 ready). No artifact inventory was run; full-scale recovery remains unverified. The new card notifications left an outbox backlog; an indexed priority ordering now lets allocation/payment/scoring events bypass card readiness notifications. An actual allocation passed while that backlog existed.

Next: attendance/manual scan adjudication and remaining assessment workflows, followed by required ORM migrations/deployment/delivery. The final allocation cutoff/backlog protocol remains manual.

Staff-upload finish review returned ship with the native-file-selection verification limit. Documenter confirmed no new design tokens or patterns; existing design files were preserved. Current card containers verified restart policy no and running false.
