import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import RankingPage, { RankingSkeleton } from "@/components/ranking/rankingPage";
import { getAuthSession } from "@/lib/session";
import PageMessages from "@/components/layouts/pageMessages";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "ranking" });
    return {
        title: `${t("metaTitle")} | CodeDev`,
        description: t("metaDescription"),
    };
}

export const instant = false;

// Suspense: the page reads ?board=&period= with useSearchParams.
export default async function Page() {
    const session = await getAuthSession({ soft: true });
    const viewerId = session?.user?.id;

    return (
        <PageMessages namespaces={["ranking"]}>
            <Suspense fallback={<RankingSkeleton />}>
                <RankingPage viewerId={viewerId} />
            </Suspense>
        </PageMessages>
    );
}
