import { getTranslations } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

import PostEditor from "@/components/blog/postEditor";
import { signInHref, pageWithQuery } from "@/lib/verifyLock";
import { getAuthSession } from "@/lib/session";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "blog.meta" });
    return { title: t("edit"), robots: { index: false } };
}

// Signed-in only, decided per request.
export const instant = false;

export default async function Page({ params, searchParams }) {
    const { id, locale } = await params;
    const session = await getAuthSession({ soft: true });
    if (!session?.user?.id) redirect({ href: signInHref(pageWithQuery(`/blog/edit/${encodeURIComponent(id)}`, await searchParams)), locale });

    return <PostEditor id={id} />;
}
