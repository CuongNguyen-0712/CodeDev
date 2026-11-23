'use client';

import { signInHref } from "@/lib/verifyLock";
import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { useSearchParams } from 'next/navigation';
import { LuHouse, LuInfo, LuRefreshCw, LuTriangleAlert } from 'react-icons/lu';

import { Button } from '@/components/shadcn/button';

// Codes with copy in `auth.errorPage.codes`; any other value in ?error= shows Default.
const ERROR_CODES = ["ProviderUnavailable", "Configuration", "AccessDenied", "Verification", "Callback", "SessionInvalid", "SessionRevoked", "OAuthSignin", "OAuthCallback", "OAuthAccountNotLinked", "OAuthEmailUnverified", "OAuthAccountInUse", "LinkExpired", "CredentialsSignin", "SessionRequired", "SessionExpired"];

export default function ErrorPage() {
    const t = useTranslations("auth.errorPage");
    const tAuth = useTranslations("auth");

    const searchParams = useSearchParams();
    const error = searchParams.get('error');

    const code = ERROR_CODES.includes(error) ? error : "Default";

    return (
        <main className="flex min-h-dvh w-full items-center justify-center bg-background px-4 py-16 sm:px-6">
            <div className="flex w-full max-w-md flex-col items-start gap-5">
                <span className="flex shrink-0 text-destructive">
                    <LuTriangleAlert className="size-5" aria-hidden="true" />
                </span>

                <div className="flex flex-col gap-2">
                    <p className="text-sm text-muted-foreground">{t("problem")}</p>
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                        {t(`codes.${code}.title`)}
                    </h1>
                    <p className="text-sm leading-relaxed text-muted-foreground">{t(`codes.${code}.desc`)}</p>
                </div>

                <div className="flex w-full items-start gap-2.5 rounded-lg border bg-muted/40 p-3 text-sm">
                    <LuInfo className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <p className="text-foreground">{t(`codes.${code}.tip`)}</p>
                </div>

                {error && (
                    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {t("code")}
                        <code className="rounded-sm border bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                            {error}
                        </code>
                    </p>
                )}

                <div className="flex flex-wrap gap-2">
                    <Button asChild>
                        <Link href={signInHref(searchParams.get("next"))}>
                            <LuRefreshCw />
                            {t("tryAgain")}
                        </Link>
                    </Button>
                    <Button asChild variant="outline">
                        <Link href="/">
                            <LuHouse />
                            {tAuth("backToHome")}
                        </Link>
                    </Button>
                </div>
            </div>
        </main>
    );
}
