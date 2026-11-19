'use client';

import { useLocale, useTranslations } from "next-intl";
import { getPathname, usePathname } from "@/i18n/navigation";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/shadcn/dropdown-menu";
import { Button } from "@/components/shadcn/button";
import { SUPPORTED_LOCALES, LOCALE_LABELS } from "@/lib/localization/locale.config";
import { LuLanguages, LuCheck } from "react-icons/lu";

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
        window.location.assign(getPathname({ href, locale: target }));
    };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant={variant} size={size} className={`gap-1.5 font-medium ${className}`} aria-label={t("language")}>
                    <LuLanguages className="size-4 opacity-70" />
                    <span>{LOCALE_LABELS[locale]?.nativeName ?? locale.toUpperCase()}</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
                {SUPPORTED_LOCALES.map((code) => (
                    <DropdownMenuItem key={code} onClick={() => select(code)} className="flex items-center justify-between cursor-pointer">
                        <span>{LOCALE_LABELS[code].nativeName}</span>
                        {code === locale && <LuCheck className="size-4 text-primary" />}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
