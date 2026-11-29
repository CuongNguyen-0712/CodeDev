// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import StatusDot from "@/components/admin/ui/statusDot";

afterEach(cleanup);

describe("StatusDot", () => {
    it("neutral uses the solid muted-foreground dot", () => {
        const { container } = render(<StatusDot status="queued" />);
        const dot = container.querySelector("[aria-hidden]");
        expect(dot.className).toContain("bg-muted-foreground");
        expect(dot.className).not.toContain("/60");
    });
});
