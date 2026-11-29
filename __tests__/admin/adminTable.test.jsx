// @vitest-environment jsdom
// Table variants: default output is unchanged, admin/sticky are opt-in via data attributes on the container.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Table, TableHeader, TableRow, TableHead } from "@/components/shadcn/table";

const mount = (props) =>
    render(
        <Table {...props}>
            <TableHeader>
                <TableRow>
                    <TableHead>Name</TableHead>
                </TableRow>
            </TableHeader>
        </Table>,
    );

afterEach(cleanup);

describe("Table variants", () => {
    it("without variant keeps the default classes", () => {
        const { container } = mount();
        const box = container.firstChild;
        expect(box.className).toBe("relative w-full overflow-x-auto rounded-[inherit] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none");
        expect(box.getAttribute("data-variant")).toBeNull();
        expect(box.getAttribute("data-sticky")).toBeNull();
    });

    it("admin variant marks the container and styles head and row through the group", () => {
        const { container } = mount({ variant: "admin" });
        const box = container.firstChild;
        expect(box.getAttribute("data-variant")).toBe("admin");
        expect(box.className).toContain("group/table");
        expect(container.querySelector("th").className).toContain("group-data-[variant=admin]/table:bg-muted");
        expect(container.querySelector("tr").className).toContain("group-data-[variant=admin]/table:hover:bg-accent");
    });

    it("stickyHead only applies at md", () => {
        const { container } = mount({ variant: "admin", stickyHead: true });
        const box = container.firstChild;
        expect(box.getAttribute("data-sticky")).toBe("true");
        expect(box.className).toContain("md:max-h-[70dvh]");
        expect(box.className).toContain("md:overflow-y-auto");
        expect(box.className).not.toMatch(/(^|\s)overflow-y-auto/);
        const th = container.querySelector("th").className;
        expect(th).toContain("md:sticky");
        expect(th).not.toMatch(/(^|\s)sticky/);
    });
});
