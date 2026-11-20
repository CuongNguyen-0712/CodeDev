-- =============================================================================
-- 20261119_032_multilingual_foundation.sql
--
-- Translated course content (docs/superpowers/specs/2026-11-19-multilingual-design.md 6.3).
--  1. catalog.course_translations carries the publish status for the whole
--     course (its module / lesson rows are served only when it is 'published').
--  2. module / lesson / category translations: one row per (entity, locale).
--     Text columns are nullable so each field falls back to English alone.
--  3. unaccent lets localized course search match without diacritics.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS catalog.course_translations (
    course_id     bigint      NOT NULL REFERENCES catalog.course(id) ON DELETE CASCADE,
    locale        varchar(10) NOT NULL CHECK (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$' AND locale <> 'en'),
    title         text,
    concept       text,
    description   text,
    status        varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    source_hash   varchar(64) NOT NULL,
    translated_by bigint REFERENCES identity.users(id) ON DELETE SET NULL,
    updated_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (course_id, locale)
);

CREATE TABLE IF NOT EXISTS course.module_translations (
    module_id   bigint      NOT NULL REFERENCES course.module(id) ON DELETE CASCADE,
    locale      varchar(10) NOT NULL CHECK (locale <> 'en'),
    title       text,
    source_hash varchar(64) NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (module_id, locale)
);

CREATE TABLE IF NOT EXISTS course.lesson_translations (
    lesson_id      bigint      NOT NULL REFERENCES course.lesson(id) ON DELETE CASCADE,
    locale         varchar(10) NOT NULL CHECK (locale <> 'en'),
    title          text,
    content_source text,
    source_hash    varchar(64) NOT NULL,
    updated_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (lesson_id, locale)
);

CREATE TABLE IF NOT EXISTS catalog.category_translations (
    category_id integer     NOT NULL REFERENCES catalog.category(id) ON DELETE CASCADE,
    locale      varchar(10) NOT NULL CHECK (locale <> 'en'),
    name        text,
    description text,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (category_id, locale)
);

CREATE EXTENSION IF NOT EXISTS unaccent;

COMMIT;
