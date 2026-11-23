import { getTranslations } from "next-intl/server";
import { Link, redirect } from "@/i18n/navigation";

import MyPosts from "@/components/blog/myPosts";
import { Button } from "@/components/shadcn/button";
import { signInHref, pageWithQuery } from "@/lib/verifyLock";
import { getAuthSession } from "@/lib/session";

import { LuNewspaper, LuPenLine } from "react-icons/lu";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "blog.meta" });
    return { title: t("myPosts"), robots: { index: false } };
}

// Signed-in only, decided per request.
export const instant = false;

export default async function Page({ params, searchParams }) {
    const { locale } = await params;
    const session = await getAuthSession({ soft: true });
    if (!session?.user?.id) redirect({ href: signInHref(pageWithQuery("/blog/me", await searchParams)), locale });
    const t = await getTranslations({ locale, namespace: "blog.feed" });

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            {/* The frame is the shell's; the reading width sits on this holder. */}
            <div className="flex w-full max-w-3xl flex-col gap-6">
                <header className="flex flex-wrap items-center justify-between gap-4">
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{t("myPosts")}</h1>
                    <div className="flex flex-wrap gap-2">
                        <Button asChild variant="outline">
                            <Link href="/blog"><LuNewspaper aria-hidden="true" />{t("title")}</Link>
                        </Button>
                        <Button asChild>
                            <Link href="/blog/new"><LuPenLine aria-hidden="true" />{t("writeAPost")}</Link>
                        </Button>
                    </div>
                </header>
                <MyPosts />
            </div>
        </div>
    );
}
