// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
    usePathname: () => "/admin/announcements/new",
    useSearchParams: () => new URLSearchParams(search),
    useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));

const previewAnnouncement = vi.fn(async () => ({ recipients: 2 }));
let userGroup = true;
vi.mock("@/clients/premium.client", () => ({ adminClient: { previewAnnouncement: (a) => previewAnnouncement(a), createAnnouncement: vi.fn() } }));
vi.mock("@/queries/premium.query", () => ({
    adminQueries: {
        courses: () => ({
            queryKey: ["courses"],
            queryFn: async () => ({ courses: [
                { id: "rust-basics", title: "Rust Basics", publishStatus: "published" },
                { id: "old-course", title: "Old Course", publishStatus: "archived" },
            ] }),
        }),
        search: (q, type) => ({
            queryKey: ["search", q, type],
            enabled: q.length >= 2,
            queryFn: async () => ({ groups: userGroup && q === "min" ? [{ type: "user", items: [{ id: "pub-9", label: "minh", detail: "m@x.io" }] }] : [] }),
        }),
    },
}));

const { default: AnnouncementComposer } = await import("@/components/admin/announcements/announcementComposer");
const { TooltipProvider } = await import("@/components/shadcn/tooltip");

beforeAll(() => {
    window.matchMedia ??= () => ({ matches: false, addEventListener() { }, removeEventListener() { } });
    window.ResizeObserver ??= class { observe() { } unobserve() { } disconnect() { } };
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.releasePointerCapture ??= () => { };
    Element.prototype.scrollIntoView ??= () => { };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); search = ""; userGroup = true; });

const mount = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TooltipProvider><AnnouncementComposer /></TooltipProvider>
    </QueryClientProvider>
);
const pick = (name) => fireEvent.click(screen.getByRole("radio", { name }));

describe("AnnouncementComposer pickers", () => {
    it("picks a course by title and sends its id, without archived ones", async () => {
        mount();
        pick("Learners of a course");
        fireEvent.click(await screen.findByRole("combobox", { name: "Course" }));
        expect(screen.queryByRole("option", { name: "Old Course" })).toBeNull();
        fireEvent.click(await screen.findByRole("option", { name: "Rust Basics" }));
        expect(screen.getByRole("combobox", { name: "Course" }).textContent).toContain("Rust Basics");
        await waitFor(() => expect(previewAnnouncement).toHaveBeenCalledWith({ type: "course", courseId: "rust-basics" }), { timeout: 2000 });
    });

    it("adds a searched user as a chip by username", async () => {
        mount();
        pick("Specific users");
        fireEvent.change(screen.getByRole("combobox", { name: "Users" }), { target: { value: "min" } });
        fireEvent.mouseDown(await screen.findByRole("option", { name: /minh/ }));
        expect(screen.getByText("minh")).toBeTruthy();
        await waitFor(() => expect(previewAnnouncement).toHaveBeenCalledWith({ type: "users", userIds: ["minh"] }), { timeout: 2000 });
    });

    it("still takes a typed username when search has no user group (no user.read)", async () => {
        userGroup = false;
        mount();
        pick("Specific users");
        const input = screen.getByRole("combobox", { name: "Users" });
        fireEvent.change(input, { target: { value: "audit_l0" } });
        fireEvent.keyDown(input, { key: "Enter" });
        expect(screen.getByText("audit_l0")).toBeTruthy();
        await waitFor(() => expect(previewAnnouncement).toHaveBeenCalledWith({ type: "users", userIds: ["audit_l0"] }), { timeout: 2000 });
        fireEvent.keyDown(input, { key: "Backspace" });
        expect(screen.queryByText("audit_l0")).toBeNull();
    });

    it("keeps the ?user= preselect as a chip", () => {
        search = "user=alice";
        mount();
        expect(screen.getByText("alice")).toBeTruthy();
    });
});
