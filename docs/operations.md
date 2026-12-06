# Operations: measured development state

## Deployment status

The platform currently runs locally under Docker Compose. There is no public deployment, production cost estimate or candidate login yet. Four APIs own separate PostgreSQL databases on one PostgreSQL container. Local credentials are shared for convenience and require service-specific roles before deployment. Redis caches immutable result bodies; authoritative release and revision eligibility are still checked in PostgreSQL on every request. Redis is capped at 256MiB with allkeys-lru eviction. A bounded 5,000-entry process cache accelerates repeated bodies. Both use five-minute expiry; no critical money/job state depends on these caches.

## Measurements

| Check | Observed result | Limits |
| --- | --- | --- |
| 900,000 allocation algorithm | 4.233s first run; 2.678s reversed-input rerun | In-memory benchmark |
| 900,000 allocation with upload and SIGKILL | 24.277s upload; 121.420s total | Synthetic capacity distribution, one host |
| 300,000 rescoring recovery | All marks verified after mid-write SIGKILL | Resumed during tuning; no clean throughput timing |
| Admit-card recovery | 20 cards, worker killed after object upload | 900,000-card generation unmeasured |
| Result lookup sample 1 | 1,000 reads, concurrency 25, 291 req/s, p95 158ms | Small warm fixture, scoring stopped |
| Result lookup sample 2 | 1,000 reads, concurrency 25, 284 req/s, p95 109ms, p99 853ms | Small warm fixture, scoring stopped |

## Capacity implications

Two million lookups/hour require about 556 requests/second on average, with unknown higher bursts. Subsequent 20-second hot-result baseline sweeps reached 865/858/606 req/s at concurrency 25/50/100. The three-second samples above were too short to describe sustained throughput. A 900,000-row synthetic read-model fixture, queried randomly for 30 seconds per stage with scoring stopped, reached 694/988/943 req/s at concurrency 25/50/100 with zero errors (p95 69/89/211ms). Throughput plateaued around 50 clients and latency rose at 100; do not raise concurrency blindly. These tests exceed the average demand locally but do not establish first-hour production or heterogeneous full-pipeline capacity. The before/after cache experiments used different fixture/system states, so no causal speedup is claimed. See performance.json for failed/interrupted samples as well as successful ones.

900,000 admit-card downloads over 48 hours average 5.2/second, but release bursts are unspecified. PDFs reside in S3; authenticated proxy downloads currently pass through the exams API. Signed short-lived downloads must still preserve revocation checks before adding direct object-store/CDN delivery.

900,000 notifications in 30 minutes need 500 confirmed deliveries/second. The SMS cap of 100/second alone requires 150 minutes. Delivery verification and another channel are required; notification simulators/workers are pending.

## Failure behaviour

Transactional outboxes protect state/event consistency; inboxes deduplicate events. Generic consumer errors go to dead-letter queues and do not yet have automatic delayed retries. Card queues have 1s/2s retry delays and terminal failure records after three attempts; a dedicated urgent worker is reserved. Allocation/scoring use whole-run transactions, so a crash recomputes work. This protects visibility but adds replay and long-transaction costs.

The publication projection serves without scoring processes. It still depends on the shared PostgreSQL instance; this is not database high availability. Results stay hidden until the database release gate; missed preparation deadlines reject publication. Local test-clock endpoints must be disabled in production. Correction/unsealing, attendance gates, notification release scheduling, department retries and projection rebuild tooling remain unfinished.

## Reproduction and cache limits

Use the README result-sweep commands. The sweep restores stopped scoring components and the injected clock. The load client records CPU use, percentiles, failures and timing anomalies; sweep output is saved after each stage so failed measurements remain visible. The wide fixture intentionally bypasses scoring/export and copies result payloads; it only tests read-model/authentication/release-gate scalability. Docker was configured with 8 CPUs and 3.724GiB memory in this experiment.

A hot cached concurrency-100 run experienced an unexplained 503-second stall and 100 request failures. A repeat passed at 897 req/s, zero failures. This outlier is retained, not treated as a valid steady-state capacity result. Production testing must include longer runs, distinct payloads, cache-cold/restart traffic, database availability, and actual deployment latency.

Redis is optional for correctness. Cache keys are revision-specific and store private candidate result payloads; no direct public Redis port is exposed. Every request authenticates and checks database release eligibility before reading a cached body. The warm-cache clock-rewind test and cold Redis-outage fallback test pass. PostgreSQL remains a single failure point and the gate query remains part of per-request work.

## Keeping paused card generation stopped

Card services use both the cards profile and restart:no. Existing local card containers have also had their restart policy changed to no. This prevents Docker Desktop from automatically restarting old replicas. Use explicit card commands only when the user resumes that work. After an unexpected Docker restart, inspect running service names; stop card-worker/card-urgent-worker if present. Portal default is now port 8088 to avoid EnterpriseDB on 8080. Non-card outbox messages dispatch ahead of AdmitCardReady so an existing PDF notification backlog cannot starve new interactive jobs.
