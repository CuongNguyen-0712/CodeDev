import { getTranslations } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

import PostEditor from "@/components/blog/postEditor";
import { getAuthSession } from "@/lib/session";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "blog.meta" });
    return { title: t("edit"), robots: { index: false } };
}

// Signed-in only, decided per request.
export const instant = false;

export default async function Page({ params }) {
    const { id, locale } = await params;
    const session = await getAuthSession({ soft: true });
    if (!session?.user?.id) redirect({ href: "/auth", locale });
    const t = await getTranslations({ locale, namespace: "blog.editor" });

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 lg:pt-10 *:w-full *:max-w-3xl">
            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{t("editTitle")}</h1>
            <PostEditor id={id} />
        </div>
    );
}
