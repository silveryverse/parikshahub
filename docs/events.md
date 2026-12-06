# Event and queue catalogue

## Envelope and delivery

Every implemented domain event uses `{eventId,eventType,schemaVersion,occurredAt,correlationId,causationId,aggregateId,aggregateVersion,payload}`. IDs/correlation are UUIDs, occurredAt is ISO time, causationId is nullable, schemaVersion is currently exactly 1 and aggregateVersion is currently 1. This is not a claim of complete aggregate sequence/version handling. Causation/correlation propagation is present in some workflows, not universal.

Producers commit domain state and outbox together. Dispatchers publish persistent messages through a confirm channel, wait for confirms, then mark the row published in the same database transaction. A crash after publication but before marking can redeliver. Consumers insert `(consumer,event_id)` inbox and domain changes in one transaction, then acknowledge. A crash before commit leaves the message unacknowledged and its changes rolled back.

The durable `domain` topic exchange routes `<producer-service>.bulk`. Each service's `<service>.bulk` queue binds `*.bulk`; urgent queues bind `*.urgent`. All eight service queues have durable `<queue>.dead` queues through durable direct exchange `dead`. Default consumer prefetch is 10. Normal workers currently consume bulk queues; the RabbitMQ urgent queues are reserved and have no default consumer. Card urgency is implemented separately below.

Malformed envelopes and non-crash handler failures are negatively acknowledged to DLQ. There is no automatic DLQ redrive. Outbox errors retry the retained rows on its 500ms polling loop. Card retries use their own 1s/2s backoff and terminal state. Incompatible event schema versions are rejected, not upcast; side-by-side v2 migration is unfinished.

## Implemented events (v1)

| Event | Producer / aggregate | Payload | Domain consumer |
| --- | --- | --- | --- |
| FeeSettled | Applications / fee UUID | candidateId, examId, amount, transactionId | Exams joins payment with application submission in either order. |
| ApplicationSubmitted | Applications / application UUID | candidateId, examId, closesAt, appliedAt, preferences[3], groundFloor, scribe, profile{name,date_of_birth,photo_key,version} | Exams projects eligible applicant and immutable card profile. |
| AllocationRequested | Exams / run UUID | snapshotId | Exams worker creates one complete deterministic plan; an existing complete run is idempotent. |
| AllocationActivated | Exams / run UUID | examId, snapshotId, digest, candidates | Recorded domain history; no automatic card enqueue is claimed. |
| AdmitCardReady | Exams card worker / card UUID | runId, candidateId, profileVersion | Publication retains notification/read-model history. Other services acknowledge without redundant inbox/history because they have no side effect. |
| AdmitCardFailed | Exams card worker / card UUID | runId, candidateId, attempts, reason | Retained operator failure history; outbound human notification is unfinished. |
| SheetIngested | Scoring API / sheet UUID | examId, sitting, candidateId, checksum, objectKey, reason:null | Scoring worker extracts the synthetic fixed-grid image into immutable responses, or creates an extraction review. |
| SheetReviewRequired | Scoring API / sheet UUID | examId, sitting, candidateId, checksum, objectKey, reason | Corrupt evidence remains quarantined; human adjudication is unfinished. |
| ScoringRequested | Scoring API / run UUID | {} | Scoring worker reads the owned frozen cohort/key versions, scores and recomputes population normalisation atomically. |
| ScoringCompleted | Scoring worker / run UUID | examId, normalisationVersion | Retained history. This does not authorize publication by itself. |
| PublicationRequested | Publication API / publication UUID | examId, runId | Scoring validates final/latest key and complete cohort, seals source exam, then exports snapshot events. |
| PublicationRejected | Scoring / publication UUID | runId, reason | Publication rejects that preparation attempt. |
| PublicationSnapshotChunk | Scoring / publication UUID | runId, index, rows (up to 500) | Publication retains indexed chunks, tolerating manifest/chunk reordering. |
| PublicationSnapshotManifest | Scoring / publication UUID | runId, count, hashes | Publication validates chunk SHA hashes, completeness and unique candidates; creates immutable read rows and ready state atomically before deadline. |
| PublicationPrepared | Publication / publication UUID | examId, revision, releaseAt | Retained history. Ready does not mean released: every candidate lookup still checks the database release clock. |

Snapshot rows contain candidateId, rawQuarters, wrong, normalised, rank, questionQuarters[150], sheetId, checksum, keyId and normalisationVersion. DOB/photo is not exported. The broker is private service infrastructure, not a public candidate interface. `InfrastructureProbe` is a test-only event used for fanout/inbox/recovery assertions.

## Card work queue and priorities

Card jobs are exams-owned `admit_cards` records, claimed using `FOR UPDATE SKIP LOCKED` while the generation transaction is active. Bulk workers select priority 0; the separately scalable urgent worker selects priority >0. `CARD_RUN_ID` optionally restricts either worker to one allocation run. Temporary fault-test workers always use that scope.

PDF keys are `<allocation-run>/<card-id>.pdf`. Upload precedes the ready metadata/event commit. A killed uncommitted worker leaves the job queued; retry overwrites the same deterministic key instead of activating duplicate versions. Object byte count, ETag and SHA-256 are retained. Public QR checks require ready status, current profile version and active allocation.

Card errors record attempt history and next_attempt_at. Attempts 1 and 2 delay by 1 and 2 seconds; attempt 3 commits failed state, failure row and AdmitCardFailed. An administrator must resolve terminal failures rather than the runner hiding them. Ordinary service event handlers ignore card-ready events without side effects except publication history. The exams outbox dispatch index prioritizes non-card-ready events ahead of a large ready-notification backlog while retaining every card event durably.

## Known interface limits

- Key upload does not automatically start rescoring. The operator creates a run with the intended version IDs; the scenario runner automates that HTTP sequence.
- Publication preparation/export is event-driven, but post-publication correction/unsealing is not implemented.
- Result notifications, SMS/WhatsApp delivery receipts, department endpoints and signed department notifications are not implemented. No verification signature contract for an absent department API is claimed.
- Final attendance-aware cohort decisions and exact merit rebuild from history remain unfinished. The implemented projection history is not proof of full rebuild capability.
