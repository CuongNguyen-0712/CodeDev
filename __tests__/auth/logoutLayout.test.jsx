// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SessionContext, useSession } from "next-auth/react";
import HomeLayout from "@/components/layouts/homeLayout";
import { resetLogout, startLogout } from "@/lib/logoutState";

let path;
vi.mock("@/i18n/navigation", () => ({ usePathname: () => path }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/dashboard", () => ({ default: () => null }));
vi.mock("@/components/ui/navbar", async () => {
    const { LogoutStatus } = await import("@/components/auth/logoutStatus");
    return { default: ({ showLogoutStatus }) => showLogoutStatus ? <LogoutStatus /> : null };
});
vi.mock("@/components/auth/verifyEmailBanner", () => ({ default: () => null }));
vi.mock("@/components/shadcn/sidebar", () => ({
    SidebarProvider: ({ children }) => children, SidebarInset: ({ children }) => children,
}));

afterEach(() => { cleanup(); resetLogout(); });
function Content() {
    const { status } = useSession();
    return <article>Page content {status === "authenticated" && <span>Viewer controls</span>}</article>;
}

it.each([["/course", true], ["/settings", false], ["/blog/me", false]])(
    "keeps the shell and protects viewer content on %s", async (pathname, publicPage) => {
        path = pathname;
        render(<SessionContext.Provider value={{ status: "authenticated", data: { user: { id: "user" } } }}>
            <HomeLayout><Content /></HomeLayout>
        </SessionContext.Provider>);
        const scroller = document.getElementById("container");
        scroller.scrollTop = 120;
        expect(screen.getByText("Viewer controls")).toBeTruthy();
        await act(async () => {
            await startLogout("session", async () => { throw new Error("offline"); }).catch(() => {});
        });
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(screen.getByRole("button", { name: publicPage ? "Retry sign-out" : "Retry" })).toBeTruthy();
        expect(screen.queryByText("Viewer controls")).toBeNull();
        expect(Boolean(screen.queryByRole("article"))).toBe(publicPage);
        if (publicPage) {
            expect(document.getElementById("container")).toBe(scroller);
            expect(scroller.scrollTop).toBe(120);
        }
    },
);

it("centers the brand loader in the private content area until logout needs a retry", async () => {
    path = "/settings";
    render(<SessionContext.Provider value={{ status: "authenticated" }}>
        <HomeLayout><Content /></HomeLayout>
    </SessionContext.Provider>);
    let fail;
    let attempt;
    await act(async () => {
        attempt = startLogout("session", () => new Promise((_, reject) => { fail = reject; })).catch(() => {});
    });
    const region = document.getElementById("container");
    expect(region.querySelector(".place-items-center svg")).toBeTruthy();
    expect(region.querySelector(".motion-safe\\:animate-spin")).toBeTruthy();
    expect(region.querySelector('[role="status"]').classList.contains("sr-only")).toBe(true);
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
    await act(async () => { fail(new Error("offline")); await attempt; });
    expect(region.querySelector(".motion-safe\\:animate-spin")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(1);
});
