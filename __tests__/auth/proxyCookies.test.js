// proxy.js clears the cookies of a dead session; prefixed cookies need Secure and Path=/ or browsers ignore the deletion (audit L5).
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { SESSION_ERROR } from "@/constants/auth";

vi.mock("next-auth/jwt", () => ({ getToken: vi.fn(async () => ({ id: "u1", error: SESSION_ERROR.REVOKED })) }));
vi.mock("@/lib/pageExistence", () => ({ pageExists: vi.fn(async () => true) }));

const { default: proxy } = await import("@/proxy");

describe("proxy dead-session cookie clearing", () => {
    it("deletes __Secure- / __Host- cookies with Secure and Path=/, others as before", async () => {
        const cookie = "__Secure-next-auth.session-token=a; __Host-cd_refresh=b; next-auth.session-token=c; __Secure-next-auth.session-token.1=d";
        const res = await proxy(new NextRequest("http://localhost/course/x", { headers: { cookie } }));
        const set = res.headers.getSetCookie();
        const of = (name) => set.find((line) => line.startsWith(`${name}=`));

        for (const name of ["__Secure-next-auth.session-token", "__Secure-next-auth.session-token.1", "__Host-cd_refresh"]) {
            expect(of(name), name).toMatch(/Secure/i);
            expect(of(name), name).toMatch(/Path=\/(;|$)/i);
            expect(of(name), name).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
        }
        expect(of("next-auth.session-token")).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
        expect(of("next-auth.session-token")).not.toMatch(/Secure/i);
    });
});
