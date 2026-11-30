'use client';

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { getPathname, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from "@/components/shadcn/dropdown-menu";
import { Button } from "@/components/shadcn/button";
import { SUPPORTED_LOCALES, LOCALE_LABELS } from "@/lib/localization/locale.config";
import { LuLanguages } from "react-icons/lu";

export default function LocaleSwitcher({ variant = "outline", size = "sm", className = "" }) {
    const locale = useLocale();
    const t = useTranslations("common");
    const pathname = usePathname();
    const [pending, setPending] = useState(false);

    // Back from the next page restores this one from the bfcache with the switch still pending.
    useEffect(() => {
        const reset = (event) => event.persisted && setPending(false);
        window.addEventListener("pageshow", reset);
        return () => window.removeEventListener("pageshow", reset);
    }, []);

    const select = (target) => {
        if (target === locale || pending) return;
        setPending(true);
        // Read at click time: useSearchParams would force a Suspense boundary under Cache Components.
        const href = pathname + window.location.search + window.location.hash;
        // The cookie first, so an unprefixed English URL is not detected back to the old locale and needs no
        // /en/... redirect. Same name and lifetime the proxy writes (i18n/routing.js).
        document.cookie = `NEXT_LOCALE=${target}; path=/; max-age=${routing.localeCookie.maxAge}; samesite=lax`;
        // A full load, not router.replace: measured on a production build, a client switch paints no sooner
        // (~650ms vs ~700ms) yet remounts the whole root layout anyway (providers refetch the session, pusher and
        // user), so it keeps no page state and adds requests. The cross-document view transition (app/globals.css)
        // keeps the old page on screen until the new one paints.
        window.location.assign(getPathname({ href, locale: target }));
    };

    const current = LOCALE_LABELS[locale]?.nativeName ?? locale.toUpperCase();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant={variant} size={size} className={`gap-1.5 font-medium ${className}`} aria-label={`${t("language")}: ${current}`} aria-busy={pending} disabled={pending}>
                    <LuLanguages className={`size-4 opacity-70 ${pending ? "animate-pulse" : ""}`} />
                    <span className="hidden sm:inline">{current}</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuRadioGroup value={locale} onValueChange={select}>
                    {SUPPORTED_LOCALES.map((code) => (
                        <DropdownMenuRadioItem key={code} value={code} lang={code} className="cursor-pointer">
                            {LOCALE_LABELS[code].nativeName}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
