// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const perms = new Set();
let search = "";
const replace = vi.fn();
vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(search),
    useRouter: () => ({ replace }),
    usePathname: () => "/admin/courses/c1",
}));
const structure = { title: "Rust 101", publish_status: "published", access_model: "premium", level: "beginner", modules: [], checklist: [] };
vi.mock("@/clients/premium.client", () => ({ adminClient: { getCourseStructure: async () => structure, getTranslations: async () => [] } }));
const listed = {
    courses: [{ id: "c1", title: "Rust 101", publishStatus: "published", accessModel: "premium", courseType: "course", level: "beginner", offers: [{ priceType: "points", amount: 500 }], skills: [], updatedAt: "t" }],
    taxonomy: { roles: [], industries: [], goals: [], skills: [] },
};
vi.mock("@/queries/premium.query", () => ({ adminQueries: { courses: () => ({ queryKey: ["courses-list"], queryFn: async () => listed }) } }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/components/admin/adminContext", () => ({ useAdmin: () => ({ can: (p) => perms.has(p) }) }));
const mutation = () => ({ mutate: vi.fn(), isPending: false });
vi.mock("@/mutations/premium.mutation", () => ({
    useAdminPublish: mutation, useAdminRemoveOffer: mutation, useAdminSetOffer: mutation, useAdminUpdateCourse: mutation,
}));
vi.mock("@/components/admin/challenges/challengeManager", () => ({ default: () => null }));
vi.mock("@/components/admin/courses/courseRatings", () => ({ default: () => null }));
vi.mock("@/components/admin/feedback/commentList", () => ({ default: () => null }));

const { default: CourseDetail } = await import("@/components/admin/courses/courseDetail");

beforeEach(() => { perms.clear(); search = ""; });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const mount = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CourseDetail courseId="c1" />
    </QueryClientProvider>
);

describe("CourseDetail edits", () => {
    it("writes the tab to the URL", async () => {
        mount();
        fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
        expect(replace).toHaveBeenCalledWith("/admin/courses/c1?tab=settings", { scroll: false });
    });

    it("shows the metadata form on ?tab=settings and hides Pricing without course.price", async () => {
        search = "tab=settings";
        perms.add("course.update");
        mount();
        expect(await screen.findByRole("button", { name: "Save metadata" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Pricing" })).toBeNull();
    });

    it("shows the offers on ?tab=pricing", async () => {
        search = "tab=pricing";
        perms.add("course.price");
        mount();
        expect((await screen.findByLabelText("Points price")).value).toBe("500");
    });

    it("keeps unpublish and archive in the danger zone for course.publish", async () => {
        perms.add("course.publish");
        mount();
        const zone = await screen.findByRole("region", { name: "Danger zone" });
        expect(zone.textContent).toMatch(/Unpublish/);
        expect(zone.textContent).toMatch(/Archive/);
    });
});
