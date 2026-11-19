import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/authSignal", () => ({ markSigningOut: vi.fn() }));
vi.mock("@/lib/authRefresh", () => ({ resetAuthRefreshState: vi.fn() }));

const { enterSignedIn, leaveSignedOut, localizeTarget, setWebPushStop } = await import("@/lib/authNavigation");

const at = (pathname) => {
    const replace = vi.fn();
    vi.stubGlobal("window", { location: { pathname, replace } });
    return replace;
};

afterEach(() => {
    setWebPushStop(null);
    vi.unstubAllGlobals();
});

describe("locale-aware sign-in and sign-out navigation", () => {
    it("enterSignedIn keeps the locale of the current page", () => {
        let replace = at("/vi/course/x");
        enterSignedIn(null);
        expect(replace).toHaveBeenCalledWith("/vi/home");

        replace = at("/vi/course/x");
        enterSignedIn(null, "/vi/learning/y");
        expect(replace).toHaveBeenCalledWith("/vi/learning/y");

        replace = at("/course/x");
        enterSignedIn(null);
        expect(replace).toHaveBeenCalledWith("/home");
    });

    it("leaves /admin, /studio and /api targets unprefixed (segment boundary)", () => {
        let replace = at("/vi/auth");
        enterSignedIn(null, "/admin/users");
        expect(replace).toHaveBeenCalledWith("/admin/users");

        replace = at("/vi/auth");
        enterSignedIn(null, "/administer");
        expect(replace).toHaveBeenCalledWith("/vi/administer");
    });

    it("localizeTarget prefixes OAuth callback targets with the current locale", () => {
        at("/vi/auth");
        expect(localizeTarget("/home")).toBe("/vi/home");
        expect(localizeTarget("/vi/course/x")).toBe("/vi/course/x");
        expect(localizeTarget("/admin")).toBe("/admin");

        at("/auth");
        expect(localizeTarget("/home")).toBe("/home");
    });

    it("leaveSignedOut lands on the landing page of the current locale", async () => {
        const replace = at("/vi/settings");
        setWebPushStop(() => Promise.resolve());
        leaveSignedOut(null);
        await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/vi"));
    });
});
