import { Suspense } from "react";
import { getTranslations } from "next-intl/server";

import DefaultLayout from "@/components/layouts/defaultLayout";

import StydyingPage, { WorkspaceSkeleton } from "@/components/learning/[id]/studyingPage";

import { courseService } from "@/services/course.service";
import PageMessages from "@/components/layouts/pageMessages";

// The lesson workspace is per learner and per request.
export const instant = false;

export async function generateMetadata({ params }) {
    const { id, locale } = await params;
    const t = await getTranslations({ locale, namespace: "learning" });

    const course = await courseService.getDetails({ courseId: id, locale }).catch(() => null);

    if (!course) {
        return {
            title: t("courseNotFound"),
        };
    }

    return {
        title: t("courseMetaTitle", { title: course.title }),
        description: course.description,
    };
}

export default async function Page({ params }) {
    const { id } = await params;

    return (
        <PageMessages namespaces={["learning", "challenge", "workspace"]}>
            <DefaultLayout privatePage enter={false}>
                <Suspense fallback={<WorkspaceSkeleton />}>
                    <StydyingPage
                        params={{ id }}
                    />
                </Suspense>
            </DefaultLayout>
        </PageMessages>
    );
}