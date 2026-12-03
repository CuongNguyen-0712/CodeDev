// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

let segment = "storage";
vi.mock("next/navigation", () => ({ useSelectedLayoutSegment: () => segment }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }) => <a href={href} {...props}>{children}</a> }));

import { AdminProvider } from "@/components/admin/adminContext";
import SettingsShell from "@/components/admin/settings/settingsShell";
import NoAccess from "@/components/admin/shell/noAccess";

afterEach(cleanup);

const mount = (permissions, children = <p>content</p>) => render(<AdminProvider permissions={permissions}><SettingsShell>{children}</SettingsShell></AdminProvider>);

describe("SettingsShell", () => {
    it("marks the open section and lists only the sections the admin may open", () => {
        segment = "storage";
        mount(["platform.settings", "admin.read"]);
        expect(screen.getByRole("link", { name: "Storage" }).getAttribute("aria-current")).toBe("page");
        expect(screen.getByRole("link", { name: "General" }).hasAttribute("aria-current")).toBe(false);
    });

    it("lists only the time zone without platform.settings", () => {
        segment = "timezone";
        mount(["admin.read"]);
        expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["Time zone"]);
    });

    it("marks nothing for an unknown section and keeps one h1 with NoAccess inside", () => {
        segment = "nope";
        mount(["platform.settings", "admin.read"], <NoAccess title="Settings" bare />);
        expect(document.querySelector("[aria-current]")).toBeNull();
        expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    });
});
