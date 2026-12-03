// The course page body, without hooks: rendered on the server from the cached public course
// (app/course/[id]) and, for the rare client fallback, by previewPage. Viewer-specific and
// interactive parts are islands (./courseIslands), each behind a small <Suspense>.
import { Suspense } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import { LanguageLogo } from "@/components/ui/languageLogo";
import ExpandableText from "../../ui/expandableText";

import CommentPage from "./commentPage";
import RatingSection from "./ratingSection";
import { BackToCourses, CopyCourseLink, CourseActions, CourseCover, EnrollmentBadge, MobilePurchaseActions } from "./courseIslands";
import { LEVEL_ICON, formatDuration, levelLabel } from "../courseMeta";

import { isPremium, offersOf } from "@/components/commerce/format";
import { DEFAULT_LOCALE } from "@/lib/localization/locale.config";
import { useCommerceFormat } from "@/components/commerce/useCommerceFormat";

import { Avatar, AvatarFallback } from "@/components/shadcn/avatar";
import { Badge } from "@/components/shadcn/badge";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/shadcn/breadcrumb";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/shadcn/collapsible";
import { Separator } from "@/components/shadcn/separator";
import { Skeleton } from "@/components/shadcn/skeleton";

import {
    LuChevronRight,
    LuCirclePlay,
    LuCode,
    LuFileText,
    LuInfo,
    LuSignalLow,
    LuStar,
} from "react-icons/lu";

// `content_type` also carries storage values such as "sanity" (rich text in the CMS),
// so only real lesson formats get a label (a `catalog.contentType` key); everything else reads as a written lesson.
const getLessonFormat = (type) => {
    const lower = String(type || '').toLowerCase();
    if (lower.includes('video')) return { Icon: LuCirclePlay, labelKey: 'video' };
    if (lower.includes('code') || lower.includes('exercise')) return { Icon: LuCode, labelKey: 'code' };
    if (lower.includes('quiz')) return { Icon: LuFileText, labelKey: 'quiz' };
    return { Icon: LuFileText, labelKey: null };
};

const getInitials = (name) => String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase())
    .join('') || '?';

// Prices live in commerce offers (catalog.course.cost is deprecated). `label` is null when the
// course shows no amount (just "Premium"); `t` is the course.detail translator.
export function coursePrice(course, t, { money: formatMoney, points: formatPoints }) {
    const premium = isPremium(course);
    const { money, points } = offersOf(course);
    const amounts = [money && formatMoney(money.amountMinor, money.currency), points && formatPoints(points)].filter(Boolean);
    const label = amounts.length === 2 ? t('priceOr', { money: amounts[0], points: amounts[1] }) : amounts[0] ?? null;
    return { premium, label };
}

/** Sticky top bar with the back button and the breadcrumb. */
export function CourseTopBar({ title, loading = false }) {
    const t = useTranslations("course.detail");
    return (
        <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-2 sm:px-3">
            <BackToCourses />

            <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />

            <Breadcrumb className="min-w-0 flex-1">
                <BreadcrumbList className="flex-nowrap">
                    <BreadcrumbItem className="shrink-0">
                        <BreadcrumbLink asChild>
                            <Link href="/course" className="rounded-sm">{t("breadcrumb")}</Link>
                        </BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem className="min-w-0">
                        {loading ? (
                            <Skeleton className="h-4 w-40" />
                        ) : (
                            <BreadcrumbPage className="truncate font-medium" title={title}>
                                {title || t("fallbackTitle")}
                            </BreadcrumbPage>
                        )}
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            <CopyCourseLink />
        </header>
    );
}

function ActionsSkeleton() {
    const t = useTranslations("course.detail");
    return (
        <div className="flex gap-2" role="status" aria-label={t("loadingActions")}>
            <Skeleton className="h-9 w-40" />
            <Skeleton className="h-9 w-28" />
        </div>
    );
}

function Syllabus({ modules }) {
    const t = useTranslations("course.detail");
    const tCatalog = useTranslations("catalog");
    const totalLessons = modules.reduce((acc, item) => acc + (item.lessons?.length || 0), 0);

    return (
        <section aria-labelledby="course-syllabus-heading" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="course-syllabus-heading" className="text-base font-semibold">{t("syllabus")}</h2>
                <span className="text-xs text-muted-foreground tabular">
                    {t('syllabusCount', { chapters: modules.length, lessons: totalLessons })}
                </span>
            </div>

            {modules.length > 0 ? (
                <ol className="list-none divide-y overflow-hidden rounded-lg border bg-card">
                    {modules.map((item, index) => {
                        const lessons = item.lessons || [];

                        return (
                            <li key={index}>
                                <Collapsible defaultOpen={index === 0}>
                                    <CollapsibleTrigger className="group flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
                                        <LuChevronRight
                                            className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90"
                                            aria-hidden="true"
                                        />
                                        <span className="min-w-0 flex-1">
                                            <span className="block tabular text-xs text-muted-foreground">
                                                {t('chapter', { number: index + 1 })}
                                            </span>
                                            <span className="block text-sm leading-snug font-medium text-foreground">
                                                {item.title}
                                            </span>
                                        </span>
                                        <span className="shrink-0 text-xs text-muted-foreground tabular">
                                            {t('lessonCount', { count: lessons.length })}
                                        </span>
                                    </CollapsibleTrigger>

                                    <CollapsibleContent>
                                        {lessons.length > 0 ? (
                                            <ul className="list-none border-t bg-muted/30 py-1">
                                                {lessons.map((child, idx) => {
                                                    const { Icon: LessonIcon, labelKey } = getLessonFormat(child.content_type);

                                                    return (
                                                        <li key={idx} className="flex min-h-9 items-center gap-3 py-1.5 pr-4 pl-11">
                                                            <LessonIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                                            <span className="w-8 shrink-0 text-xs text-muted-foreground tabular">
                                                                {index + 1}.{idx + 1}
                                                            </span>
                                                            <span className="min-w-0 flex-1 truncate text-[13px] text-foreground" title={child.title}>
                                                                {child.title}
                                                            </span>
                                                            {labelKey && (
                                                                <Badge variant="outline" className="tabular text-muted-foreground max-sm:hidden">
                                                                    {tCatalog(`contentType.${labelKey}`)}
                                                                </Badge>
                                                            )}
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        ) : (
                                            <p className="border-t bg-muted/30 py-3 pr-4 pl-11 text-[13px] text-muted-foreground">
                                                {t('noLessons')}
                                            </p>
                                        )}
                                    </CollapsibleContent>
                                </Collapsible>
                            </li>
                        );
                    })}
                </ol>
            ) : (
                <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                    {t('noChapters')}
                </p>
            )}
        </section>
    );
}

/** Everything inside <main> for a loaded course. */
export function CourseContent({ course, courseId }) {
    const t = useTranslations("course.detail");
    const tCatalog = useTranslations("catalog");
    const tRoot = useTranslations("course");
    const tRatings = useTranslations("course.ratings");
    const format = useFormatter();
    // English is the source text: only another locale can lack a published translation.
    const untranslated = useLocale() !== DEFAULT_LOCALE && course.is_translated === false;
    // No preload() for the cover: the page is 69 KB, so the parser reaches the <img> with the first
    // chunks and the request starts at the same time either way (measured: 650-680 ms on a slow
    // phone, which is the network floor to the image host).
    const modules = Array.isArray(course.modules) ? course.modules : [];
    const prerequisites = Array.isArray(course.prerequisites) ? course.prerequisites : [];
    const LevelIcon = LEVEL_ICON[course.level] || LuSignalLow;
    const { premium, label: priceLabel } = coursePrice(course, t, useCommerceFormat());
    const rating = Number(course.rating || 0);
    const reviews = Number(course.reviews || 0);

    const stats = [
        { key: 'chapters', label: t('stats.chapters'), value: modules.length },
        { key: 'lessons', label: t('stats.lessons'), value: course.lessons ?? 0 },
        { key: 'duration', label: t('stats.duration'), value: formatDuration(tCatalog, course.duration) },
        { key: 'students', label: t('stats.students'), value: format.number(Number(course.students ?? 0)) },
    ];

    return (
        <>
            {/* Course header */}
            <section aria-labelledby="course-title" className="flex flex-col gap-5">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-card">
                        <LanguageLogo src={course.language_logo} size={24} className="size-6 object-contain" />
                    </span>
                    <p className="truncate tabular text-xs text-muted-foreground">
                        {[course.language_name, course.category_name].filter(Boolean).join(' / ') || t('general')}
                    </p>
                </div>

                <div className="space-y-3">
                    <h1 id="course-title" className="text-3xl font-semibold tracking-tight text-balance text-foreground sm:text-4xl">
                        {course.title}
                    </h1>
                    {course.concept && (
                        <ExpandableText clampClass="line-clamp-3" className="max-w-[70ch] text-base leading-relaxed text-muted-foreground">
                            {course.concept}
                        </ExpandableText>
                    )}
                    {untranslated && (
                        <p role="note" className="flex items-start gap-2 text-sm text-muted-foreground">
                            <LuInfo className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                            <span>{tRoot('untranslatedNotice')}</span>
                        </p>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                    {course.level && (
                        <Badge variant="outline" className="text-muted-foreground">
                            <LevelIcon aria-hidden="true" />
                            {levelLabel(tCatalog, course.level)}
                        </Badge>
                    )}
                    {premium ? (
                        <Badge variant="outline">
                            {priceLabel === null ? tCatalog('access.premium') : <>{tCatalog('access.premium')} · <span className="tabular">{priceLabel}</span></>}
                        </Badge>
                    ) : (
                        <Badge variant="success">{tCatalog("access.free")}</Badge>
                    )}
                    <Suspense fallback={null}>
                        <EnrollmentBadge courseId={courseId} />
                    </Suspense>
                    {/* The learners' average, sent only from 3 ratings on (migration 20261103_013). */}
                    {rating > 0 ? (
                        <span
                            className="ml-1 flex items-center gap-1 text-xs font-medium text-foreground tabular"
                            title={tRatings('ratedOutOf', { rating: rating.toFixed(1) })}
                        >
                            <LuStar className="size-3.5 text-xp fill-xp/20" aria-hidden="true" />
                            <span className="sr-only">{tRatings("rating")}</span>
                            {rating.toFixed(1)}
                            {reviews > 0 && (
                                <span className="font-normal text-muted-foreground">{t('ratingCount', { count: reviews })}</span>
                            )}
                        </span>
                    ) : (
                        <span className="ml-1 text-xs text-muted-foreground">{t("noRatings")}</span>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <Suspense fallback={<ActionsSkeleton />}>
                        <CourseActions courseId={courseId} />
                    </Suspense>
                </div>

                <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-4">
                    {stats.map((stat) => (
                        <div key={stat.key} className="bg-card px-4 py-3">
                            <dt className="text-xs text-muted-foreground">{stat.label}</dt>
                            <dd className="text-lg font-medium tabular">{stat.value}</dd>
                        </div>
                    ))}
                </dl>
            </section>

            <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-12">
                {/* Course info, first on phones so it sits under the header */}
                {/* Tablets: cover and details side by side, so a full-width 16:9 cover does not push the course down. */}
                <aside className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:order-last lg:sticky lg:top-16 lg:flex lg:flex-col lg:items-stretch lg:self-start" aria-label={t("info")}>
                    {course.image && <CourseCover src={course.image} />}

                    {/* Level, language, category and price are already in the header badges. */}
                    <div className="rounded-lg border bg-card">
                        <div className="flex items-center gap-3 px-4 py-3">
                            <Avatar className="size-9">
                                <AvatarFallback className="bg-primary-soft tabular text-xs font-semibold text-primary-soft-foreground">
                                    {getInitials(course.instructor)}
                                </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                                <h2 className="text-xs text-muted-foreground">{tRoot("instructor")}</h2>
                                <p className="truncate text-sm font-semibold" title={course.instructor}>
                                    {course.instructor || t("notAssigned")}
                                </p>
                            </div>
                        </div>
                    </div>

                    {prerequisites.length > 0 && (
                        // A list, not chips: long course titles wrap inside the card instead of overflowing the row.
                        <section aria-labelledby="course-prerequisites-heading" className="rounded-lg border bg-card px-4 py-3">
                            <h2 id="course-prerequisites-heading" className="text-xs text-muted-foreground">
                                {t('prerequisites')}
                            </h2>
                            <ul className="mt-2 flex list-none flex-col gap-1 p-0">
                                {prerequisites.map((item) => (
                                    <li key={item.id}>
                                        <Link
                                            href={`/course/${item.id}`}
                                            className="group/prereq flex items-start gap-1.5 rounded-sm py-1 text-sm font-medium text-foreground outline-none hover:text-primary-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
                                        >
                                            <span className="min-w-0 flex-1 text-pretty">{item.title}</span>
                                            <LuChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover/prereq:translate-x-0.5" aria-hidden="true" />
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                </aside>

                <div className="flex min-w-0 flex-col gap-10">
                    <section aria-labelledby="course-about-heading" className="space-y-3">
                        <h2 id="course-about-heading" className="text-base font-semibold">{t("about")}</h2>
                        {course.description ? (
                            <ExpandableText clampClass="line-clamp-6" className="max-w-[70ch] text-sm leading-relaxed whitespace-pre-line text-foreground">
                                {course.description}
                            </ExpandableText>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                {t('noDescription')}
                            </p>
                        )}
                    </section>

                    <Syllabus modules={modules} />

                    <Suspense fallback={null}>
                        <RatingSection courseId={courseId} />
                    </Suspense>

                    <Suspense fallback={null}>
                        <CommentPage courseId={courseId} />
                    </Suspense>
                </div>
            </div>
        </>
    );
}

/**
 * Bottom bar on phones: title, price and the live purchase action(s). It is the frame's last child
 * and sticks to the bottom of the scroller, so it never covers the page's end and needs no guessed
 * padding; a premium course has two actions (buy, redeem) and each takes a full row.
 */
export function CourseMobileBar({ course, courseId }) {
    const t = useTranslations("course.detail");
    const tCatalog = useTranslations("catalog");
    const { premium, label: priceLabel } = coursePrice(course, t, useCommerceFormat());
    return (
        <div className="sticky bottom-0 z-30 mt-auto flex w-full shrink-0 flex-col gap-2 border-t bg-background px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:hidden">
            <div className="flex min-w-0 items-baseline justify-between gap-3">
                <p className="min-w-0 truncate text-xs font-semibold text-foreground">{course.title}</p>
                <p className="shrink-0 text-xs text-muted-foreground">{premium ? (priceLabel ?? tCatalog('access.premium')) : t('free')}</p>
            </div>
            {/* The signed-in states render as `contents` (one child per action), the signed-out state as a
                flex-wrap row: a full-width button takes its own row either way. */}
            <div className="flex flex-col gap-2 [&_a]:w-full [&_button]:w-full">
                <Suspense fallback={<Skeleton className="h-9 w-full" />}>
                    <MobilePurchaseActions courseId={courseId} />
                </Suspense>
            </div>
        </div>
    );
}

/** Page frame: top bar, main column and, on phones, the bottom bar. */
export function CoursePageFrame({ title, loading, children, mobileBar = null }) {
    return (
        <div className="flex min-h-full w-full flex-col bg-background">
            <CourseTopBar title={title} loading={loading} />
            <main className="mx-auto flex w-full max-w-6xl flex-col px-4 pt-6 pb-10 sm:px-6 sm:pb-12 lg:pt-10">
                {children}
            </main>
            {mobileBar}
        </div>
    );
}
