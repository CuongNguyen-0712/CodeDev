-- =============================================================================
-- 20261120_033_blog_majors.sql
--
-- Blog tags become a fixed list of 12 majors (lib/blog/majors.mjs):
--   frontend, backend, mobile, devops, cloud, database, ai-ml, data, security,
--   testing, algorithms, career.
-- Every post's free tags are mapped to majors through the table below, in the
-- post's own tag order (the first tag is the post's main topic), deduplicated
-- and capped at 3. Tags with no mapping are dropped. A post left with no major
-- gets 'frontend' (see the fallback below), because tags may not be empty
-- (CHECK cardinality(tags) BETWEEN 1 AND 5 from 021).
--
-- Idempotent: each major maps to itself, so a second run changes no row
-- (only rows whose tags actually differ are updated). Safe on production: one
-- UPDATE of community.post; updated_at is left alone (not an author edit).
-- The allowed list is enforced by the app (lib/validation/blog.js), not by a
-- CHECK, so the list can change in code without a schema migration.
-- =============================================================================

BEGIN;

WITH tag_major (tag, major) AS (
    VALUES
        -- the majors themselves
        ('frontend', 'frontend'), ('backend', 'backend'), ('mobile', 'mobile'), ('devops', 'devops'),
        ('cloud', 'cloud'), ('database', 'database'), ('ai-ml', 'ai-ml'), ('data', 'data'),
        ('security', 'security'), ('testing', 'testing'), ('algorithms', 'algorithms'), ('career', 'career'),
        -- frontend
        ('react', 'frontend'), ('react-hooks', 'frontend'), ('nextjs', 'frontend'), ('next-js', 'frontend'),
        ('css', 'frontend'), ('html', 'frontend'), ('javascript', 'frontend'), ('js', 'frontend'),
        ('typescript', 'frontend'), ('ts', 'frontend'), ('vue', 'frontend'), ('angular', 'frontend'),
        ('tailwind', 'frontend'), ('tailwindcss', 'frontend'), ('web', 'frontend'),
        -- backend
        ('node', 'backend'), ('nodejs', 'backend'), ('node-js', 'backend'), ('api', 'backend'),
        ('rest', 'backend'), ('graphql', 'backend'), ('express', 'backend'), ('nestjs', 'backend'),
        ('java', 'backend'), ('spring', 'backend'), ('go', 'backend'), ('golang', 'backend'),
        ('python', 'backend'), ('django', 'backend'), ('flask', 'backend'), ('php', 'backend'),
        ('laravel', 'backend'), ('rust', 'backend'), ('dotnet', 'backend'),
        -- mobile
        ('android', 'mobile'), ('ios', 'mobile'), ('flutter', 'mobile'), ('react-native', 'mobile'),
        ('swift', 'mobile'), ('kotlin', 'mobile'),
        -- devops
        ('docker', 'devops'), ('k8s', 'devops'), ('kubernetes', 'devops'), ('ci', 'devops'),
        ('cd', 'devops'), ('ci-cd', 'devops'), ('linux', 'devops'), ('git', 'devops'),
        -- cloud
        ('aws', 'cloud'), ('gcp', 'cloud'), ('azure', 'cloud'), ('serverless', 'cloud'),
        -- database
        ('sql', 'database'), ('postgres', 'database'), ('postgresql', 'database'), ('mysql', 'database'),
        ('mongodb', 'database'), ('mongo', 'database'), ('redis', 'database'), ('nosql', 'database'),
        -- ai-ml
        ('ml', 'ai-ml'), ('ai', 'ai-ml'), ('llm', 'ai-ml'), ('machine-learning', 'ai-ml'),
        ('deep-learning', 'ai-ml'),
        -- data
        ('data-science', 'data'), ('big-data', 'data'), ('analytics', 'data'), ('pandas', 'data'),
        -- security
        ('auth', 'security'), ('owasp', 'security'), ('xss', 'security'),
        -- testing
        ('test', 'testing'), ('qa', 'testing'), ('jest', 'testing'), ('vitest', 'testing'),
        ('playwright', 'testing'), ('tdd', 'testing'),
        -- algorithms
        ('dsa', 'algorithms'), ('algorithm', 'algorithms'), ('leetcode', 'algorithms'),
        -- career
        ('interview', 'career'), ('cv', 'career'), ('job', 'career')
),
mapped AS (
    SELECT p.id,
           COALESCE(
               (SELECT array_agg(m.major ORDER BY m.first_at)
                FROM (SELECT tm.major, min(t.ord) AS first_at
                      FROM unnest(p.tags) WITH ORDINALITY AS t(tag, ord)
                      JOIN tag_major tm ON tm.tag = t.tag
                      GROUP BY tm.major
                      ORDER BY first_at
                      LIMIT 3) m),
               -- fallback: the first major in display order
               ARRAY['frontend']
           ) AS tags
    FROM community.post p
)
UPDATE community.post p
SET tags = mapped.tags
FROM mapped
WHERE mapped.id = p.id
  AND p.tags IS DISTINCT FROM mapped.tags;

COMMIT;
