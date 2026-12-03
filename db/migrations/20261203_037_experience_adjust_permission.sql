-- =============================================================================
-- 20261203_037_experience_adjust_permission.sql
--
-- EXP adjustment reused `points.adjust`. It now needs its own `experience.adjust`, granted to
-- exactly the roles that hold `points.adjust` today (super_admin also gets it from its trigger).
-- =============================================================================

BEGIN;

INSERT INTO identity.permissions (id, resource, action, description)
SELECT (SELECT COALESCE(MAX(id), 0) FROM identity.permissions) + 1, 'experience', 'adjust', 'Add or remove a learner''s EXP in the admin'
WHERE NOT EXISTS (SELECT 1 FROM identity.permissions WHERE resource = 'experience' AND action = 'adjust');

SELECT setval(pg_get_serial_sequence('identity.permissions', 'id'), (SELECT MAX(id) FROM identity.permissions));

INSERT INTO identity.role_permissions (role_id, permission_id)
SELECT rp.role_id, e.id
FROM identity.role_permissions rp
JOIN identity.permissions pa ON pa.id = rp.permission_id AND pa.resource = 'points' AND pa.action = 'adjust'
JOIN identity.permissions e ON e.resource = 'experience' AND e.action = 'adjust'
ON CONFLICT DO NOTHING;

COMMIT;
