// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import ZonePicker from "@/components/admin/ui/zonePicker";

window.ResizeObserver ??= class { observe() { } unobserve() { } disconnect() { } };
Element.prototype.scrollIntoView ??= () => { };

afterEach(cleanup);

const ZONES = ["Asia/Saigon", "Asia/Tokyo", "Europe/Paris", "UTC"];   // Intl lists the old Saigon spelling
const mount = (props) => render(
    <NextIntlClientProvider locale="en" messages={{ shell: { search: { clear: "Clear" } } }}>
        <ZonePicker id="z" zones={ZONES} value="" onChange={() => { }} {...props} />
    </NextIntlClientProvider>
);

describe("ZonePicker", () => {
    it("shows the picked zone with its offset", () => {
        mount({ value: "Asia/Tokyo" });
        expect(screen.getByRole("combobox").textContent).toContain("Asia/Tokyo");
        expect(screen.getByRole("combobox").textContent).toMatch(/GMT\+9/);
    });

    it("finds a zone by city words and picks it with Enter", () => {
        const onChange = vi.fn();
        mount({ onChange });
        fireEvent.click(screen.getByRole("combobox"));
        fireEvent.change(screen.getByPlaceholderText(/City, region/), { target: { value: "ho chi" } });
        expect(screen.getAllByRole("option")).toHaveLength(1);
        fireEvent.keyDown(screen.getByPlaceholderText(/City, region/), { key: "Enter" });
        expect(onChange).toHaveBeenCalledWith("Asia/Ho_Chi_Minh");
    });

    it("lists the zone people know, and finds it by country", () => {
        mount({ value: "Asia/Saigon" });
        expect(screen.getByRole("combobox").textContent).toContain("Asia/Ho_Chi_Minh");
        fireEvent.click(screen.getByRole("combobox"));
        fireEvent.change(screen.getByPlaceholderText(/City, region/), { target: { value: "vietnam" } });
        expect(screen.getAllByRole("option")).toHaveLength(1);
    });

    it("groups by region and finds a zone by its offset", () => {
        mount({});
        fireEvent.click(screen.getByRole("combobox"));
        expect(screen.getByText("Europe")).toBeTruthy();
        fireEvent.change(screen.getByPlaceholderText(/City, region/), { target: { value: "gmt+9" } });
        expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([expect.stringContaining("Tokyo")]);
    });

    it("says so when nothing matches", () => {
        mount({});
        fireEvent.click(screen.getByRole("combobox"));
        fireEvent.change(screen.getByPlaceholderText(/City, region/), { target: { value: "zzzz" } });
        expect(screen.getByText(/No time zone matches/)).toBeTruthy();
    });
});
