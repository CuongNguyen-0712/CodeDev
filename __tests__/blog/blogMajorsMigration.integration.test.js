// The tag-to-major mapping of migration 033, run against a temp table (not community.post) on real PostgreSQL.
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL);
const file = path.resolve(__dirname, "../../db/migrations/20261120_033_blog_majors.sql");
// The file's own transaction goes, and its UPDATE targets the session's temp table instead.
const mapping = fs.readFileSync(file, "utf8")
    .replace(/^\s*(BEGIN|COMMIT);\s*$/gm, "")
    .replaceAll("community.post", "pg_temp.post_majors");

describe.skipIf(!hasDb)("migration 033: blog tags to majors (PostgreSQL)", () => {
    let client;
    const rows = async () => Object.fromEntries((await client.query("SELECT id, tags FROM pg_temp.post_majors ORDER BY id")).rows.map((row) => [row.id, row.tags]));

    beforeAll(async () => {
        const { Client } = await import("pg");
        client = new Client({ connectionString: process.env.DATABASE_URL });
        await client.connect();
        await client.query("CREATE TEMP TABLE post_majors (id int PRIMARY KEY, tags text[] NOT NULL)");
        await client.query(`INSERT INTO pg_temp.post_majors VALUES
            (1, '{sql,postgres,react-hooks}'),
            (2, '{react,node,docker,aws}'),
            (3, '{image,chat}'),
            (4, '{qa,test,testing}'),
            (5, '{chat,ml,dsa}'),
            (6, '{database,frontend}')`);
    });

    afterAll(async () => client?.end());

    it("maps in the post's tag order, dedupes, caps at 3, drops unknown tags, falls back to frontend", async () => {
        const { rowCount } = await client.query(mapping);
        expect(rowCount).toBe(5);
        expect(await rows()).toEqual({
            1: ["database", "frontend"],
            2: ["frontend", "backend", "devops"],
            3: ["frontend"],
            4: ["testing"],
            5: ["ai-ml", "algorithms"],
            6: ["database", "frontend"],
        });
    });

    it("a second run changes nothing", async () => {
        const before = await rows();
        expect((await client.query(mapping)).rowCount).toBe(0);
        expect(await rows()).toEqual(before);
    });
});
