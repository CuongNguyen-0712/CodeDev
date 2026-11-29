// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const setOpenMobile = vi.fn();
vi.mock("@/components/shadcn/sidebar", () => ({ useSidebar: () => ({ setOpenMobile }) }));

const BottomBar = (await import("@/components/admin/shell/bottomBar")).default;

afterEach(() => { cleanup(); setOpenMobile.mockClear(); });

const labels = () => screen.getAllByRole("link").map((a) => a.textContent.replace(/\d+ waiting|\d+\+?$/g, "").trim());

describe("BottomBar", () => {
    it("shows Overview plus Users, Runs and Blog the admin may open", () => {
        render(<BottomBar permissions={["admin.read", "user.read", "submission.read", "blog.moderate"]} activeKey="users" />);
        expect(screen.getByRole("navigation", { name: "Admin sections" })).toBeTruthy();
        expect(labels()).toEqual(["Overview", "Users", "Runs", "Blog"]);
    });

    it("skips sections without permission and falls back to the next visible items", () => {
        render(<BottomBar permissions={["admin.read", "user.read"]} activeKey="overview" />);
        expect(labels()).toEqual(["Overview", "Users", "Enrollments", "Courses"]);
    });

    it("marks only the active link and shows a badge from counts", () => {
        render(<BottomBar permissions={["admin.read", "user.read"]} activeKey="users" counts={{ users: 3 }} />);
        expect(screen.getByRole("link", { name: /Users/ }).getAttribute("aria-current")).toBe("page");
        expect(screen.getByRole("link", { name: /Overview/ }).getAttribute("aria-current")).toBeNull();
        expect(screen.getByText("3 waiting")).toBeTruthy();
    });

    it("More shows a dot when a hidden section has a pending count", () => {
        render(<BottomBar permissions={["admin.read", "user.read", "submission.read", "blog.moderate", "order.list"]} activeKey="overview" counts={{ orders: 2 }} />);
        expect(screen.getByRole("button", { name: /More/ }).textContent).toMatch(/2 waiting in other sections/);
    });

    it("More has no waiting text when only visible sections have counts", () => {
        render(<BottomBar permissions={["admin.read", "user.read"]} activeKey="overview" counts={{ users: 3 }} />);
        expect(screen.getByRole("button", { name: /More/ }).textContent).not.toMatch(/waiting/);
    });

    it("More opens the mobile sidebar", () => {
        render(<BottomBar permissions={["admin.read"]} activeKey="overview" />);
        fireEvent.click(screen.getByRole("button", { name: "More" }));
        expect(setOpenMobile).toHaveBeenCalledWith(true);
    });
});
