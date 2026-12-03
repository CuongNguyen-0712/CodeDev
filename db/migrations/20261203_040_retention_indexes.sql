-- =============================================================================
-- 20261203_040_retention_indexes.sql
--
-- Retention jobs (audit B5-3, B5-4), run by services/retention.service.js:
--   - identity.audit_log.ip_address is set to NULL after 180 days. The append-only trigger gets one more
--     exception: an UPDATE that only turns ip_address into NULL. Everything else stays refused.
--   - ops.dead_letters and dead identity.auth_outbox rows are deleted after 30 days.
-- Partial / plain indexes on the timestamp each job filters by, so a batch never scans the table.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION identity.audit_log_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    -- actor_id is nulled by ON DELETE SET NULL when the admin account is deleted; nothing else may change.
    IF TG_OP = 'UPDATE' AND NEW.actor_id IS NULL AND OLD.actor_id IS NOT NULL
       AND (NEW.action, NEW.target_type, NEW.target_id, NEW.created_at) = (OLD.action, OLD.target_type, OLD.target_id, OLD.created_at) THEN
        RETURN NEW;
    END IF;
    -- Retention: the IP address may be cleared (never changed to another value) once it is old enough.
    IF TG_OP = 'UPDATE' AND NEW.ip_address IS NULL AND OLD.ip_address IS NOT NULL
       AND OLD.created_at < now() - interval '180 days'
       AND NEW.actor_id IS NOT DISTINCT FROM OLD.actor_id
       AND NEW.reason IS NOT DISTINCT FROM OLD.reason
       AND NEW.before IS NOT DISTINCT FROM OLD.before
       AND NEW.after IS NOT DISTINCT FROM OLD.after
       AND (NEW.id, NEW.action, NEW.target_type, NEW.target_id, NEW.created_at) = (OLD.id, OLD.action, OLD.target_type, OLD.target_id, OLD.created_at) THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'CD400', MESSAGE = 'Audit log entries are append-only';
END;
$$;

CREATE INDEX IF NOT EXISTS idx_audit_log_ip_age ON identity.audit_log (created_at) WHERE ip_address IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_dead_letters_created ON ops.dead_letters (created_at);
CREATE INDEX IF NOT EXISTS idx_auth_outbox_dead ON identity.auth_outbox (dead_at) WHERE dead_at IS NOT NULL;

COMMIT;
