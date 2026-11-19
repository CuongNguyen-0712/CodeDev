import { getTranslations } from "next-intl/server";
import HelpPage from "@/components/help/helpPage";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "help.meta" });

    return {
        title: `${t("title")} | CodeDev`,
        description: t("description"),
    };
}

export default function Page() {
    return (
        <HelpPage />
    );
}