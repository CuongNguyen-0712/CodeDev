// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ExpBar } from "@/components/ui/level";

afterEach(cleanup);

const sheen = (c) => c.querySelector('[data-slot="exp-sheen"]');
// React picks the prefixed name in jsdom (its style has WebkitAnimation), so fireEvent.animationEnd
// never reaches onAnimationEnd here; browsers fire the plain event.
const endAnimation = (node) => fireEvent(node, new Event("webkitAnimationEnd", { bubbles: true }));

describe("ExpBar", () => {
    it("keeps the progressbar contract", () => {
        const { getByRole } = render(<ExpBar percent={40} label="Level 3, 40%" />);
        const bar = getByRole("progressbar");
        expect(bar.getAttribute("aria-valuenow")).toBe("40");
        expect(bar.getAttribute("aria-valuemin")).toBe("0");
        expect(bar.getAttribute("aria-valuemax")).toBe("100");
        expect(bar.getAttribute("aria-label")).toBe("Level 3, 40%");
    });

    it("renders a percent that is not a number without looping", () => {
        const { container, rerender } = render(<ExpBar percent={NaN} label="x" />);
        rerender(<ExpBar percent={NaN} label="x" />);
        expect(sheen(container)).toBeNull();
    });

    it("does not sweep on first render", () => {
        expect(sheen(render(<ExpBar percent={40} label="x" />).container)).toBeNull();
    });

    it("sweeps once when the percent rises, then clears", () => {
        const { container, rerender } = render(<ExpBar percent={40} label="x" />);
        rerender(<ExpBar percent={60} label="x" />);
        expect(sheen(container)).not.toBeNull();
        endAnimation(sheen(container));
        expect(sheen(container)).toBeNull();
    });

    it("does not sweep on a fall or at max level", () => {
        const { container, rerender } = render(<ExpBar percent={60} label="x" />);
        rerender(<ExpBar percent={10} label="x" />);
        expect(sheen(container)).toBeNull();
        rerender(<ExpBar percent={100} isMax label="x" />);
        expect(sheen(container)).toBeNull();
    });
});
