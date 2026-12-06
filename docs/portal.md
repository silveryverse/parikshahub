# Local staff portal

Open http://localhost:8088 after running docker compose up --build -d.

Local usernames: board, finance, scanner, expert. Password: Local-demo-2026!
Demo sign-in requires ENABLE_DEMO_LOGIN=true and is disabled when NODE_ENV=production.
The board account administers all services. Finance handles fees, scanners inspect upload/review status, and experts run scoring. APIs enforce these roles independently of menus.

Sessions expire after one hour, are kept only in React memory and are cleared on sign-out or reload. Sign-out clears this browser's credential; already copied tokens remain valid until expiry. All services must share a strong SESSION_SECRET for deployment. Configure STAFF_ACCOUNTS as a JSON array of username, role, salt and passwordHash. Generate each entry with tools/staff-account.mjs using STAFF_PASSWORD in the environment; passwords use scrypt. Do not deploy local compose defaults as production configuration. The legacy DEMO_TOKEN is accepted only outside production to keep the assessment scenarios runnable.

The portal has real fee create/read/pay/reconcile forms, allocation start/status/assignments, card status/failures/verification, scan review/status, scoring start/status/marks and publication scheduling/status. Existing snapshot/key IDs are needed; setup/upload editors remain a future phase. Candidate services are described below. The large card workers remain stopped.

Validation: npm run build, npm test, npm run build --prefix web, node tools/portal-smoke.mjs. The smoke creates one reusable synthetic fee obligation and checks four role logins, wrong password, tampering, and cross-role API denials.

## Candidate accounts

The portal opens on candidate sign-in. Select Register a new candidate account to create an account with a unique case-insensitive username, full name and 12–128 character password. Passwords are salted and hashed with asynchronous scrypt. Account IDs are generated server-side; registration cannot claim an existing staff-created candidate ID. Sessions expire after one hour and are kept only in React memory. Password recovery and verified email/phone are not implemented.

Candidate APIs: applications /api/auth/candidates/register and /login; /api/candidate/fees (GET/POST) plus /:id/pay and /:id/reconcile; exams /api/candidate/cards and /:id/download; publication /api/candidate/result-access with only examId. Record queries bind candidate ID from the signed session. Cross-account fee/card requests return 404. Candidates cannot use staff APIs or issue result scopes for another candidate. Released result pages show marks, rank and question-wise marks.

Registration creates an account. Candidates can now save their profile/photo, choose a board-created examination and submit an application. The candidate fee UI uses obligations created during submission. Corrections after submission and existing-identity linking remain pending. Existing operator fixtures are not automatically attached to new accounts.

Candidate verification: npm run build; npm test; node tools/candidate-smoke.mjs. The smoke uses two synthetic accounts and tiny explicitly seeded read-model fixtures to test fee settlement, real PDF download, ownership denials and result release gates. These fixtures bypass card/scoring processing and do not claim pipeline verification. No card workers are started.

## Examination application workflow

Board staff create examinations under Examination setup: unique ID, title, opening/closing times and at least three districts. Candidate profile forms collect admit-card name (ASCII English characters, matching the current PDF renderer), date of birth and a PNG photo up to 300 KB and 1200 × 1200 pixels. The server validates actual PNG bytes/CRC and stores photos in S3. Existing photos can be retained when editing.

Candidates save one draft per examination with three distinct listed districts and ground-floor/scribe requirements. Drafts may be edited while the database application window is open. Final submission locks candidate profile edits and the application, freezes the profile, creates one fee obligation and emits ApplicationSubmitted atomically. Concurrent/retried submissions return the same application without another event. Corrections, withdrawals and examination-setting edits are not implemented.

The exams consumer joins ApplicationSubmitted with FeeSettled in either arrival order and creates its owned card-profile and applicant projections. Allocation eligibility requires both submission and fee settlement by the frozen examination closing time. A late reconciliation is currently considered late settlement; the simulator does not provide an authoritative original payment timestamp. Qualification/document eligibility rules are not modeled.

Board APIs GET /api/allocation/eligible/:examId (first 2000 records) and POST /api/allocation/eligible-snapshots with examId and capacities turn projected eligible records into an explicit allocation snapshot. This is a point-in-time snapshot, not a final cutoff/queue-drain protocol; board staff must wait for the closing time and event backlog before a final allocation. Centre-capacity editing, bulk capacity import and snapshot/run controls are now available under Centre capacities. Card generation is not started automatically.

Validation: 15 unit tests passed; tools/applications-smoke.mjs verifies real profiles/photos, cross-account denials, closed windows, listed/distinct preferences, five concurrent submissions, frozen data, fee settlement and allocation through events. The reversed payment-before-submission ordering also passed. Existing staff and candidate smoke checks passed. Browser verified board creation, existing-photo profile save, draft preferences/accessibility, final submit and fee display; file-picker selection itself was not exercised. Desktop/mobile review returned ship.

## Centre capacities and staff uploads

Portal address is now http://localhost:8088 (PORTAL_PORT can override it). Port 8080 conflicts with a separately installed EnterpriseDB web server on this machine.

Board staff save one capacity per centre/sitting ID or import a JSON array under 900 KB. Ground-floor and scribe resources cannot exceed seats; duplicate IDs in one batch are rejected. Saved capacities can be refreshed. An explicit snapshot freezes current capacities and projected eligible applicants in one repeatable-read transaction. Subsequent edits do not change the snapshot. Start/retry allocation from its returned snapshot ID, then refresh run status. The backend permits one active plan per examination; corrections/reallocation require a later workflow. Cutoff/backlog readiness is still a manual operator responsibility.

Scanning staff upload one PNG (up to 16 MB) per batch through the portal. It calculates whole-file and 256 KiB chunk hashes, reads received chunks and sends only missing matching chunks. Reuse the same batch ID, identity and file to resume. Signed scanner access, duplicate hubs/batches and conflict rejection pass live API tests. Expert staff upload an ordered JSON array of 150 accepted/dropped question entries; new versions remain immutable and rescoring is explicit. Public example capacity and key files are linked in the forms; all-A key contents are clearly illustrative.

Native browser file selection could not be verified because the automation filechooser API hung despite a five-second timeout; it was not retried. Backend upload/resume/version flows pass. Manual capacity save/list was verified in-browser. All six desktop/mobile form captures were inspected.

A cold Docker restart exposed a bulk notification backlog. Outbox dispatch now prioritizes non-AdmitCardReady events through an indexed ordering, keeping transactional publish-confirm/mark semantics. SQL files are applied in sorted order with the existing per-file hash/advisory lock. This is still custom SQL migration tooling, not the mandated ORM migration setup.
