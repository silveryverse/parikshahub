CREATE INDEX IF NOT EXISTS outbox_dispatch_priority ON outbox
 ((CASE WHEN body->>'eventType'='AdmitCardReady' THEN 1 ELSE 0 END),created_at,id)
 WHERE published_at IS NULL;
