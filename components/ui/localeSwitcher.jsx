'use client';

import { useLocale, useTranslations } from "next-intl";
import { getPathname, usePathname } from "@/i18n/navigation";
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

    const select = (target) => {
        if (target === locale) return;
        // Read at click time: useSearchParams would force a Suspense boundary under Cache Components.
        const href = pathname + window.location.search + window.location.hash;
        // A full load, not router.replace: another locale is another root layout (React refuses to re-render its
        // <head> scripts on the client), and the old locale's cached client data goes with it.
        // forcePrefix: an unprefixed English URL would be detected back to the old locale (NEXT_LOCALE cookie);
        // /en/... redirects to the bare URL and rewrites the cookie.
        window.location.assign(getPathname({ href, locale: target, forcePrefix: true }));
    };

    const current = LOCALE_LABELS[locale]?.nativeName ?? locale.toUpperCase();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant={variant} size={size} className={`gap-1.5 font-medium ${className}`} aria-label={`${t("language")}: ${current}`}>
                    <LuLanguages className="size-4 opacity-70" />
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
