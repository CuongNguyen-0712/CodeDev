'use client';

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useRouterActions } from "@/router/useRouterActions";
import { cn } from "@/lib/utils";
import { localizeUserMessage, userMessage } from "@/lib/userMessage";

import { Button } from "@/components/shadcn/button";

import { LuArrowLeft, LuHouse, LuRotateCw, LuTriangleAlert, LuUnlink, LuX } from "react-icons/lu";

function describe(t, tError, data, title) {
    const status = typeof data === 'object'
        ? (data?.status || data?.statusCode || data?.response?.status || 500)
        : 500;

    // The status picks the heading; it is never shown (a learner cannot act on "HTTP 500").
    const message = localizeUserMessage(userMessage(typeof data === 'string' ? data : (data?.message || data?.error)), tError);

    const heading = title || (
        status === 404
            ? t("notFound")
            : status === 401 || status === 403
                ? t("accessDenied")
                : t("loadFailed")
    );

    return { status, message, heading };
}

export function ErrorReload({
    data = null,
    refetch,
    callback = null,
    compact = false,
    title = null
}) {
    const t = useTranslations("shell.error");
    const tError = useTranslations("errors.client");
    if (data === null || data === undefined) return null;

    const { message, heading } = describe(t, tError, data, title);

    return (
        <div
            role="alert"
            className={cn(
                "flex w-full gap-3 rounded-lg border border-destructive/20 bg-destructive-soft/60",
                compact ? "items-start p-3" : "flex-col items-center px-6 py-10 text-center"
            )}
        >
            <span className="flex shrink-0 text-destructive">
                <LuTriangleAlert className={compact ? "size-4" : "size-5"} aria-hidden="true" />
            </span>

            <div className={cn("min-w-0 space-y-1", compact && "flex-1")}>
                <p className="text-sm font-semibold text-foreground">{heading}</p>
                <p className="text-sm text-muted-foreground">{message}</p>
            </div>

            {(refetch || callback) && (
                <div className={cn("flex shrink-0 gap-2", compact ? "self-center" : "mt-1")}>
                    {refetch && (
                        <Button variant="outline" size="sm" onClick={() => refetch()}>
                            <LuRotateCw />
                            {t("tryAgain")}
                        </Button>
                    )}
                    {callback && (
                        <Button variant="ghost" size="sm" onClick={callback}>
                            <LuX />
                            {t("dismiss")}
                        </Button>
                    )}
                </div>
            )}
        </div>
    );
}

// `onRetry`: shown as "Try again" (route error boundaries pass Next's `reset`).
export function PageError({
    title = null,
    message = null,
    onRetry = null,
}) {
    const t = useTranslations("shell.error");
    const te = useTranslations("errors");
    const { navigateBack } = useRouterActions();

    return (
        <div className="flex min-h-[60vh] w-full items-center justify-center px-6 py-16" role="alert">
            <div className="flex max-w-md flex-col items-center gap-4 text-center">
                <span className="flex shrink-0 text-muted-foreground">
                    <LuUnlink className="size-6" aria-hidden="true" />
                </span>
                <div className="space-y-2">
                    <h2 className="text-2xl font-semibold tracking-tight">{title ?? te("routeError.title")}</h2>
                    <p className="text-sm text-muted-foreground">
                        {message || t("pageMoved")}
                    </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                    {onRetry ? (
                        <Button onClick={() => onRetry()}>
                            <LuRotateCw />
                            {t("tryAgain")}
                        </Button>
                    ) : null}
                    <Button variant="outline" onClick={() => navigateBack()}>
                        <LuArrowLeft />
                        {te("goBack")}
                    </Button>
                    <Button asChild variant={onRetry ? "outline" : "default"}>
                        <Link href="/"><LuHouse />{t("backHome")}</Link>
                    </Button>
                </div>
            </div>
        </div>
    );
}
