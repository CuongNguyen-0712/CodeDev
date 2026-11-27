import { describe, expect, it } from "vitest";

import { csvResponse, toCsv } from "@/lib/csv";

const columns = [{ key: "a", header: "A" }, { key: "b", header: "B" }];

describe("toCsv", () => {
    it("writes a header and quotes commas, quotes and newlines", () => {
        const csv = toCsv(columns, [{ a: "x,y", b: 'say "hi"' }, { a: "line\nbreak", b: null }]);
        expect(csv).toBe('A,B\r\n"x,y","say ""hi"""\r\n"line\nbreak",');
    });

    it("prefixes formula starters with a quote", () => {
        const csv = toCsv(columns, [{ a: '=HYPERLINK("http://x")', b: "+1" }, { a: "-2", b: "@sum" }, { a: "\tx", b: "\rx" }]);
        const lines = csv.split("\r\n");
        expect(lines[1]).toBe(`"'=HYPERLINK(""http://x"")",'+1`);
        expect(lines[2]).toBe("'-2,'@sum");
        expect(csv).toContain("'\tx");
    });

    it("guards strings only: a negative number stays numeric, the string \"-5\" is guarded", () => {
        const lines = toCsv(columns, [{ a: -5, b: "-5" }, { a: -0.5, b: 3 }]).split("\r\n");
        expect(lines[1]).toBe("-5,'-5");
        expect(lines[2]).toBe("-0.5,3");
    });

    it("formats dates and arrays", () => {
        expect(toCsv(columns, [{ a: new Date("2026-01-02T03:04:05Z"), b: ["x", "y"] }])).toBe("A,B\r\n2026-01-02T03:04:05.000Z,x; y");
    });
});

describe("csvResponse", () => {
    it("sets the download headers and a BOM", async () => {
        const res = csvResponse("users", "A\r\n1");
        expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
        expect(res.headers.get("Content-Disposition")).toMatch(/^attachment; filename="users-\d{4}-\d{2}-\d{2}\.csv"$/);
        expect(res.headers.get("Cache-Control")).toBe("private, no-store");
        expect(new Uint8Array(await res.arrayBuffer()).slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
    });

    it("names a truncated export \"-partial\"", () => {
        expect(csvResponse("users", "A", { truncated: true }).headers.get("Content-Disposition")).toMatch(/^attachment; filename="users-\d{4}-\d{2}-\d{2}-partial\.csv"$/);
    });

    it("flags a truncated export", () => {
        expect(csvResponse("users", "A", { truncated: true }).headers.get("X-Export-Truncated")).toBe("1");
        expect(csvResponse("users", "A").headers.get("X-Export-Truncated")).toBeNull();
    });
});
