// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";

const toast = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "unauthenticated", data: null }) }));
vi.mock("@tanstack/react-query", () => ({
    useQuery: () => ({ data: undefined }),
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

const { announceRewards, RankUpWatcher } = await import("@/components/ui/level");

describe("reward toasts in vi", () => {
    beforeEach(() => { setTestLocale("vi"); vi.clearAllMocks(); });
    afterEach(cleanup);

    it("builds the points, EXP and achievement toasts from translated messages", () => {
        render(<RankUpWatcher />);
        act(() => {
            announceRewards({ awardedPoints: 50, awardedExp: 20, achievements: [{ code: "first", title: "Bước đầu", exp: 10 }] }, { title: "Bài 1" });
        });
        const texts = toast.success.mock.calls.map((c) => c[0]);
        // The amounts are the title; what earned them is the description.
        expect(toast.success).toHaveBeenCalledWith("+50 điểm · +20 EXP", expect.objectContaining({ description: "Bài 1", className: "toast-kind-reward" }));
        expect(texts).toContain("Mở khóa thành tựu: Bước đầu · +10 EXP");
    });
});
