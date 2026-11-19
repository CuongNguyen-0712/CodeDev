import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

import { getAuthSession } from "@/lib/session";
import { onboardingService } from "@/services/onboarding.service";

import HomePage, { HomePageSkeleton } from "@/components/home/homePage";
import PageMessages from "@/components/layouts/pageMessages";

// The onboarding check redirects before anything is sent, so this page waits for the server
// (docs/rendering-strategy-plan.md, decision on /home).
export const instant = false;

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "home" });
    return {
        title: `${t("metaTitle")} | CodeDev`,
        description: t("metaDescription"),
    };
}

export default async function Page({ params }) {
    const { locale } = await params;
    // Login and signup land here: a learner whose onboarding is not started / in progress is sent
    // to it (skipped and completed are not asked again). Server-side, from the database.
    const session = await getAuthSession({ soft: true });
    if (session?.user?.id && await onboardingService.needsOnboarding({ userId: session.user.id })) {
        redirect({ href: "/onboarding", locale });
    }

    return (
        <PageMessages namespaces={["home", "learning", "onboarding"]}>
            <Suspense fallback={<HomePageSkeleton />}>
                <HomePage viewerId={session?.user?.id} />
            </Suspense>
        </PageMessages>
    );
}
