import { vi } from "vitest";

/**
 * Learner components import Link / useRouter / usePathname / redirect from @/i18n/navigation, which
 * needs the next-intl runtime. Component tests have no locale provider and mock `next/navigation` /
 * `next/link` themselves, so this stand-in forwards to those (lazily: a test mocks only what it
 * uses). The real module is covered by the proxy and routing tests, not by component tests.
 */
vi.mock("@/i18n/navigation", async () => {
    const { default: Link } = await import("next/link");
    const nav = await import("next/navigation");
    return {
        Link,
        useRouter: (...args) => nav.useRouter(...args),
        usePathname: (...args) => nav.usePathname(...args),
        redirect: (...args) => nav.redirect(...args),
        getPathname: ({ href }) => href,
    };
});
