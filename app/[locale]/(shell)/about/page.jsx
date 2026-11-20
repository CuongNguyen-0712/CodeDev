import { getTranslations } from "next-intl/server";
import { localeAlternates } from "@/lib/localization/alternates";
import AboutPage from "@/components/about/aboutPage";
import { getCatalogStats, getShelfCourses } from "@/lib/cachedData";
import PageMessages from "@/components/layouts/pageMessages";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "about.meta" });

    return {
        title: `${t("title")} | CodeDev`,
        description: t("description"),
        alternates: localeAlternates("/about", locale),
        // Translated in full, so /vi is indexed too (the layout marks other /vi pages noindex).
        robots: { index: true, follow: true },
    };
}

export default async function Page({ params }) {
    const { locale } = await params;
    // Live catalog figures and the course shelf, cached 10 minutes (lib/cachedData); without them
    // the copy still reads.
    const [stats, courses] = await Promise.all([
        getCatalogStats().catch(() => null),
        getShelfCourses(4, locale).catch(() => []),
    ]);

    return (
        <PageMessages namespaces={["about", "landing"]}>
            <AboutPage stats={stats} courses={courses} />
        </PageMessages>
    );
}
