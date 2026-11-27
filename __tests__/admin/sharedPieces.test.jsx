// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import DangerZone from "@/components/admin/ui/dangerZone";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import ListSearch from "@/components/admin/ui/listSearch";
import ListSkeleton, { EmptyLine } from "@/components/admin/ui/listSkeleton";

afterEach(cleanup);

describe("shared admin pieces", () => {
    it("ListErrorLine shows the sentence and retries", () => {
        const onRetry = vi.fn();
        render(<ListErrorLine noun="courses" onRetry={onRetry} />);
        expect(screen.getByText(/Couldn't load the courses\./)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        expect(onRetry).toHaveBeenCalledOnce();
    });

    it("ListSkeleton renders 6 rows by default and the asked count", () => {
        const { container, rerender } = render(<ul><ListSkeleton /></ul>);
        expect(container.querySelectorAll("li")).toHaveLength(6);
        rerender(<ul><ListSkeleton rows={2} /></ul>);
        expect(container.querySelectorAll("li")).toHaveLength(2);
        expect(container.querySelector("li > *").className).toContain("h-10");
        rerender(<ul><ListSkeleton rows={1} height="h-14" /></ul>);
        expect(container.querySelector("li > *").className).toContain("h-14");
    });

    it("EmptyLine renders its children", () => {
        render(<EmptyLine>Nothing here.</EmptyLine>);
        expect(screen.getByText("Nothing here.").className).toContain("text-muted-foreground");
    });

    it("DangerZone is a labelled region", () => {
        render(<DangerZone><p>Block</p></DangerZone>);
        expect(screen.getByRole("region", { name: "Danger zone" })).toBeTruthy();
        expect(screen.getByText("Block")).toBeTruthy();
    });

    it("ListSearch forwards placeholder and className", () => {
        const { container } = render(<ListSearch value="" onChange={() => {}} label="Search" placeholder="Find one" className="extra" />);
        expect(screen.getByPlaceholderText("Find one")).toBeTruthy();
        expect(container.firstChild.className).toContain("extra");
    });
});
