import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { readBodyText, readJson } from "@/lib/validation/premium";

function streamRequest(chunks, headers = {}) {
    let pulled = 0;
    const body = new ReadableStream({
        pull(controller) {
            if (pulled >= chunks.length) return controller.close();
            controller.enqueue(new TextEncoder().encode(chunks[pulled++]));
        },
    });
    const req = new Request("http://localhost/x", { method: "POST", body, duplex: "half", headers });
    return { req, pulled: () => pulled };
}

describe("readJson byte cap (B4-M1)", () => {
    it("stops reading and throws 413 once the cap is exceeded", async () => {
        const chunk = "a".repeat(1024);
        const { req, pulled } = streamRequest(Array(1000).fill(chunk));
        await expect(readJson(req, 4096)).rejects.toMatchObject({ status: 413 });
        expect(pulled()).toBeLessThan(20);
    });

    it("counts bytes, not UTF-16 units", async () => {
        const { req } = streamRequest([JSON.stringify({ a: "é".repeat(600) })]);
        await expect(readJson(req, 1000)).rejects.toMatchObject({ status: 413 });
    });

    it("still parses small bodies and maps bad JSON to 400", async () => {
        await expect(readJson(streamRequest(['{"a":1}']).req)).resolves.toEqual({ a: 1 });
        await expect(readJson(streamRequest(["{"]).req)).rejects.toMatchObject({ status: 400 });
    });

    it("readBodyText returns the exact text of an in-cap body", async () => {
        await expect(readBodyText(streamRequest(["he", "llo"]).req, 100)).resolves.toBe("hello");
    });
});

describe("uncapped body readers are gone from the listed routes (B4-M1)", () => {
    const routes = [
        "user/signup", "auth/verify-email", "auth/link/confirm", "auth/link/start",
        "user/delete-unverified", "user/sessions", "webhooks/payments/[provider]", "webhooks/sanity",
    ];
    it.each(routes)("%s reads its body through the capped helper", (r) => {
        const src = readFileSync(`app/api/${r}/route.js`, "utf8");
        expect(src).not.toMatch(/req\.(json|text)\(/);
        expect(src).toMatch(/readJson|readBodyText/);
    });
});
