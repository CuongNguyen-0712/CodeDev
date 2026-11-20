import { getTranslations } from "next-intl/server";
import { localeAlternates } from "@/lib/localization/alternates";

import IndexPage from "@/components/index"

import { getCatalogStats, getShelfCourses } from "@/lib/cachedData"
import PageMessages from "@/components/layouts/pageMessages";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "landing.meta" });

    return {
        title: `CodeDev | ${t("title")}`,
        description: t("description"),
        alternates: localeAlternates("/", locale),
        // Translated in full, so /vi is indexed too (the layout marks other /vi pages noindex).
        robots: { index: true, follow: true },
    };
}

export default async function Page({ params }) {
    const { locale } = await params;
    // Catalog figures and the course shelf, cached 10 minutes (lib/cachedData), so the page is part
    // of the static shell. Without the database (a build machine, an outage) the copy still reads.
    const [stats, courses] = await Promise.all([
        getCatalogStats().catch(() => null),
        getShelfCourses(4, locale).catch(() => []),
    ]);

    return (
        <PageMessages namespaces={["landing"]}>
            <IndexPage stats={stats} courses={courses} />
        </PageMessages>
    )
}
