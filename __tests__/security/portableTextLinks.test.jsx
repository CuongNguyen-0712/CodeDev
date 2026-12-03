// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";

const { default: PortableTextRenderer } = await import("@/components/ui/portableTextRenderer");

afterEach(cleanup);

const withLink = (href) => [{
    _type: "block", _key: "b", style: "normal",
    markDefs: [{ _type: "link", _key: "l", href }],
    children: [{ _type: "span", _key: "s", text: "click", marks: ["l"] }],
}];
const anchor = (href) => render(<PortableTextRenderer value={withLink(href)} />).container.querySelector("a");

describe("link marks only render safe hrefs (L14)", () => {
    it.each(["javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "data:text/html,<script>1</script>", "//evil.com", "vbscript:x", "", "/\\evil.com", "/\t/evil.com", "/\n/evil.com"])(
        "renders text without a link for %j",
        (href) => {
            const { container } = render(<PortableTextRenderer value={withLink(href)} />);
            expect(container.querySelector("a")).toBeNull();
            expect(container.textContent).toContain("click");
        }
    );

    it("marks an upper-case HTTPS link as external (noopener)", () => {
        expect(anchor("HTTPS://example.com")?.getAttribute("rel")).toBe("noopener noreferrer");
    });

    it.each(["https://example.com/a", "http://example.com", "mailto:a@b.co", "/courses/x", "/", "#section"])("keeps %j", (href) => {
        expect(anchor(href)?.getAttribute("href")).toBe(href);
    });
});
