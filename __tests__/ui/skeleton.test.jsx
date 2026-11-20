// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Skeleton } from "@/components/shadcn/skeleton";

afterEach(cleanup);

const classes = (ui) => render(ui).container.firstChild.className.split(/\s+/);

describe("Skeleton", () => {
    it("shimmers with a clipped band instead of pulsing", () => {
        const list = classes(<Skeleton />);
        expect(list).not.toContain("animate-pulse");
        expect(list).toEqual(expect.arrayContaining(["relative", "overflow-hidden", "after:animate-shimmer", "after:pointer-events-none"]));
    });

    it("lets the caller's position and shape win", () => {
        const list = classes(<Skeleton className="absolute rounded-full" />);
        expect(list).toContain("absolute");
        expect(list).not.toContain("relative");
        expect(list).toContain("rounded-full");
        expect(list).not.toContain("rounded-md");
    });
});
