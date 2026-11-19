import { Suspense } from "react";
import { redirect } from "@/i18n/navigation";

import { getAuthSession } from "@/lib/session";
import { onboardingService } from "@/services/onboarding.service";

import HomePage, { HomePageSkeleton } from "@/components/home/homePage";

// The onboarding check redirects before anything is sent, so this page waits for the server
// (docs/rendering-strategy-plan.md, decision on /home).
export const instant = false;

export async function generateMetadata() {
    return {
        title: 'Home | CodeDev',
        description: 'Your level, the next lesson to open, the courses you are taking and courses picked for you.',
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
        <Suspense fallback={<HomePageSkeleton />}>
            <HomePage viewerId={session?.user?.id} />
        </Suspense>
    );
}
