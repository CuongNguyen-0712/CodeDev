// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const { CrumbNameProvider, useCrumbName, useRegisteredCrumbName } = await import("@/components/admin/shell/crumbName");

afterEach(cleanup);

const Crumb = () => <span data-testid="crumb">{useRegisteredCrumbName() ?? "id-1"}</span>;
const Page = ({ name }) => { useCrumbName(name); return null; };

describe("crumb name", () => {
    it("shows the registered name, falls back to the id, and clears on unmount", () => {
        const view = render(<CrumbNameProvider><Crumb /><Page /></CrumbNameProvider>);
        expect(screen.getByTestId("crumb").textContent).toBe("id-1");
        view.rerender(<CrumbNameProvider><Crumb /><Page name="minh" /></CrumbNameProvider>);
        expect(screen.getByTestId("crumb").textContent).toBe("minh");
        view.rerender(<CrumbNameProvider><Crumb /></CrumbNameProvider>);
        expect(screen.getByTestId("crumb").textContent).toBe("id-1");
    });

    it("does not leak between pages", () => {
        const view = render(<CrumbNameProvider><Crumb /><Page key="a" name="A" /></CrumbNameProvider>);
        view.rerender(<CrumbNameProvider><Crumb /><Page key="b" name="B" /></CrumbNameProvider>);
        expect(screen.getByTestId("crumb").textContent).toBe("B");
    });
});
