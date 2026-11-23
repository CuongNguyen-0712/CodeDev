// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { setTestLocale } from "@/__tests__/helpers/intl";

let search = "";
const submitLogin = vi.fn();
vi.mock("next/navigation", () => ({
    usePathname: () => "/auth",
    useSearchParams: () => new URLSearchParams(search),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
vi.mock("@/contexts/appContext", () => ({ useApp: () => ({ showAlert: vi.fn() }) }));
vi.mock("@/clients/auth.client", () => ({ authClient: {} }));
vi.mock("@/mutations/auth.mutation", () => ({ useLogin: () => ({ isPending: false, mutate: submitLogin }) }));
vi.mock("@/mutations/user.mutation", () => ({ useSignUp: () => ({ isPending: false, mutate: vi.fn() }) }));

describe("auth strings in vi", () => {
    beforeEach(() => setTestLocale("vi"));
    afterEach(() => {
        cleanup();
        search = "";
    });

    it("shows translated validation messages, never a raw key, when the sign-in form is submitted empty", async () => {
        const { default: Login } = await import("@/components/auth/login");
        const { container } = render(<Login active changeForm={() => { }} />);

        fireEvent.submit(container.querySelector("form"));

        expect(screen.getByText("Vui lòng nhập tên đăng nhập")).toBeTruthy();
        expect(screen.getByText("Vui lòng nhập mật khẩu")).toBeTruthy();
        expect(container.textContent).not.toMatch(/validation\./);
        expect(screen.getByText("Bạn chưa có tài khoản?")).toBeTruthy();
    });

    it.each([
        ["RATE_LIMITED:12", "Vui lòng thử lại sau 12 giây."],
        ["AUTH_UNAVAILABLE", "Dịch vụ đăng nhập tạm thời gián đoạn. Vui lòng thử lại."],
        ["ACCESS_DENIED", "Tài khoản chưa được phép đăng nhập."],
    ])("localizes the credential response %s", async (error, message) => {
        submitLogin.mockImplementationOnce((_data, callbacks) => callbacks.onSuccess({ ok: false, error }));
        const { default: Login } = await import("@/components/auth/login");
        const { container } = render(<Login active changeForm={() => {}} />);
        for (const [name, value] of [["username", "testuser"], ["password", "Example123!"]]) {
            fireEvent.change(container.querySelector(`input[name="${name}"]`), { target: { value } });
        }
        fireEvent.submit(container.querySelector("form"));
        expect(screen.getByText(message)).toBeTruthy();
    });

    it("translates the sign-up step 1 errors", async () => {
        const { default: Signup } = await import("@/components/auth/signup");
        const { container } = render(<Signup active changeForm={() => { }} />);

        fireEvent.click(screen.getByRole("button", { name: /Tiếp tục/ }));

        expect(screen.getByText("Vui lòng nhập họ")).toBeTruthy();
        expect(screen.getByText("Vui lòng nhập email")).toBeTruthy();
        expect(container.textContent).not.toMatch(/validation\./);
    });

    it("renders the link confirmation heading with the ICU provider value", async () => {
        const { default: ConfirmLink } = await import("@/components/auth/confirmLink");
        render(<ConfirmLink />);

        expect(screen.getByText("Liên kết GitHub hoặc Google với tài khoản của bạn")).toBeTruthy();
    });

    it("renders the auth error page copy for a known code", async () => {
        search = "error=AccessDenied";
        const { default: ErrorPage } = await import("@/components/auth/errorPage");
        render(<ErrorPage />);

        expect(screen.getByText("Sự cố đăng nhập")).toBeTruthy();
        expect(screen.getByText("Truy cập bị từ chối")).toBeTruthy();
        expect(screen.getByText("Thử đăng nhập lại")).toBeTruthy();
    });
});
