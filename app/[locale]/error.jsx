'use client';

import { useEffect } from "react";
import { useTranslations } from "next-intl";

import { PageError } from "@/components/ui/error";
import { devLog } from "@/lib/userMessage";

// Route error boundary: an uncaught render error in any page shows this inside the root layout
// (providers, toasts and theme keep working). redirect() and notFound() are not caught here.
export default function RouteError({ error, reset }) {
    const t = useTranslations("errors.routeError");

    useEffect(() => {
        devLog(error);
    }, [error]);

    return (
        <main className="flex min-h-dvh w-full items-center justify-center bg-background">
            <PageError
                title={t("title")}
                message={t("message")}
                onRetry={reset}
            />
        </main>
    );
}
