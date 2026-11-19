import { describe, expect, it } from "vitest";

import en from "@/messages/en/index.js";
import vi from "@/messages/vi/index.js";
import { ADMIN_NAMESPACES, ROOT_NAMESPACES, pickMessages } from "@/i18n/clientMessages";

describe("pickMessages", () => {
    it("keeps whole namespaces and single branches, nothing else", () => {
        const picked = pickMessages(en, ["common", "chat.nav", "auth.sendFailed"]);
        expect(Object.keys(picked).sort()).toEqual(["auth", "chat", "common"]);
        expect(picked.common).toBe(en.common);
        expect(picked.chat).toEqual({ nav: en.chat.nav });
        expect(picked.auth).toEqual({ sendFailed: en.auth.sendFailed });
    });

    it("every shipped path exists in both locales", () => {
        for (const messages of [en, vi]) {
            for (const path of [...ROOT_NAMESPACES, ...ADMIN_NAMESPACES]) {
                expect(path.split(".").reduce((node, key) => node?.[key], messages), path).toBeDefined();
            }
        }
    });
});
