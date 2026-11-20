// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import ReadingToc from "@/components/blog/readingToc";

afterEach(cleanup);
const h = (n) => Array.from({ length: n }, (_, i) => ({ id: `h${i}`, depth: 2, text: `Heading ${i}` }));

describe("ReadingToc", () => {
    it("renders nothing for fewer than 2 headings", () => {
        expect(render(<ReadingToc headings={h(1)} variant="rail" />).container.innerHTML).toBe("");
    });
    it("renders a link per heading and starts at 0%", () => {
        const { container } = render(<ReadingToc headings={h(2)} variant="rail" />);
        expect(container.querySelectorAll("a[href^='#h']")).toHaveLength(2);
        expect(container.textContent).toContain("0%");
    });
    it("the collapsible variant is a details element", () => {
        expect(render(<ReadingToc headings={h(2)} variant="collapsible" />).container.querySelector("details")).not.toBeNull();
    });
});
