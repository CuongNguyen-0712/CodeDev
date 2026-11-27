// In PostgreSQL a bare ORDER BY name binds to the output column first, so with
// `SELECT id::text ... ORDER BY id` rows sort as text ("10" < "9"). Qualify the column.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DB_DIR = join(process.cwd(), "db");

function textOrderedQueries(source) {
    const hits = [];
    for (const [, query] of source.matchAll(/`([^`]*)`/g)) {
        const select = query.match(/SELECT([\s\S]*?)\bFROM\b/i)?.[1] ?? "";
        // Output name of a text cast: its alias, else the column's own name.
        const cast = [...select.matchAll(/(?<![\w.])(\w+)::text\b(?:\s+AS\s+(\w+))?/gi)].map((m) => m[2] ?? m[1]);
        const orderBy = query.match(/ORDER BY([\s\S]*?)(?:\bLIMIT\b|\bOFFSET\b|;|$)/i)?.[1] ?? "";
        for (const col of cast) {
            if (new RegExp(`(?<![\\w.])${col}\\b`, "i").test(orderBy)) hits.push(col);
        }
    }
    return hits;
}

describe("db queries do not order by a text-cast output column", () => {
    it("detects the bug pattern", () => {
        expect(textOrderedQueries("`SELECT id::text FROM t ORDER BY id DESC LIMIT 1;`")).toEqual(["id"]);
        expect(textOrderedQueries("`SELECT id::text FROM t ORDER BY t.id DESC LIMIT 1;`")).toEqual([]);
        expect(textOrderedQueries("`SELECT id::text AS id FROM t ORDER BY created_at, id;`")).toEqual(["id"]);
        expect(textOrderedQueries("`SELECT id::text AS ref FROM t ORDER BY id;`")).toEqual([]);
    });

    it.each(readdirSync(DB_DIR).filter((f) => f.endsWith(".js")))("%s", (file) => {
        const source = readFileSync(join(DB_DIR, file), "utf8");
        expect(textOrderedQueries(source)).toEqual([]);
    });
});
