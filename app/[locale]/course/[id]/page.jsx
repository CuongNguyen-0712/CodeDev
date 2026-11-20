import { Suspense } from "react"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"

import PreviewPage, { CoursePreviewSkeleton } from "@/components/course/params/previewPage"
import { CourseContent, CourseMobileBar, CoursePageFrame } from "@/components/course/params/courseContent"

import { courseQueries } from "@/queries/course.query"
import { courseExists, getPrerenderedCourseIds, getPublicCourse } from "@/lib/cachedData"
import { dehydrateCached } from "@/lib/hydrate"
import { cacheTags } from "@/lib/pageCache"
import { localeAlternates } from "@/lib/localization/alternates"
import { isSourceLocale } from "@/db/localization.db"

import DefaultLayout from "@/components/layouts/defaultLayout";
import PageMessages from "@/components/layouts/pageMessages";

import { HydrationBoundary } from "@tanstack/react-query";

// ISR: the page holds only the public course (same for everyone, 'use cache' in lib/cachedData), so
// one copy serves every visitor. The viewer's enrolment, progress and ownership load in the browser
// (hooks/useCourseDetails). Writes mark it stale at once (lib/pageCache).

// `params` stays outside <Suspense>: the docs suggest awaiting it inside one for an instant first
// visit to an unlisted id, but a <Suspense> around the main content shows it late (measured on
// /course, docs/rendering-strategy-plan.md). `instant = false` only turns that check off.
export const instant = false;

// The newest courses are built ahead; any other is generated on its first visit, then cached (its
// own ISR entry, because `params` is awaited outside <Suspense>). Course cards prefetch them.
export async function generateStaticParams() {
    return (await getPrerenderedCourseIds()).map((id) => ({ id }));
}

const loadCourse = (id, locale) => getPublicCourse(id, locale);

export async function generateMetadata({ params }) {
    const { id, locale } = await params;
    const t = await getTranslations({ locale, namespace: "course.detail" });

    const course = await loadCourse(id, locale).catch(() => null);

    if (!course) {
        return {
            title: t("notFoundTitle"),
        };
    }

    // A /vi page is its own indexable page only with a published translation; the English page then
    // lists it too (hreflang goes both ways). Cached reads: no cookies()/headers(), the route stays partial.
    // shortcut: only "vi" is checked for the English page's alternates, extend when a locale is added.
    const translated = isSourceLocale(locale) ? await loadCourse(id, "vi").then((c) => c?.is_translated, () => false) : course.is_translated;
    const seo = translated ? { alternates: localeAlternates(`/course/${id}`, locale), ...(!isSourceLocale(locale) && { robots: { index: true, follow: true } }) } : {};

    return {
        title: t("pageTitle", { title: course.title }),
        description: course.description,
        ...seo,
    };
}

export default async function Page({ params }) {
    const { id, locale } = await params

    // undefined = the lookup failed (the client shows Retry); null = not published.
    const data = await loadCourse(id, locale).catch((error) => {
        console.error("Failed to prefetch course details:", error);
        return undefined;
    });

    // Unknown or deleted: a real 404. Unpublished: still open to the learners who own it, so the
    // browser asks again with their session (the API decides).
    if (data === null && !(await courseExists(id).catch(() => true))) notFound();

    // TanStack's dehydrate() reads the clock, which a prerender rejects (lib/hydrate).
    const state = await dehydrateCached(
        data ? [{ queryKey: courseQueries.details(id, locale).queryKey, data }] : [],
        { tags: [cacheTags.course(id)] }
    );

    // Published: the page is rendered here, on the server; only the islands are client code.
    // Otherwise the client fallback fetches it with the viewer's session.
    return (
        <PageMessages namespaces={["course", "commerce"]}>
            <DefaultLayout>
                <HydrationBoundary state={state}>
                    {data ? (
                        <CoursePageFrame title={data.title} mobileBar={<CourseMobileBar course={data} courseId={id} />}>
                            <CourseContent course={data} courseId={id} />
                        </CoursePageFrame>
                    ) : (
                        <Suspense fallback={<CoursePreviewSkeleton />}>
                            <PreviewPage params={{ id }} />
                        </Suspense>
                    )}
                </HydrationBoundary>
            </DefaultLayout>
        </PageMessages>
    )
}
