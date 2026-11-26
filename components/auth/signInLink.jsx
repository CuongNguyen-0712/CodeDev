"use client";

import { Suspense, useSyncExternalStore } from "react";
// Plain next/navigation on purpose: the prefixed pathname matches window.location, so the snapshot hydrates.
import { usePathname, useSearchParams } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { currentPagePath, signInHref } from "@/lib/verifyLock";

function subscribe(listener) {
    window.addEventListener("hashchange", listener);
    window.addEventListener("popstate", listener);
    return () => {
        window.removeEventListener("hashchange", listener);
        window.removeEventListener("popstate", listener);
    };
}

function CurrentPageLink({ hash, ...props }) {
    const pathname = usePathname();
    const query = useSearchParams()?.toString();
    const path = useSyncExternalStore(subscribe, currentPagePath, () => (pathname || "/home") + (query ? `?${query}` : ""));
    return <Link {...props} href={signInHref(hash ? path.split("#")[0] + hash : path)} />;
}

export default function SignInLink({ hash, ...props }) {
    return (
        <Suspense fallback={<Link {...props} href="/auth" />}>
            <CurrentPageLink {...props} hash={hash} />
        </Suspense>
    );
}
