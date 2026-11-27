// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));

const { Sidebar, SidebarProvider } = await import("@/components/shadcn/sidebar");

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const setup = (props) => render(<SidebarProvider><Sidebar {...props}>content</Sidebar></SidebarProvider>);
const key = (handle, k) => fireEvent.keyDown(handle, { key: k });

describe("resizable Sidebar", () => {
    it("has no handle by default", () => {
        setup();
        expect(screen.queryByRole("separator")).toBeNull();
    });

    it("exposes an accessible vertical handle", () => {
        setup({ resizable: true });
        const handle = screen.getByRole("separator", { name: "Resize sidebar" });
        expect(handle.getAttribute("aria-orientation")).toBe("vertical");
        expect(handle.getAttribute("tabindex")).toBe("0");
        expect(handle.getAttribute("aria-valuemin")).toBe("200");
        expect(handle.getAttribute("aria-valuemax")).toBe("360");
        expect(handle.getAttribute("aria-valuenow")).toBe("256");
    });

    it("steps 16px with the arrow keys and clamps at 200 and 360", () => {
        setup({ resizable: true });
        const handle = screen.getByRole("separator");
        key(handle, "ArrowRight");
        expect(handle.getAttribute("aria-valuenow")).toBe("272");
        key(handle, "Home");
        expect(handle.getAttribute("aria-valuenow")).toBe("200");
        key(handle, "ArrowLeft");
        expect(handle.getAttribute("aria-valuenow")).toBe("200");
        key(handle, "End");
        key(handle, "ArrowRight");
        expect(handle.getAttribute("aria-valuenow")).toBe("360");
    });

    it("sets --sidebar-width and persists the width", () => {
        const { container } = setup({ resizable: true });
        key(screen.getByRole("separator"), "ArrowRight");
        expect(container.querySelector("[data-slot=sidebar]").style.getPropertyValue("--sidebar-width")).toBe("272px");
        expect(localStorage.getItem("sidebar_width")).toBe("272");
    });

    it("restores the persisted width", () => {
        localStorage.setItem("sidebar_width", "300");
        setup({ resizable: true });
        expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("300");
    });
});
