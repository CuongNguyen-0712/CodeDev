-- =============================================================================
-- 20261203_038_user_deleted_at.sql
--
-- Owner-requested account deletion (audit B5-1) anonymizes the user row in place, so orders, ledgers
-- and audit rows keep their foreign keys. deleted_at marks such a tombstone; NULL for every live account.
-- =============================================================================

BEGIN;

ALTER TABLE identity.users ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

COMMIT;
