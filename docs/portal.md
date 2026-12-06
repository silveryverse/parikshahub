# Local staff portal

Open http://localhost:8080 after running docker compose up --build -d.

Local usernames: board, finance, scanner, expert. Password: Local-demo-2026!
Demo sign-in requires ENABLE_DEMO_LOGIN=true and is disabled when NODE_ENV=production.
The board account administers all services. Finance handles fees, scanners inspect upload/review status, and experts run scoring. APIs enforce these roles independently of menus.

Sessions expire after one hour, are kept only in React memory and are cleared on sign-out or reload. Sign-out clears this browser's credential; already copied tokens remain valid until expiry. All services must share a strong SESSION_SECRET for deployment. Configure STAFF_ACCOUNTS as a JSON array of username, role, salt and passwordHash. Generate each entry with tools/staff-account.mjs using STAFF_PASSWORD in the environment; passwords use scrypt. Do not deploy local compose defaults as production configuration. The legacy DEMO_TOKEN is accepted only outside production to keep the assessment scenarios runnable.

The portal has real fee create/read/pay/reconcile forms, allocation start/status/assignments, card status/failures/verification, scan review/status, scoring start/status/marks and publication scheduling/status. Existing snapshot/key IDs are needed; setup/upload editors and candidate registration/sign-in remain future phases. The large card workers remain stopped.

Validation: npm run build, npm test, npm run build --prefix web, node tools/portal-smoke.mjs. The smoke creates one reusable synthetic fee obligation and checks four role logins, wrong password, tampering, and cross-role API denials.
