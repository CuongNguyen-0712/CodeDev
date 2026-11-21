-- =============================================================================
-- 20261120_034_blog_drafts.sql
--
-- Blog drafts, autosave, revisions, scheduling (docs/superpowers/specs/2026-11-20-blog-drafts-autosave-design.md):
--   community.post           + scheduled_at / archived_at, statuses scheduled + archived,
--                              empty title/body/tags allowed while status = 'draft'
--   community.post_draft     one working copy per post (editor reads and autosaves here)
--   community.post_revision  history snapshots of the working copy
-- Idempotent: safe to re-run.
-- =============================================================================

BEGIN;

ALTER TABLE community.post
    ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
    ADD COLUMN IF NOT EXISTS archived_at timestamptz;

ALTER TABLE community.post
    DROP CONSTRAINT IF EXISTS post_body_md_check,
    DROP CONSTRAINT IF EXISTS post_tags_check,
    DROP CONSTRAINT IF EXISTS post_status_check,
    DROP CONSTRAINT IF EXISTS post_status_values_check,
    DROP CONSTRAINT IF EXISTS post_body_len_check,
    DROP CONSTRAINT IF EXISTS post_tags_count_check,
    DROP CONSTRAINT IF EXISTS post_title_nonempty_check;

ALTER TABLE community.post
    ADD CONSTRAINT post_status_values_check
        CHECK (status IN ('draft', 'pending', 'published', 'rejected', 'hidden', 'scheduled', 'archived')),
    ADD CONSTRAINT post_body_len_check
        CHECK (char_length(body_md) <= 50000 AND (status = 'draft' OR char_length(body_md) >= 1)),
    ADD CONSTRAINT post_tags_count_check
        CHECK (cardinality(tags) <= 5 AND (status = 'draft' OR cardinality(tags) >= 1)),
    ADD CONSTRAINT post_title_nonempty_check
        CHECK (status = 'draft' OR char_length(title) >= 1);

CREATE INDEX IF NOT EXISTS idx_post_scheduled ON community.post (scheduled_at) WHERE status = 'scheduled';

CREATE TABLE IF NOT EXISTS community.post_draft (
    post_id bigint PRIMARY KEY REFERENCES community.post(id) ON DELETE CASCADE,
    title varchar(150) NOT NULL DEFAULT '',
    body_md text NOT NULL DEFAULT '' CHECK (char_length(body_md) <= 50000),
    tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 3),
    cover_asset_id bigint REFERENCES storage.assets(id) ON DELETE SET NULL,
    version int NOT NULL DEFAULT 1,
    committed_version int NOT NULL DEFAULT 0,
    saved_at timestamptz NOT NULL DEFAULT now(),
    last_revision_at timestamptz
);

CREATE TABLE IF NOT EXISTS community.post_revision (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    post_id bigint NOT NULL REFERENCES community.post(id) ON DELETE CASCADE,
    draft_version int NOT NULL,
    reason varchar(10) NOT NULL CHECK (reason IN ('manual', 'commit', 'restore', 'periodic')),
    title varchar(150) NOT NULL DEFAULT '',
    body_md text NOT NULL DEFAULT '' CHECK (char_length(body_md) <= 50000),
    tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 3),
    cover_asset_id bigint REFERENCES storage.assets(id) ON DELETE SET NULL,
    created_by bigint REFERENCES identity.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_post_revision_post ON community.post_revision (post_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_post_draft_cover ON community.post_draft (cover_asset_id);
CREATE INDEX IF NOT EXISTS idx_post_revision_cover ON community.post_revision (cover_asset_id);

-- Existing posts: the working copy starts equal to the live content.
INSERT INTO community.post_draft (post_id, title, body_md, tags, cover_asset_id, version, committed_version)
SELECT id, title, body_md, tags[1:3], cover_asset_id, 1, 1
FROM community.post
WHERE deleted_at IS NULL
ON CONFLICT (post_id) DO NOTHING;

COMMIT;
