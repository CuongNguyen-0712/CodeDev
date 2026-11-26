import { describe, expect, it } from "vitest";

import { ADMIN_FOOTER_NAV, settingsSectionsFor } from "@/lib/adminPermissions";

const keys = (granted) => settingsSectionsFor(new Set(granted)).map((section) => section.key);

describe("settingsSectionsFor", () => {
    it("gives every admin the time zone, and only platform.settings the deployment sections", () => {
        expect(keys(["admin.read"])).toEqual(["timezone"]);
        expect(keys(["admin.read", "platform.settings"])).toContain("general");
        expect(keys(["admin.read", "platform.settings"])).toContain("timezone");
    });

    it("shows the Settings link to any admin", () => {
        const settings = ADMIN_FOOTER_NAV.find((item) => item.key === "settings");
        expect([].concat(settings.permission)).toContain("admin.read");
    });
});
