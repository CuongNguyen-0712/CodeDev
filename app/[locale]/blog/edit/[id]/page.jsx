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

    return <PostEditor id={id} />;
}
