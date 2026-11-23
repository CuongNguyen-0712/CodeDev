// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import SignInLink from "@/components/auth/signInLink";

vi.mock("next/navigation", () => ({
    usePathname: () => window.location.pathname,
    useSearchParams: () => new URLSearchParams(window.location.search),
}));

it("preserves locale, repeated filters and the fragment in the sign-in link", () => {
    const target = "/vi/course/js?tag=a&tag=b#ratings";
    window.history.replaceState({}, "", target);
    const { rerender } = render(<SignInLink>Login</SignInLink>);
    const next = () => new URL(screen.getByRole("link").href).searchParams.get("next");
    expect(next()).toBe(target);
    rerender(<SignInLink hash="#comments">Login</SignInLink>);
    expect(next()).toBe("/vi/course/js?tag=a&tag=b#comments");
});
