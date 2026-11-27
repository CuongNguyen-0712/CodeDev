// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/components/admin/ui/useUrlFilters", () => ({ useUrlFilters: () => [{ q: "", status: "", access: "" }, vi.fn()] }));
vi.mock("@/components/shadcn/select", () => ({
    Select: () => null, SelectTrigger: () => null, SelectValue: () => null, SelectContent: () => null, SelectItem: () => null,
}));
vi.mock("@/queries/premium.query", () => ({ adminQueries: { courses: () => ({ queryKey: ["courses"] }) } }));
let state;
vi.mock("@tanstack/react-query", () => ({ useQuery: () => state }));

const { default: CourseAdmin } = await import("@/components/admin/courseAdmin");

afterEach(() => cleanup());

const course = { id: "c 1", title: "Rust", publishStatus: "published", accessModel: "premium", level: "beginner", students: 3, offers: [{ priceType: "points", amount: 1200 }] };

describe("courses list", () => {
    it("links each row to the course detail page and has no Manage button", () => {
        state = { data: { courses: [course] }, isPending: false, isError: false, refetch: vi.fn() };
        render(<CourseAdmin />);
        expect(screen.getByRole("link", { name: /Rust/ }).getAttribute("href")).toBe("/admin/courses/c%201");
        expect(screen.queryByRole("button", { name: /Manage/ })).toBeNull();
        expect(screen.getByText("1,200 pts")).toBeTruthy();
    });

    it("shows the error line and retries", () => {
        const refetch = vi.fn();
        state = { data: undefined, isPending: false, isError: true, refetch };
        render(<CourseAdmin />);
        expect(screen.getByText(/Couldn.t load the courses/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        expect(refetch).toHaveBeenCalled();
    });
});
