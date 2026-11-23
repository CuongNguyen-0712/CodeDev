import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingRedirect } from "@/components/ui/loading";

import OnboardingPage from "@/components/onboarding/onboardingPage";

import DefaultLayout from "@/components/layouts/defaultLayout";
import PageMessages from "@/components/layouts/pageMessages";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "onboarding.meta" });

    return {
        title: `${t("title")} | CodeDev`,
        description: t("description"),
    };
}

export default function Page() {
    return (
        <PageMessages namespaces={["auth", "onboarding"]}>
            <Suspense fallback={<LoadingRedirect />}>
                <DefaultLayout privatePage>
                    <main className="w-full">
                        <OnboardingPage />
                    </main>
                </DefaultLayout>
            </Suspense>
        </PageMessages>
    );
}
