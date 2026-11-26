// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

// A native select stands in for the Radix one, which jsdom cannot open.
vi.mock("@/components/shadcn/select", () => ({
    Select: ({ value, onValueChange, children }) => <select aria-label="status" value={value} onChange={(e) => onValueChange(e.target.value)}>{children}</select>,
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: ({ children }) => <>{children}</>,
    SelectItem: ({ value, children }) => <option value={value}>{children}</option>,
}));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
const mutation = () => ({ mutate: vi.fn(), isPending: false });
// Publishing fails, as when the server refuses the change.
const failingPublish = () => ({ mutate: (_input, { onError }) => onError({ status: 409, message: "refused" }), isPending: false });
vi.mock("@/mutations/premium.mutation", () => ({
    useAdminPublish: failingPublish, useAdminRemoveOffer: mutation, useAdminSetOffer: mutation, useAdminUpdateCourse: mutation,
}));

const { CourseEditor } = await import("@/components/admin/courseAdmin");
const { Dialog } = await import("@/components/shadcn/dialog");

afterEach(cleanup);

const course = { id: "c1", title: "Rust", publishStatus: "draft", accessModel: "free", courseType: "course", level: "beginner", offers: [], skills: [] };
const taxonomy = { roles: [], industries: [], goals: [], skills: [] };

describe("CourseEditor publishing", () => {
    it("puts the status back when the admin cancels the confirmation", () => {
        render(<Dialog open><CourseEditor course={course} courses={[course]} taxonomy={taxonomy} can={(p) => p === "course.publish"} /></Dialog>);
        const statuses = screen.getAllByLabelText("status").find((el) => [...el.options].some((o) => o.value === "archived"));
        fireEvent.change(statuses, { target: { value: "archived" } });
        fireEvent.click(screen.getByRole("button", { name: "Apply" }));
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(statuses.value).toBe("draft");
    });

    it("puts the status back when the server refuses the change", () => {
        render(<Dialog open><CourseEditor course={course} courses={[course]} taxonomy={taxonomy} can={(p) => p === "course.publish"} /></Dialog>);
        const statuses = screen.getAllByLabelText("status").find((el) => [...el.options].some((o) => o.value === "archived"));
        fireEvent.change(statuses, { target: { value: "unpublished" } });
        fireEvent.click(screen.getByRole("button", { name: "Apply" }));
        fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "course is out of date" } });
        fireEvent.click(screen.getByRole("button", { name: "Change status" }));
        expect(statuses.value).toBe("draft");
    });
});
