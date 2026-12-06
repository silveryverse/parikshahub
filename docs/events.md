# Event contract conventions (draft)

No events are implemented yet. Concrete schemas and routing tables will be added with each feature.

Every event envelope contains eventId, eventType, schemaVersion, occurredAt, correlationId, causationId, aggregateId, aggregateVersion and payload. Domain events are immutable. Sensitive fields are minimized.

Producers write state and outbox rows in one transaction. Dispatchers publish persistent messages with confirms. Consumers use a unique (consumerName, eventId) inbox constraint and acknowledge after committing. Out-of-order aggregate updates are parked or ignored according to explicit event-specific rules, never arrival time alone.

Retries use bounded exponential backoff and dead-letter queues with operator-visible failure reasons. Business validation failures are quarantined immediately. Replays rebuild projections without repeating external side effects. Additive optional fields remain compatible; incompatible shapes use a new schema version and an upcaster or parallel consumer.

Planned domains: payment settlement, allocation activation, card request/activation/revocation, sheet ingestion/review, key finalisation, scoring run progress/completion, normalisation readiness, result publication and delivery receipts.

## Implemented card events

AdmitCardReady v1: aggregateId=card UUID; payload {runId,candidateId,profileVersion}. Produced by card-worker or card-urgent-worker in the transaction setting the card ready. Retrying a crashed uncommitted job cannot produce a second committed readiness event for that card. Current generic consumers record it in history.

AdmitCardFailed v1: aggregateId=card UUID; payload {runId,candidateId,attempts,reason}. Produced transactionally on the third failed card-generation attempt, with a card_failures row. Events flow through the exams outbox to domain exchange routing key exams.bulk. Delivery is at least once; consumer inboxes deduplicate by event ID. Failure reasons are operator data; no candidate-facing raw diagnostic endpoint exists.

Card work itself currently uses the exams-owned PostgreSQL queue, split by priority, with SKIP LOCKED claims held through one generation transaction. Failed attempts schedule next_attempt_at (+1s, +2s), then move to failed state. This is an explicit current deviation from the eventual broker-fed worker design.

## Scan events

SheetIngested v1 and SheetReviewRequired v1 are produced by the scoring API on a completed scan upload. aggregateId is sheet UUID; payload {examId,sitting,candidateId,checksum,objectKey,reason}. reason is null for a valid PNG and a diagnostic for corrupt/unreadable file bytes. Both use the standard envelope and scoring.bulk outbox route. Manifest, chunk and complete retries cannot generate another committed ingestion transition for the same logical sheet. Current consumers record events; OMR response extraction, attendance checks and scoring handlers remain pending.

## Scoring events

ScoringRequested v1: aggregateId=scoring run UUID, payload {}. Produced transactionally when a frozen cohort/run is created by the scoring API. The scoring worker reads only its own service database, writes per-sheet marks and numeric normalisation, then commits inbox, output and ScoringCompleted together. Crash recovery currently retries the entire transaction; dead-letter handling for non-crash consumer failures follows the generic worker policy.

ScoringCompleted v1: aggregateId=run UUID; payload {examId,normalisationVersion}. Produced by the scoring worker after all cohort marks and normalisation commit. It does not authorise publication: final-key, attendance, expected-sheet and release-time gates are a separate pending workflow. Current generic consumers only record this event in history.

## Publication events

PublicationRequested v1 (publication -> scoring): aggregateId=publication UUID; payload {examId,runId}. Operator scheduling commits this event with a numbered attempt and release timestamp.

PublicationRejected v1 (scoring -> publication): same aggregateId; payload {runId,reason}. Rejected source runs never become ready.

PublicationSnapshotChunk v1 (scoring -> publication): payload {runId,index,rows}. Up to 500 rows contain candidateId, rawQuarters, wrong, normalised, rank, questionQuarters[150], sheetId, checksum, keyId, normalisationVersion. No DOB/photo is exported. This is private service data, not a public broker.

PublicationSnapshotManifest v1: payload {runId,count,hashes}. SHA-256 hashes cover canonical JSON of each indexed chunk. Publication stores chunks before/after manifests in either order, validates all hashes and unique candidate counts, then creates its read model atomically. Consumer inboxes deduplicate redelivery; conflicting chunks reject the attempt. The source export marker and all export outbox entries commit together.

PublicationPrepared v1 (publication -> generic consumers): payload {examId,revision,releaseAt}. It means the projection is ready, NOT that candidates may see it or notifications should be sent yet. Candidate visibility is evaluated against the release gate; a release/notification scheduler is pending. Projection preparation after its deadline is rejected. Normal per-service bulk topic routes, publisher confirms and inbox deduplication apply.

## Card job scope and event consumers

CARD_RUN_ID optionally restricts a card worker to one allocation run. The partial queue index includes run ID so a small test need not scan or consume unrelated backlog. Scenario-4 uses this facility for its own temporary fault/recovery workers. It does not restart global bulk workers.

AdmitCardReady is retained by publication for notification/read-model work. Applications, exams and scoring consumers acknowledge this event without storing redundant inbox/history copies because they have no handler or side effect for it. The exams outbox and card records remain authoritative. Other event types keep their existing inbox/history processing; infrastructure probes still fan out to all services.

## ApplicationSubmitted (v1)

Emitted in the applications transaction that freezes a submitted draft and creates its fee obligation. Aggregate ID is the application UUID; payload has candidateId, examId, closesAt, appliedAt (server submission milliseconds), three preferences, groundFloor, scribe and immutable profile (name, date_of_birth, photo_key, version). Retries do not emit again. Exams owns the eligible_applicants/card_profiles projections; FeeSettled may arrive first or later. Its existing inbox transaction deduplicates each event. Only submitted, settled-by-closing records enter an eligible snapshot. This event does not itself start allocation or card workers.
