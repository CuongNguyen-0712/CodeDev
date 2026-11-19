'use client'
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import { useRouterActions } from '@/router/useRouterActions';

import { Button } from '@/components/shadcn/button';

import { LuArrowLeft, LuHouse } from "react-icons/lu";

export default function NotFound() {
    const t = useTranslations("errors");
    const { navigateBack } = useRouterActions();

    return (
        <main className="flex min-h-dvh w-full items-center justify-center bg-background px-6 py-16">
            <div className="flex max-w-md flex-col items-start gap-5">
                <div className="space-y-2">
                    <h1 className="text-5xl font-semibold tracking-[-0.03em]">{t("notFound.title")}</h1>
                    <p className="text-base leading-relaxed text-muted-foreground">
                        {t("notFound.description")}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => navigateBack()}>
                        <LuArrowLeft />
                        {t("goBack")}
                    </Button>
                    <Button asChild>
                        <Link href="/"><LuHouse />{t("home")}</Link>
                    </Button>
                </div>
            </div>
        </main>
    );
}
