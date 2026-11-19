import { getTranslations } from "next-intl/server";
import AboutPage from "@/components/about/aboutPage";
import { getCatalogStats, getShelfCourses } from "@/lib/cachedData";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "about.meta" });

    return {
        title: `${t("title")} | CodeDev`,
        description: t("description"),
    };
}

export default async function Page() {
    // Live catalog figures and the course shelf, cached 10 minutes (lib/cachedData); without them
    // the copy still reads.
    const [stats, courses] = await Promise.all([
        getCatalogStats().catch(() => null),
        getShelfCourses().catch(() => []),
    ]);

    return (
        <AboutPage stats={stats} courses={courses} />
    );
}
