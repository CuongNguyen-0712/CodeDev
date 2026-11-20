// sourceHashSql (lib/localization/hash.utils.js) evaluated by Postgres: stable, follows the English title, matches the JS hash.
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { computeSourceHash, sourceHashSql } from "@/lib/localization/hash.utils";

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `sh${crypto.randomBytes(4).toString("hex")}`;

describe.skipIf(!hasDb)("sourceHashSql (PostgreSQL)", () => {
    let sql, courseId;
    const hash = async () => (await sql(`SELECT ${sourceHashSql("title", "concept", "description")} AS h FROM catalog.course WHERE id = $1`, [courseId])).rows[0].h;

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        courseId = (await sql(
            `INSERT INTO catalog.course (title, concept, description, instructor, public_id, publish_status)
             VALUES ($1::text, '', 'd', 'i', $1::text, 'draft') RETURNING id::text AS id`, [TAG]
        )).rows[0].id;
    });

    afterAll(async () => {
        if (sql) await sql(`DELETE FROM catalog.course WHERE id = $1`, [courseId]);
    });

    it("equals computeSourceHash, is stable, and changes with the English title", async () => {
        const first = await hash();
        expect(first).toBe(computeSourceHash(TAG, "", "d"));
        expect(await hash()).toBe(first);
        await sql(`UPDATE catalog.course SET title = $2 WHERE id = $1`, [courseId, `${TAG} changed`]);
        expect(await hash()).not.toBe(first);
    });
});
