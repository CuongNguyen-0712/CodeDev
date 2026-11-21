import { describe, expect, it } from "vitest";

import { recoveryDecision } from "@/lib/blog/localRecovery.mjs";

const server = {
    title: "t",
    body: "server",
    tags: [],
    coverUrl: null,
    version: 3,
    savedAt: 1000,
};
const local = (over) => ({
    title: "t",
    body: "local",
    tags: [],
    coverUrl: null,
    baseVersion: 3,
    updatedAt: 2000,
    ...over,
});

describe("recoveryDecision", () => {
    it("offer: newer local edit on the current server version", () => {
        expect(recoveryDecision({ local: local(), server })).toBe("offer");
    });
    it("stale: local built on an older server version", () => {
        expect(recoveryDecision({ local: local({ baseVersion: 2 }), server })).toBe("stale");
    });
    it("none: no local, same content, or local not newer", () => {
        expect(recoveryDecision({ local: null, server })).toBe("none");
        expect(recoveryDecision({ local: local({ body: "server" }), server })).toBe("none");
        expect(recoveryDecision({ local: local({ updatedAt: 500 }), server })).toBe("none");
        expect(
            recoveryDecision({
                local: local({ baseVersion: 2, body: "server" }),
                server,
            }),
        ).toBe("none");
    });
    it("compares tags and cover too", () => {
        expect(
            recoveryDecision({
                local: local({ body: "server", tags: ["a"] }),
                server,
            }),
        ).toBe("offer");
        expect(
            recoveryDecision({
                local: local({ body: "server", coverUrl: "u" }),
                server,
            }),
        ).toBe("offer");
    });
    it("normalises Date / ISO / number timestamps", () => {
        const sv = { ...server, savedAt: "2026-11-20T00:00:00Z" };
        const lc = (updatedAt) => local({ updatedAt });
        expect(recoveryDecision({ local: lc(new Date("2026-11-20T00:00:01Z")), server: sv })).toBe("offer");
        expect(recoveryDecision({ local: lc(+new Date("2026-11-19T23:59:59Z")), server: sv })).toBe("none");
    });
});
