CREATE TABLE IF NOT EXISTS centre_capacities (
 exam_id text NOT NULL,capacity_id text NOT NULL,body jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(exam_id,capacity_id)
);
CREATE TABLE IF NOT EXISTS examination_catalog (
 id text PRIMARY KEY, title text NOT NULL, opens_at timestamptz NOT NULL, closes_at timestamptz NOT NULL,
 districts jsonb NOT NULL, CHECK(closes_at>opens_at)
);
CREATE TABLE IF NOT EXISTS candidate_profiles (
 candidate_id uuid PRIMARY KEY, name text NOT NULL, date_of_birth date NOT NULL,
 photo_key text NOT NULL, version integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS exam_applications (
 id uuid PRIMARY KEY, candidate_id uuid NOT NULL, exam_id text NOT NULL REFERENCES examination_catalog(id),
 preferences jsonb NOT NULL, ground_floor boolean NOT NULL, scribe boolean NOT NULL,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted')),
 profile_snapshot jsonb, submitted_at timestamptz, UNIQUE(candidate_id,exam_id)
);
CREATE TABLE IF NOT EXISTS eligible_applicants (
 exam_id text NOT NULL,candidate_id text NOT NULL, submitted jsonb, paid boolean NOT NULL DEFAULT false, paid_at timestamptz,
 PRIMARY KEY(exam_id,candidate_id)
);
CREATE TABLE IF NOT EXISTS candidate_accounts (
 id uuid PRIMARY KEY, username text UNIQUE NOT NULL, name text NOT NULL,
 salt text NOT NULL, password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS outbox (
 id uuid PRIMARY KEY, body jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz
);
CREATE TABLE IF NOT EXISTS inbox (
 consumer text NOT NULL, event_id uuid NOT NULL, processed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(consumer,event_id)
);
CREATE TABLE IF NOT EXISTS event_history (
 event_id uuid PRIMARY KEY, body jsonb NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS projection (
 aggregate_id text PRIMARY KEY, last_event jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS outbox_pending ON outbox(created_at) WHERE published_at IS NULL;
CREATE TABLE IF NOT EXISTS fee_obligations (
 id uuid PRIMARY KEY, candidate_id text NOT NULL, exam_id text NOT NULL,
 amount integer NOT NULL CHECK(amount IN (0,50000)), status text NOT NULL CHECK(status IN ('pending','paid','waived')),
 UNIQUE(candidate_id,exam_id)
);
CREATE TABLE IF NOT EXISTS gateway_charges (
 obligation_id uuid PRIMARY KEY REFERENCES fee_obligations(id), transaction_id uuid UNIQUE NOT NULL,
 amount integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS allocation_snapshots (
 id uuid PRIMARY KEY, exam_id text NOT NULL, input jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS allocation_runs (
 id uuid PRIMARY KEY, snapshot_id uuid NOT NULL REFERENCES allocation_snapshots(id), status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','complete','failed')),
 digest text, result jsonb, error text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(snapshot_id)
);
CREATE TABLE IF NOT EXISTS active_allocations (
 exam_id text PRIMARY KEY, run_id uuid NOT NULL REFERENCES allocation_runs(id)
);
ALTER TABLE allocation_snapshots ADD COLUMN IF NOT EXISTS sealed boolean NOT NULL DEFAULT true;
ALTER TABLE allocation_snapshots ADD COLUMN IF NOT EXISTS expected_applicants integer;
CREATE TABLE IF NOT EXISTS allocation_chunks (
 snapshot_id uuid NOT NULL REFERENCES allocation_snapshots(id), chunk_index integer NOT NULL CHECK(chunk_index>=0),
 body jsonb NOT NULL, digest text NOT NULL, PRIMARY KEY(snapshot_id,chunk_index)
);
CREATE TABLE IF NOT EXISTS allocation_assignments (
 run_id uuid NOT NULL REFERENCES allocation_runs(id), candidate_id text NOT NULL, capacity_id text NOT NULL,
 ground_floor boolean NOT NULL, scribe boolean NOT NULL, preference integer NOT NULL CHECK(preference BETWEEN 1 AND 3),
 PRIMARY KEY(run_id,candidate_id)
);
CREATE TABLE IF NOT EXISTS card_profiles (
 candidate_id text PRIMARY KEY, name text NOT NULL, photo bytea NOT NULL, version integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS admit_cards (
 id uuid PRIMARY KEY, run_id uuid NOT NULL REFERENCES allocation_runs(id), candidate_id text NOT NULL,
 profile_version integer NOT NULL, status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','ready','failed','revoked')),
 object_key text, attempts integer NOT NULL DEFAULT 0, error text, priority integer NOT NULL DEFAULT 0,
 UNIQUE(run_id,candidate_id,profile_version)
);
CREATE INDEX IF NOT EXISTS cards_pending ON admit_cards(priority DESC,id) WHERE status='queued';
ALTER TABLE card_profiles ADD COLUMN IF NOT EXISTS photo_key text;
ALTER TABLE card_profiles ALTER COLUMN photo DROP NOT NULL;
ALTER TABLE admit_cards ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE IF NOT EXISTS card_failures (
 card_id uuid PRIMARY KEY REFERENCES admit_cards(id), reason text NOT NULL, failed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS scan_batches (
 id uuid PRIMARY KEY, external_id text UNIQUE NOT NULL, manifest_hash text NOT NULL, manifest jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS scan_batch_hubs (
 batch_id uuid NOT NULL REFERENCES scan_batches(id),hub_id text NOT NULL, PRIMARY KEY(batch_id,hub_id)
);
CREATE TABLE IF NOT EXISTS answer_sheets (
 id uuid PRIMARY KEY,exam_id text NOT NULL,sitting text NOT NULL,candidate_id text NOT NULL,
 checksum text NOT NULL,expected_bytes integer NOT NULL,expected_chunks integer NOT NULL,
 status text NOT NULL DEFAULT 'uploading' CHECK(status IN ('uploading','ingested','review_corrupt')),
 object_key text,error text, UNIQUE(exam_id,sitting,candidate_id)
);
CREATE TABLE IF NOT EXISTS scan_batch_sheets (
 batch_id uuid NOT NULL REFERENCES scan_batches(id),sheet_id uuid NOT NULL REFERENCES answer_sheets(id),PRIMARY KEY(batch_id,sheet_id)
);
CREATE TABLE IF NOT EXISTS sheet_chunks (
 sheet_id uuid NOT NULL REFERENCES answer_sheets(id),chunk_index integer NOT NULL,checksum text NOT NULL,object_key text NOT NULL,bytes integer NOT NULL,
 PRIMARY KEY(sheet_id,chunk_index)
);
CREATE TABLE IF NOT EXISTS sheet_answers (
 sheet_id uuid PRIMARY KEY REFERENCES answer_sheets(id),responses jsonb NOT NULL,method text NOT NULL, image_checksum text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS extraction_reviews (
 sheet_id uuid PRIMARY KEY REFERENCES answer_sheets(id),reason text NOT NULL
);
CREATE TABLE IF NOT EXISTS answer_keys (
 id uuid PRIMARY KEY,exam_id text NOT NULL,sitting text NOT NULL,version integer NOT NULL,questions jsonb NOT NULL,final boolean NOT NULL,reason text NOT NULL,
 UNIQUE(exam_id,sitting,version)
);
CREATE TABLE IF NOT EXISTS scoring_runs (
 id uuid PRIMARY KEY,exam_id text NOT NULL,key_ids jsonb NOT NULL,expected_sheets integer NOT NULL,status text NOT NULL DEFAULT 'queued',error text,normalisation_version text NOT NULL DEFAULT 'population-numeric-v1'
);
CREATE TABLE IF NOT EXISTS scoring_cohort (
 run_id uuid NOT NULL REFERENCES scoring_runs(id),sheet_id uuid NOT NULL REFERENCES sheet_answers(sheet_id),key_id uuid NOT NULL REFERENCES answer_keys(id),PRIMARY KEY(run_id,sheet_id)
);
CREATE TABLE IF NOT EXISTS sheet_marks (
 run_id uuid NOT NULL REFERENCES scoring_runs(id),sheet_id uuid NOT NULL REFERENCES sheet_answers(sheet_id),key_id uuid NOT NULL REFERENCES answer_keys(id),raw_quarters integer NOT NULL,wrong integer NOT NULL,details jsonb NOT NULL,normalised numeric(12,2),PRIMARY KEY(run_id,sheet_id)
);
CREATE INDEX IF NOT EXISTS sheets_exam_sitting ON answer_sheets(exam_id,sitting);
CREATE TABLE IF NOT EXISTS candidate_birth_dates (
 exam_id text NOT NULL,candidate_id text NOT NULL,date_of_birth date NOT NULL,PRIMARY KEY(exam_id,candidate_id)
);
CREATE TABLE IF NOT EXISTS result_publications (
 id uuid PRIMARY KEY,exam_id text NOT NULL,run_id uuid NOT NULL,revision integer NOT NULL,reason text NOT NULL,release_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'preparing' CHECK(status IN ('preparing','ready','rejected')),error text,
 manifest jsonb,UNIQUE(exam_id,revision)
);
CREATE TABLE IF NOT EXISTS publication_chunks (
 publication_id uuid NOT NULL REFERENCES result_publications(id),chunk_index integer NOT NULL,body jsonb NOT NULL,checksum text NOT NULL,PRIMARY KEY(publication_id,chunk_index)
);
CREATE TABLE IF NOT EXISTS result_rows (
 publication_id uuid NOT NULL REFERENCES result_publications(id),candidate_id text NOT NULL,body jsonb NOT NULL,PRIMARY KEY(publication_id,candidate_id)
);
CREATE TABLE IF NOT EXISTS publication_exports (
 publication_id uuid PRIMARY KEY,run_id uuid NOT NULL REFERENCES scoring_runs(id)
);
CREATE TABLE IF NOT EXISTS publication_clock (
 id integer PRIMARY KEY CHECK(id=1),override_time timestamptz
);
INSERT INTO publication_clock(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS scoring_exam_seals (
 exam_id text PRIMARY KEY,sealed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS allocation_capacity_details (
 run_id uuid NOT NULL REFERENCES allocation_runs(id),capacity_id text NOT NULL,centre text NOT NULL,sitting text NOT NULL,
 PRIMARY KEY(run_id,capacity_id)
);
INSERT INTO allocation_capacity_details(run_id,capacity_id,centre,sitting)
 SELECT r.id,c.id,c.centre,c.sitting FROM allocation_runs r JOIN allocation_snapshots s ON s.id=r.snapshot_id
 CROSS JOIN LATERAL jsonb_to_recordset(s.input->'capacities') AS c(id text,centre text,sitting text)
 WHERE r.status='complete' ON CONFLICT DO NOTHING;
ALTER TABLE admit_cards ADD COLUMN IF NOT EXISTS centre text;
ALTER TABLE admit_cards ADD COLUMN IF NOT EXISTS sitting text;
ALTER TABLE admit_cards ADD COLUMN IF NOT EXISTS object_bytes integer;
ALTER TABLE admit_cards ADD COLUMN IF NOT EXISTS object_etag text;
ALTER TABLE admit_cards ADD COLUMN IF NOT EXISTS object_sha256 text;
UPDATE admit_cards c SET centre=d.centre,sitting=d.sitting
 FROM allocation_assignments x JOIN allocation_capacity_details d ON d.run_id=x.run_id AND d.capacity_id=x.capacity_id
 WHERE c.run_id=x.run_id AND c.candidate_id=x.candidate_id AND c.centre IS NULL;
CREATE INDEX IF NOT EXISTS cards_due_queue ON admit_cards(priority DESC,next_attempt_at,id) WHERE status='queued';
CREATE INDEX IF NOT EXISTS cards_ready_run ON admit_cards(run_id,id) WHERE status='ready';
CREATE TABLE IF NOT EXISTS card_retry_history (
 card_id uuid NOT NULL REFERENCES admit_cards(id),attempt integer NOT NULL,failed_at timestamptz NOT NULL,
 next_attempt_at timestamptz,terminal boolean NOT NULL,error text NOT NULL,PRIMARY KEY(card_id,attempt)
);
ALTER TABLE admit_cards ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS cards_run_due_queue ON admit_cards(run_id,priority DESC,next_attempt_at,id) WHERE status='queued';
