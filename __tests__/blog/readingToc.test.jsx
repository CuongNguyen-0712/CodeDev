// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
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
        const bar = container.querySelector("[role=progressbar][data-slot=progress]");
        expect(bar.getAttribute("aria-label")).toBe("Reading progress");
    });
    it("the collapsible variant is a details element", () => {
        expect(render(<ReadingToc headings={h(2)} variant="collapsible" />).container.querySelector("details")).not.toBeNull();
    });
});

describe("ReadingToc live updates", () => {
    const setup = (matches) => {
        document.body.innerHTML = '<div data-post-body></div><h2 id="h0"></h2><h2 id="h1"></h2>';
        const rect = (top, height) => () => ({ top, height, bottom: top + height });
        document.querySelector("[data-post-body]").getBoundingClientRect = rect(-500, 2000);
        document.getElementById("h0").getBoundingClientRect = rect(-300, 10);
        document.getElementById("h1").getBoundingClientRect = rect(900, 10);
        window.matchMedia = () => ({ matches, addEventListener() {}, removeEventListener() {} });
        return render(<ReadingToc headings={h(2)} variant="rail" />, { container: document.body.appendChild(document.createElement("div")) });
    };
    afterEach(() => { delete window.matchMedia; document.body.innerHTML = ""; });

    it("updates progress and marks the active heading when its media query matches", () => {
        const { container } = setup(true);
        expect(container.textContent).toContain("41%");
        const current = container.querySelector("a[aria-current='location']");
        expect(current.getAttribute("href")).toBe("#h0");
        expect(current.className).toContain("bg-primary-soft");
        expect(current.className).toContain("border-primary");
        expect(current.className).toContain("text-primary-ink");
        expect(container.querySelector("[role=progressbar]").getAttribute("aria-valuenow")).toBe("41");
    });
    it("follows a scroll event fired on an inner scroller, not the window", () => {
        const { container } = setup(true);
        document.querySelector("[data-post-body]").getBoundingClientRect = () => ({ top: -1000, height: 2000, bottom: 1000 });
        act(() => { document.getElementById("h0").dispatchEvent(new Event("scroll")); });
        expect(container.textContent).toContain("81%");
    });
    it("stays idle when its media query does not match", () => {
        const { container } = setup(false);
        expect(container.textContent).toContain("0%");
        expect(container.querySelector("[aria-current]")).toBeNull();
    });
});
