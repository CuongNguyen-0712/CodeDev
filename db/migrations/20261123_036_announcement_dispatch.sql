BEGIN;
ALTER TABLE ops.announcement DROP CONSTRAINT announcement_status_check,
    ADD CONSTRAINT announcement_status_check CHECK (status IN ('queued','scheduled','sending','sent','cancelled','retracted')),
    ADD COLUMN dispatch_attempts integer NOT NULL DEFAULT 0,
    ADD COLUMN last_attempt_at timestamptz,
    ADD COLUMN next_retry_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN dispatch_error text,
    ADD COLUMN event_id text,
    ADD COLUMN started_at timestamptz;

UPDATE ops.announcement a SET status = 'queued'
WHERE a.status = 'scheduled' AND EXISTS (
    SELECT 1 FROM identity.audit_log l WHERE l.target_type = 'announcement'
      AND l.target_id = a.id::text AND l.action = 'announcement.send'
);
CREATE INDEX idx_announcement_dispatch_retry ON ops.announcement(next_retry_at)
    WHERE status IN ('queued','scheduled','sending');
COMMIT;
