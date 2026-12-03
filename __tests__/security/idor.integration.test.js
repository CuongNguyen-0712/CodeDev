import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const getText = vi.hoisted(() => vi.fn(async () => "SECRET CODE"));
vi.mock("@/lib/s3", () => ({ s3: { getText }, bucketForKey: () => "bucket" }));

/**
 * IDOR (audit B2): another learner's submission id answers 404 and never reads the code; unlinking
 * a provider only ever touches the caller's own link. Fixtures are tagged and removed in afterAll.
 */
const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `idor${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

let sql, dbPool, codeSubmissionService, accountLinkService, generateSonyflake;
const users = [];
let course, challengeId, subId;

const one = async (text, params) => (await sql(text, params)).rows[0];

async function makeUser(name) {
    const id = String(generateSonyflake());
    const publicId = `${TAG}_${name}`;
    await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $2, $3)`, [id, publicId, `${publicId}@test.invalid`]);
    users.push(id);
    return { id, publicId };
}

describe.skipIf(!hasDb)("object-level authorization (PostgreSQL)", () => {
    beforeAll(async () => {
        ({ sql, dbPool } = await import("@/lib/db"));
        ({ codeSubmissionService } = await import("@/services/codeSubmission.service"));
        ({ accountLinkService } = await import("@/services/accountLink.service"));
        ({ generateSonyflake } = await import("@/lib/sonyflake"));

        course = await one(
            `INSERT INTO catalog.course (title, concept, description, instructor, public_id, language_id, category_id, level, access_model, publish_status)
             VALUES ($1, 'test', 'test', 'Test', $2, (SELECT MIN(id) FROM catalog.language), (SELECT MIN(id) FROM catalog.category), 'beginner', 'free', 'published')
             RETURNING id`,
            [`IDOR ${TAG}`, `${TAG}-course`]
        );
        const mod = await one(`INSERT INTO course.module (course_id, title, order_index) VALUES ($1, 'M1', 1) RETURNING id`, [course.id]);
        const lesson = await one(
            `INSERT INTO course.lesson (module_id, title, order_index, content_type, content_source) VALUES ($1, 'L1', 1, 'sanity', $2) RETURNING id`,
            [mod.id, `${TAG}-lesson`]
        );
        challengeId = (await one(
            `INSERT INTO challenge.challenges (course_id, module_id, lesson_id, name, title, status, difficulty, type, points, is_published, public_id)
             VALUES ($1, $2, $3, 'c', 'C', 'open', 'easy', 'mini_coding', 10, true, $4) RETURNING id::text`,
            [course.id, mod.id, lesson.id, `${TAG}-coding`]
        )).id;
    });

    afterAll(async () => {
        if (!dbPool) return;
        await sql(`DELETE FROM challenge.code_submissions WHERE user_id = ANY($1::bigint[])`, [users]);
        await sql(`DELETE FROM commerce.entitlement WHERE user_id = ANY($1::bigint[])`, [users]);
        await sql(`DELETE FROM learning.register WHERE user_id = ANY($1::bigint[])`, [users]);
        await sql(`DELETE FROM identity.accounts WHERE user_id = ANY($1::bigint[])`, [users]);
        await sql(`DELETE FROM identity.users WHERE id = ANY($1::bigint[])`, [users]);
        if (course) await sql(`DELETE FROM catalog.course WHERE id = $1`, [course.id]);
    });

    it("another learner's submission id answers 404 and never reads the code", async () => {
        const owner = await makeUser("owner");
        const other = await makeUser("other");
        for (const u of [owner, other]) {
            await sql(`INSERT INTO learning.register (user_id, course_id) VALUES ($1, $2)`, [u.id, course.id]);
            await sql(`INSERT INTO commerce.entitlement (public_id, user_id, course_id, source) VALUES ($1, $2, $3, 'admin_grant')`, [`ent_${u.publicId}`, u.id, course.id]);
        }
        subId = `sub_${crypto.randomBytes(13).toString("hex").slice(0, 26)}`;
        await sql(
            `INSERT INTO challenge.code_submissions (id, public_id, user_id, challenge_id, language, source_snapshot) VALUES ($1, $2, $3, $4, 'python', $5)`,
            [String(generateSonyflake()), subId, owner.id, challengeId, JSON.stringify({ s3_key: "k/code.py" })]
        );

        const own = await codeSubmissionService.getSubmissionCode({ userId: owner.publicId, challengeId, submissionId: subId });
        expect(own).toMatchObject({ id: subId, code: "SECRET CODE" });

        getText.mockClear();
        await expect(codeSubmissionService.getSubmissionCode({ userId: other.publicId, challengeId, submissionId: subId }))
            .rejects.toMatchObject({ status: 404 });
        expect(getText).not.toHaveBeenCalled();
    });

    it("unlinking a provider never touches another user's link", async () => {
        const a = await makeUser("linka");
        const b = await makeUser("linkb");
        await sql(`INSERT INTO identity.accounts (user_id, provider, provider_account_id, password_hash) VALUES ($1, 'credentials', $2, 'x'), ($3, 'credentials', $4, 'x')`,
            [b.id, `${b.publicId}-c`, a.id, `${a.publicId}-c`]);
        await sql(`INSERT INTO identity.accounts (user_id, provider, provider_account_id) VALUES ($1, 'github', $2)`, [a.id, `${a.publicId}-gh`]);

        await expect(accountLinkService.unlink({ userId: b.publicId, provider: "github" })).rejects.toMatchObject({ status: 404 });
        const left = await sql(`SELECT user_id::text FROM identity.accounts WHERE provider = 'github' AND provider_account_id = $1`, [`${a.publicId}-gh`]);
        expect(left.rows).toEqual([{ user_id: a.id }]);
    });

    it.each(["toString", "__proto__", "constructor", "hasOwnProperty"])("rejects the prototype key %s as an unknown sign-in method", async (provider) => {
        const u = await makeUser(`proto${provider.slice(0, 4)}`);
        await expect(accountLinkService.unlink({ userId: u.publicId, provider })).rejects.toMatchObject({ status: 400 });
    });
});
