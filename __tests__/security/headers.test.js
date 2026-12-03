import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const config = require("../../next.config.js");

const toMap = (entry) => Object.fromEntries(entry.headers.map((h) => [h.key, h.value]));

describe("next.config.js security headers", () => {
    it("sends baseline headers on every path", async () => {
        const entry = (await config.headers()).find((e) => e.source === "/:path*");
        expect(entry).toBeDefined();
        expect(toMap(entry)).toEqual({
            "Strict-Transport-Security": "max-age=63072000",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "strict-origin-when-cross-origin",
            "Content-Security-Policy": "object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
            "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        });
    });

    it("keeps the admin and studio entries", async () => {
        const entries = await config.headers();
        for (const source of ["/admin", "/admin/:path*", "/studio/:path*"]) {
            const map = toMap(entries.find((e) => e.source === source));
            expect(map["Content-Security-Policy"]).toBe("object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
            expect(map["Referrer-Policy"]).toBe("no-referrer");
        }
    });

    it("hides X-Powered-By", () => {
        expect(config.poweredByHeader).toBe(false);
    });
});
