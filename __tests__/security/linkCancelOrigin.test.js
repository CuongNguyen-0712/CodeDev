import { beforeEach, describe, expect, it, vi } from "vitest";

// DELETE /api/auth/link clears the pending OAuth-link cookie: same-origin only, like its sibling raw routes (audit B3-N4).
const clearLinkCookie = vi.fn(async () => {});
vi.mock("@/lib/authCookies", () => ({ readLinkCookie: vi.fn(), clearLinkCookie }));

const { DELETE } = await import("@/app/api/auth/link/route");
const del = (headers) => DELETE(new Request("http://localhost/api/auth/link", { method: "DELETE", headers }));

describe("DELETE /api/auth/link", () => {
    beforeEach(() => clearLinkCookie.mockClear());

    it("refuses a cross-site or Origin-less request and keeps the cookie", async () => {
        expect((await del({ origin: "https://evil.example" })).status).toBe(403);
        expect((await del({})).status).toBe(403);
        expect(clearLinkCookie).not.toHaveBeenCalled();
    });

    it("clears the cookie for a same-origin request", async () => {
        expect((await del({ origin: "http://localhost" })).status).toBe(200);
        expect(clearLinkCookie).toHaveBeenCalledTimes(1);
    });
});
