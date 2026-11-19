import { getTranslations } from "next-intl/server";
import { localeAlternates } from "@/lib/localization/alternates";
import HelpPage from "@/components/help/helpPage";
import PageMessages from "@/components/layouts/pageMessages";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "help.meta" });

    return {
        title: `${t("title")} | CodeDev`,
        description: t("description"),
        alternates: localeAlternates("/help", locale),
        // Translated in full, so /vi is indexed too (the layout marks other /vi pages noindex).
        robots: { index: true, follow: true },
    };
}

export default function Page() {
    return (
        <PageMessages namespaces={["help"]}>
            <HelpPage />
        </PageMessages>
    );
}