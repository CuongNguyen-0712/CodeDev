import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import SettingsPage, { SettingsPageSkeleton } from "@/components/settings/settingsPage";
import { getAuthSession } from "@/lib/session";
import PageMessages from "@/components/layouts/pageMessages";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "settings.meta" });
    return { title: t("title"), description: t("description") };
}

export const instant = false;

export default async function Page() {
    const session = await getAuthSession({ soft: true });
    const viewerId = session?.user?.id;

    return (
        <PageMessages namespaces={["settings", "onboarding"]}>
            <Suspense fallback={<SettingsPageSkeleton />}>
                <SettingsPage viewerId={viewerId} />
            </Suspense>
        </PageMessages>
    )
}