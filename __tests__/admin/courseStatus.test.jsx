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
const publishMutate = vi.fn();
const mutation = () => ({ mutate: vi.fn(), isPending: false });
// Publishing fails, as when the server refuses the change.
const failingPublish = () => ({ mutate: (input, { onError }) => { publishMutate(input); onError({ status: 409, message: "refused" }); }, isPending: false });
vi.mock("@/mutations/premium.mutation", () => ({ useAdminPublish: failingPublish, useAdminUpdateCourse: mutation }));

const { CourseDanger, CoursePublishing } = await import("@/components/admin/courses/courseSettings");

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const course = { id: "c1", title: "Rust", publishStatus: "published" };

describe("course publishing", () => {
    it("puts the status back when the admin cancels the confirmation", () => {
        render(<CoursePublishing course={course} />);
        const select = screen.getByLabelText("status");
        fireEvent.change(select, { target: { value: "draft" } });
        fireEvent.click(screen.getByRole("button", { name: "Apply" }));
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(select.value).toBe("published");
    });

    it("puts the status back when the server refuses the change", () => {
        render(<CoursePublishing course={course} />);
        const select = screen.getByLabelText("status");
        fireEvent.change(select, { target: { value: "draft" } });
        fireEvent.click(screen.getByRole("button", { name: "Apply" }));
        fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "course is out of date" } });
        fireEvent.click(screen.getByRole("button", { name: "Change status" }));
        expect(select.value).toBe("published");
    });
});

describe("course danger zone", () => {
    it("archives with a reason", () => {
        render(<CourseDanger course={course} />);
        expect(screen.getByRole("region", { name: "Danger zone" })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Archive" }));
        fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "replaced by a new course" } });
        const confirm = screen.getAllByRole("button", { name: "Archive" }).at(-1);
        fireEvent.click(confirm);
        expect(publishMutate).toHaveBeenCalledWith({ courseId: "c1", status: "archived", reason: "replaced by a new course" });
    });

    it("offers nothing for an archived course", () => {
        render(<CourseDanger course={{ ...course, publishStatus: "archived" }} />);
        expect(screen.queryByRole("region", { name: "Danger zone" })).toBeNull();
    });
});
