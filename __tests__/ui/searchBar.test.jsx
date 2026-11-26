// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));

const { default: SearchBar } = await import("@/components/ui/searchBar");

afterEach(cleanup);

describe("SearchBar", () => {
    it("pending shows the spinner instead of clear", () => {
        render(<SearchBar value="x" pending isFilter={false} />);
        expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
        expect(screen.getByLabelText("Loading results")).toBeTruthy();
    });

    it("shows one clear button when idle with text", () => {
        render(<SearchBar value="x" isFilter={false} />);
        expect(screen.getAllByRole("button", { name: "Clear search" })).toHaveLength(1);
        expect(screen.getByRole("searchbox").className).not.toContain("search-cancel-button");
    });
});
