// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const state = { mobile: false };
const notify = vi.fn();
const dismiss = vi.fn();
vi.mock("sonner", () => ({ toast: { dismiss: (...a) => dismiss(...a) } }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => state.mobile }));
vi.mock("@/components/ui/alert", () => ({ notify: (...a) => notify(...a) }));

const problem = { code: "X", title: "Could not pay", message: "Nothing was charged." };

beforeEach(() => { state.mobile = false; notify.mockReset(); dismiss.mockReset(); });
afterEach(cleanup);

describe("PurchaseProblem", () => {
    it("from md: an alert with title, message and one solid destructive action", async () => {
        const { PurchaseProblem } = await import("@/components/commerce/purchaseProblem");
        const onClick = vi.fn();
        render(<PurchaseProblem problem={problem} action={{ label: "Try again", onClick }} onDismiss={vi.fn()} />);
        const alert = screen.getByRole("alert");
        expect(alert.textContent).toContain("Could not pay");
        expect(alert.textContent).toContain("Nothing was charged.");
        const action = screen.getByRole("button", { name: "Try again" });
        expect(action.className).toContain("bg-destructive-solid");
        fireEvent.click(action);
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(notify).not.toHaveBeenCalled();
    });

    it("below md: no alert, one toast per problem with the mapped action", async () => {
        state.mobile = true;
        const { PurchaseProblem } = await import("@/components/commerce/purchaseProblem");
        const onClick = vi.fn();
        const action = { label: "Try again", onClick };
        const { container, rerender } = render(<PurchaseProblem problem={problem} action={action} />);
        expect(screen.queryByRole("alert")).toBeNull();
        expect(container.textContent).toBe("");
        expect(notify).toHaveBeenCalledTimes(1);
        expect(notify).toHaveBeenCalledWith(500, "Could not pay", {
            description: "Nothing was charged.", id: "purchase-problem", callback: onClick, actionLabel: "Try again",
        });
        rerender(<PurchaseProblem problem={problem} action={{ ...action }} />);
        expect(notify).toHaveBeenCalledTimes(1);
        rerender(<PurchaseProblem problem={{ ...problem, title: "Other" }} action={action} />);
        expect(notify).toHaveBeenCalledTimes(2);
    });

    it("actionFor maps each code to its label", async () => {
        const { actionFor } = await import("@/components/commerce/purchaseProblem");
        const t = (k) => k;
        const h = { openLearning: vi.fn(), refresh: vi.fn(), viewOrders: vi.fn(), retry: vi.fn() };
        const label = (code) => actionFor(code, h, t)?.label ?? null;
        expect(label("ALREADY_OWNED")).toBe("openCourse");
        expect(label("OFFER_UNAVAILABLE")).toBe("refreshPrice");
        expect(label("COURSE_UNAVAILABLE")).toBe("refreshPrice");
        expect(label("ORDER_CHANGED")).toBe("refreshPrice");
        expect(label("IDEMPOTENCY_CONFLICT")).toBe("viewOrders");
        expect(label("RATE_LIMITED")).toBeNull();
        expect(label("OTHER")).toBe("tryAgain");
        actionFor("OTHER", h, t).onClick();
        expect(h.retry).toHaveBeenCalled();
    });

    it("below md: a new problemKey shows the toast again for the same text", async () => {
        state.mobile = true;
        const { PurchaseProblem } = await import("@/components/commerce/purchaseProblem");
        const { rerender } = render(<PurchaseProblem problem={problem} problemKey={1} />);
        rerender(<PurchaseProblem problem={{ ...problem }} problemKey={1} />);
        expect(notify).toHaveBeenCalledTimes(1);
        rerender(<PurchaseProblem problem={{ ...problem }} problemKey={2} />);
        expect(notify).toHaveBeenCalledTimes(2);
    });

    it("dismisses the toast when the problem clears or the viewport leaves mobile", async () => {
        state.mobile = true;
        const { PurchaseProblem } = await import("@/components/commerce/purchaseProblem");
        const { rerender, unmount } = render(<PurchaseProblem problem={problem} />);
        dismiss.mockClear();
        state.mobile = false;
        rerender(<PurchaseProblem problem={problem} />);
        expect(dismiss).toHaveBeenCalledWith("purchase-problem");
        state.mobile = true;
        rerender(<PurchaseProblem problem={problem} />);
        dismiss.mockClear();
        unmount();
        expect(dismiss).toHaveBeenCalledWith("purchase-problem");
    });
});
