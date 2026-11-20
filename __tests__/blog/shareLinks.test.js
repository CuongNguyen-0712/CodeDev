import { describe, expect, it } from "vitest";
import { shareLinks } from "@/lib/blog/shareLinks.mjs";

describe("shareLinks", () => {
    it("encodes the url and the title", () => {
        const l = shareLinks("https://x.dev/blog/a b", "T&C");
        expect(l.x).toBe("https://twitter.com/intent/tweet?url=https%3A%2F%2Fx.dev%2Fblog%2Fa%20b&text=T%26C");
        expect(l.facebook).toBe("https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fx.dev%2Fblog%2Fa%20b");
        expect(l.linkedin).toBe("https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fx.dev%2Fblog%2Fa%20b");
    });
});
