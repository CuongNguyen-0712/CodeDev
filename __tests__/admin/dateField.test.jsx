// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { DateField, minuteOptions } from "@/components/admin/ui/dateField";

window.ResizeObserver ??= class { observe() { } unobserve() { } disconnect() { } };

afterEach(cleanup);

describe("minuteOptions", () => {
    it("steps by five", () => expect(minuteOptions(10)).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]));
    it("keeps an off-step minute", () => {
        const options = minuteOptions(21);
        expect(options).toContain(21);
        expect(options).toEqual([...options].sort((a, b) => a - b));
    });
});

describe("DateField with time", () => {
    it("does not round a stored 09:21", () => {
        render(<DateField id="at" value="2026-12-03T09:21" onChange={() => { }} withTime />);
        fireEvent.click(screen.getByRole("button", { name: /3 Dec 2026/ }));
        expect(screen.getByRole("combobox", { name: "Time" }).textContent).toBe("09");
        expect(screen.getByRole("combobox", { name: "Minute" }).textContent).toBe("21");
    });
});
