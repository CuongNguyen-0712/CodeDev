import { expect, it } from "vitest";
import { createTranslator } from "next-intl";

import en from "@/messages/en/index.js";
import vi from "@/messages/vi/index.js";
import { formatDuration } from "@/components/course/courseMeta";

const catalog = (locale, messages) => createTranslator({ locale, messages, namespace: "catalog", onError: (e) => { throw e; } });

it("formatDuration keeps the English short form and reads as words on /vi", () => {
    const t = catalog("en", en);
    expect([0, 45, 60, 110, 125].map((m) => formatDuration(t, m))).toEqual(["0m", "45m", "1h", "1h 50m", "2h 5m"]);
    expect(formatDuration(t, null)).toBe("0m");
    const tVi = catalog("vi", vi);
    expect([45, 120, 110].map((m) => formatDuration(tVi, m))).toEqual(["45 phút", "2 giờ", "1 giờ 50 phút"]);
});
