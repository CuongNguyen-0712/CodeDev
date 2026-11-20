'use client'
import { useState, useEffect, useRef, useTransition } from "react"
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";

import { ErrorReload } from "../../ui/error";

import { useQuery } from "@tanstack/react-query";
import { userQueries } from "@/queries/user.query";
import { useSession } from "next-auth/react";
import { useRouterActions } from "@/router/useRouterActions";
import { recordLessonVisitAction } from "@/actions/course.actions";
import { callWithAuthRetry } from "@/lib/actionResult";
import useViewport from "@/hooks/useViewport";
import { cn } from "@/lib/utils";

import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/shadcn/collapsible";
import { Progress } from "@/components/shadcn/progress";
import { ScrollArea } from "@/components/shadcn/scroll-area";
import { Separator } from "@/components/shadcn/separator";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/shadcn/sheet";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/shadcn/tooltip";

import LearningLesson from "./lessons";
import { LevelPointsChip } from "@/components/ui/level";
import NotificationCenter from "@/components/ui/notificationCenter";
import { SignedIn } from "@/components/auth/signedIn";

import {
    LuArrowLeft,
    LuChevronRight,
    LuCircle,
    LuCircleCheck,
    LuCircleDot,
    LuExternalLink,
    LuInfo,
    LuLoaderCircle,
    LuLock,
    LuPanelLeftClose,
    LuPanelLeftOpen,
    LuRefreshCw,
    LuX,
} from "react-icons/lu";

export function WorkspaceSkeleton() {
    return (
        <div className="flex h-screen flex-col bg-background text-foreground [&>*]:![animation:none]" aria-hidden="true">
            <header className="flex h-14 shrink-0 items-center justify-between border-b px-4">
                <div className="flex items-center gap-3">
                    <Skeleton className="size-8 rounded-md" />
                    <Skeleton className="size-7 rounded-md" />
                    <Skeleton className="h-4 w-48" />
                </div>
                <div className="flex items-center gap-2">
                    <Skeleton className="h-8 w-20 rounded-md" />
                    <Skeleton className="size-8 rounded-full" />
                </div>
            </header>
            <div className="flex min-h-0 flex-1">
                <aside className="hidden w-72 shrink-0 border-r bg-card p-4 md:block xl:w-80">
                    <div className="space-y-4">
                        <Skeleton className="h-4 w-24" />
                        <div className="space-y-3">
                            {[0, 1, 2, 3].map((i) => (
                                <div key={i} className="space-y-2">
                                    <Skeleton className="h-4 w-3/4" />
                                    <Skeleton className="h-3 w-full" />
                                    <Skeleton className="h-3 w-5/6" />
                                </div>
                            ))}
                        </div>
                    </div>
                </aside>
                <main className="min-w-0 flex-1 p-6 sm:p-10">
                    <div className="mx-auto w-full max-w-3xl space-y-4">
                        <Skeleton className="h-3 w-32" />
                        <Skeleton className="h-8 w-3/4" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-5/6" />
                        <Skeleton className="mt-8 h-64 w-full rounded-lg" />
                    </div>
                </main>
            </div>
        </div>
    );
}

function LessonStatusIcon({ status, locked }) {
    if (locked) return <LuLock className="size-3.5 text-muted-foreground" aria-hidden="true" />;
    if (status === 'completed') return <LuCircleCheck className="size-3.5 text-success" aria-hidden="true" />;
    if (status === 'in_progress') return <LuCircleDot className="size-3.5 text-primary-ink" aria-hidden="true" />;
    return <LuCircle className="size-3.5 text-muted-foreground" aria-hidden="true" />;
}

// Pass rates a course with completion_rules needs on top of finishing every lesson
// (public.course_completion_status). null for courses that only need the lessons.
function CompletionRequirements({ completion, completedLessons, totalLessons }) {
    const t = useTranslations("learning.syllabus.requirements");

    if (!completion) return null;

    const rows = [
        { key: 'quiz', ...completion.quiz },
        { key: 'coding', ...completion.coding },
    ].filter((row) => row.total > 0);
    const hard = completion.hard || {};
    const rateMet = (row) => row.passed * 100 >= row.minPercent * row.total;

    const items = [
        { key: 'lessons', label: t('lessons'), passed: completedLessons, total: totalLessons, met: totalLessons > 0 && completedLessons >= totalLessons },
        ...rows.map((row) => ({ key: row.key, label: t(row.key, { percent: row.minPercent }), passed: row.passed, total: row.total, met: rateMet(row) })),
        ...(hard.required > 0 ? [{ key: 'hard', label: t('hard'), passed: hard.passed, total: hard.required, met: hard.passed >= hard.required }] : []),
    ];

    return (
        <section aria-labelledby="completion-heading" className="shrink-0 border-t p-3 text-xs">
            <div className={cn('space-y-2.5 rounded-lg border p-3', completion.met ? 'border-success/25 bg-success-soft' : 'bg-muted/50')}>
                <h3 id="completion-heading" className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
                    {completion.met
                        ? <LuCircleCheck className="size-4 text-success" aria-hidden="true" />
                        : <LuCircle className="size-4 text-muted-foreground" aria-hidden="true" />}
                    {t("title")}
                </h3>
                <ul className="list-none space-y-2">
                    {items.map((item) => (
                        <li key={item.key} className="space-y-1">
                            <span className={cn('flex justify-between gap-2', item.met ? 'text-success' : 'text-muted-foreground')}>
                                <span>{item.label}</span>
                                <span className="tabular font-medium">{item.passed}/{item.total}</span>
                            </span>
                            <Progress
                                value={item.total > 0 ? Math.min(100, (item.passed / item.total) * 100) : 0}
                                className={cn('h-1', item.met ? 'bg-success/20 [&>*]:bg-success' : 'bg-primary/15')}
                                aria-hidden="true"
                            />
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}

function SyllabusPanel({
    data,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
    allLessons,
    selectedData,
    setSelectedData,
    isLessonUnlocked,
    onSelectLesson,
    completedLessonsCount,
    totalLessonsCount,
    onClose = null,
}) {
    const t = useTranslations("learning.syllabus");
    const tStudying = useTranslations("learning.studying");

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b pr-2 pl-4">
                <h2 className="text-sm font-semibold">{t("title")}</h2>
                <div className="flex items-center gap-1">
                    {/* Lesson progress lives in the top bar; the header names the chapters instead. */}
                    {data?.modules?.length > 0 && (
                        <span className="mr-1 text-xs text-muted-foreground tabular">
                            {t("chapterCount", { count: data.modules.length })}
                        </span>
                    )}
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                className="text-muted-foreground"
                                onClick={() => refetch()}
                                disabled={isFetching}
                                aria-label={t("refreshLabel")}
                            >
                                <LuRefreshCw className={cn(isFetching && 'animate-spin')} />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("refresh")}</TooltipContent>
                    </Tooltip>
                    {onClose && (
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground"
                            onClick={onClose}
                            aria-label={t("close")}
                        >
                            <LuX />
                        </Button>
                    )}
                </div>
            </div>

            {/* Only in the sheet (phones and tablets), where the top bar's progress is hidden or covered. */}
            {onClose && totalLessonsCount > 0 && (
                <div className="shrink-0 space-y-1.5 border-b px-4 py-3">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-medium text-primary-soft-foreground">{tStudying("courseProgress")}</span>
                        <span className="font-semibold text-primary-ink tabular">
                            {Math.round((completedLessonsCount / totalLessonsCount) * 100)}%
                        </span>
                    </div>
                    <Progress value={(completedLessonsCount / totalLessonsCount) * 100} className="h-1.5 bg-primary/15" aria-label={tStudying("courseProgress")} />
                </div>
            )}

            <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:block!">
                <nav aria-label={t("navLabel")} className="p-2">
                    {isLoading ? (
                        <div className="space-y-3 p-2">
                            {[0, 1, 2].map((index) => (
                                <div key={index} className="space-y-2">
                                    <Skeleton className="h-4 w-3/4" />
                                    <Skeleton className="h-3 w-full" />
                                    <Skeleton className="h-3 w-5/6" />
                                </div>
                            ))}
                        </div>
                    ) : isError ? (
                        <ErrorReload data={error} refetch={refetch} compact />
                    ) : data?.modules?.length > 0 ? (
                        <ol className="list-none space-y-1">
                            {data.modules.map((module, index) => {
                                const isModuleOpen = selectedData?.module === module.id;
                                const lessons = module.lessons || [];
                                const completedInModule = lessons.filter(l => l.status === 'completed').length;
                                const moduleDone = lessons.length > 0 && completedInModule === lessons.length;
                                const hasCurrent = lessons.some((l) => l.id === selectedData?.lesson);

                                return (
                                    <li key={module.id || index}>
                                        <Collapsible
                                            open={isModuleOpen}
                                            onOpenChange={(open) => setSelectedData(prev => ({
                                                ...prev,
                                                module: open ? module.id : null,
                                            }))}
                                        >
                                            <CollapsibleTrigger className="group flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-left hover:bg-muted">
                                                <span
                                                    className={cn(
                                                        'mt-px flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular',
                                                        moduleDone ? 'border-success/25 bg-success-soft text-success'
                                                            : hasCurrent ? 'border-primary/25 bg-primary-soft text-primary-ink'
                                                                : 'bg-background text-muted-foreground'
                                                    )}
                                                    aria-hidden="true"
                                                >
                                                    {moduleDone ? <LuCircleCheck className="size-3.5" /> : index + 1}
                                                </span>
                                                <span className="min-w-0 flex-1">
                                                    <span className="sr-only">{t("chapterN", { number: index + 1 })}</span>
                                                    <span className="block text-[13px] leading-snug font-medium text-foreground">
                                                        {module.title}
                                                    </span>
                                                    <span className="block text-xs text-muted-foreground tabular">
                                                        {t("lessonProgress", { done: completedInModule, total: lessons.length })}
                                                    </span>
                                                </span>
                                                <LuChevronRight
                                                    className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90"
                                                    aria-hidden="true"
                                                />
                                            </CollapsibleTrigger>

                                            <CollapsibleContent>
                                                <ul className="mt-0.5 mb-2 ml-[1.1875rem] list-none space-y-0.5 border-l pl-2">
                                                    {lessons.map((lesson, lIndex) => {
                                                        const isCurrent = selectedData?.lesson === lesson.id;
                                                        const overallIndex = allLessons.findIndex(l => l.id === lesson.id);
                                                        const isLocked = !isLessonUnlocked(lesson, overallIndex);
                                                        const hasChallenges = lesson.challenges?.length > 0;
                                                        const challengeKind = lesson.challenges?.some(c => c?.type && c.type !== 'quiz') ? 'code' : 'quiz';

                                                        return (
                                                            <li key={lesson.id || lIndex}>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => !isLocked && onSelectLesson(lesson, module.id)}
                                                                    disabled={isLocked}
                                                                    aria-current={isCurrent ? 'step' : undefined}
                                                                    title={isLocked ? t("lockedTitle") : lesson.title}
                                                                    className={cn(
                                                                        'relative flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-foreground/85 hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-transparent',
                                                                        isCurrent && 'bg-primary-soft font-medium text-primary-soft-foreground hover:bg-primary-soft hover:text-primary-soft-foreground before:absolute before:inset-y-1.5 before:-left-[0.5625rem] before:w-0.5 before:rounded-full before:bg-primary'
                                                                    )}
                                                                >
                                                                    <LessonStatusIcon status={lesson.status} locked={isLocked} />
                                                                    <span className="w-4 shrink-0 text-xs text-muted-foreground tabular">
                                                                        {lIndex + 1}
                                                                    </span>
                                                                    <span className="min-w-0 flex-1 truncate">{lesson.title}</span>
                                                                    {hasChallenges && (
                                                                        <Badge variant={challengeKind === 'code' ? 'info' : 'muted'} className="h-4 px-1 text-[0.6875rem]" title={challengeKind === 'code' ? t("kindCodeTitle") : t("kindQuizTitle")}>
                                                                            {challengeKind === 'code' ? t("kindCode") : t("kindQuiz")}
                                                                        </Badge>
                                                                    )}
                                                                    <span className="sr-only">
                                                                        {isLocked ? t('locked') : lesson.status === 'completed' ? t('completed') : lesson.status === 'in_progress' ? t('inProgress') : ''}
                                                                    </span>
                                                                </button>
                                                            </li>
                                                        );
                                                    })}
                                                </ul>
                                            </CollapsibleContent>
                                        </Collapsible>
                                    </li>
                                );
                            })}
                        </ol>
                    ) : (
                        <p className="px-2 py-6 text-center text-sm text-muted-foreground">
                            {t("empty")}
                        </p>
                    )}
                </nav>
            </ScrollArea>
            <CompletionRequirements
                completion={data?.completion}
                completedLessons={completedLessonsCount}
                totalLessons={totalLessonsCount}
            />
        </div>
    );
}

export default function StudyingPage({ params }) {
    const t = useTranslations("learning.studying");
    const tSyllabus = useTranslations("learning.syllabus");
    const { navigate } = useRouterActions();
    const { status } = useSession();
    const viewport = useViewport();
    const isCompact = viewport.width > 0 && viewport.width < 1024;

    const [desktopSyllabus, setDesktopSyllabus] = useState(true);
    const [mobileSyllabus, setMobileSyllabus] = useState(false);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const [isNavigating, startTransition] = useTransition();

    const {
        data,
        isLoading,
        isError,
        error,
        refetch,
        isFetching,
    } = useQuery(userQueries.learningProgress(status, params.id, useLocale()));

    const [selectedData, setSelectedData] = useState(null);

    // Compute all flat lessons and stats
    const allLessons = data?.modules?.flatMap(module =>
        (module.lessons || []).map(lesson => ({
            ...lesson,
            module_id: module.id,
            module_title: module.title,
        }))
    ) || [];

    const completedLessonsCount = allLessons.filter(l => l.status === 'completed').length;
    const totalLessonsCount = allLessons.length;
    const totalChallengesCount = allLessons.reduce((acc, l) => acc + (l.challenges?.length || 0), 0);
    const progressPercent = totalLessonsCount > 0
        ? Math.round((completedLessonsCount / totalLessonsCount) * 100)
        : 0;

    const getCurrentLesson = (courseData) => {
        if (!courseData?.modules?.length) return null;

        const lessons = courseData.modules
            .flatMap(module => module.lessons || [])
            .filter(lesson => lesson.status !== 'enrolled')
            .sort((a, b) => new Date(b.last_seen || 0) - new Date(a.last_seen || 0));

        const targetLesson = lessons[0] || courseData.modules[0]?.lessons?.[0];

        if (!targetLesson) return null;

        // Find module ID
        const parentModule = courseData.modules.find(m =>
            m.lessons?.some(l => l.id === targetLesson.id)
        );

        return {
            module: parentModule?.id ?? targetLesson.module_id ?? null,
            lesson: targetLesson.id,
            status: targetLesson.status
        };
    };

    const searchParams = useSearchParams();
    const lessonParam = searchParams.get('lesson');

    // `?lesson=<id>` (other params kept). Changing lessons drops the `#challenge-…` hash.
    const lessonUrl = (lessonId, hash = '') => {
        const query = new URLSearchParams(searchParams.toString());
        query.set('lesson', String(lessonId));
        return `${window.location.pathname}?${query.toString()}${hash}`;
    };

    const isLessonUnlocked = (lesson, indexInAll) => {
        if (!lesson) return false;
        // First lesson of the whole course is always unlocked
        if (indexInAll === 0) return true;
        return lesson.status === 'completed' || lesson.status === 'in_progress';
    };

    // `?lesson=` is the source of truth for the open lesson, so refresh, shared links and
    // back/forward all land on it. A missing, unknown or locked lesson falls back to the resume
    // point (latest last_seen) and the URL is corrected in place. The selection is adjusted during
    // render whenever the data or the param changes (refetches also refresh the lesson status).
    const urlLessonIndex = data && lessonParam ? allLessons.findIndex((l) => String(l.id) === lessonParam) : -1;
    const urlLesson = urlLessonIndex >= 0 ? allLessons[urlLessonIndex] : null;
    const urlLessonOpen = isLessonUnlocked(urlLesson, urlLessonIndex);

    const [syncedWith, setSyncedWith] = useState(null);
    if (data && (syncedWith?.data !== data || syncedWith?.lessonParam !== lessonParam)) {
        setSyncedWith({ data, lessonParam });
        if (!urlLessonOpen) {
            const fallback = getCurrentLesson(data);
            if (fallback) setSelectedData(fallback);
        } else if (String(selectedData?.lesson) !== String(urlLesson.id)) {
            setSelectedData({ module: urlLesson.module_id, lesson: urlLesson.id, status: urlLesson.status });
        } else if (selectedData.status !== urlLesson.status) {
            setSelectedData((prev) => ({ ...prev, status: urlLesson.status }));
        }
    }

    // The URL correction for the fallback touches history, not React state, so it stays an effect.
    useEffect(() => {
        if (!data || urlLessonOpen) return;
        const fallback = getCurrentLesson(data);
        if (!fallback) return;
        // Native history calls are synced by the Next.js router without a server round trip.
        const keepHash = lessonParam ? '' : window.location.hash;
        window.history.replaceState(null, '', lessonUrl(fallback.lesson, keepHash));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data, lessonParam]);

    // Leaving the compact layout closes the syllabus sheet (adjusted during render).
    const [wasCompact, setWasCompact] = useState(isCompact);
    if (wasCompact !== isCompact) {
        setWasCompact(isCompact);
        if (!isCompact) setMobileSyllabus(false);
    }

    const handleSelectLesson = (lesson, moduleId) => {
        if (!lesson) return;
        const lessonIndex = allLessons.findIndex(l => l.id === lesson.id);
        const isUnlocked = isLessonUnlocked(lesson, lessonIndex);
        if (!isUnlocked) return;

        // A history entry per lesson: the browser Back button returns to the previous lesson.
        if (String(lesson.id) !== lessonParam) {
            window.history.pushState(null, '', lessonUrl(lesson.id));
        }

        setSelectedData({
            module: moduleId,
            lesson: lesson.id,
            status: lesson.status,
        });

        setMobileSyllabus(false);
    };

    const currentLessonIndex = allLessons.findIndex(l => l.id === selectedData?.lesson);
    const currentLesson = currentLessonIndex >= 0 ? allLessons[currentLessonIndex] : null;
    const prevLesson = currentLessonIndex > 0 ? allLessons[currentLessonIndex - 1] : null;
    const nextLesson = currentLessonIndex >= 0 && currentLessonIndex < allLessons.length - 1
        ? allLessons[currentLessonIndex + 1]
        : null;

    const isPrevUnlocked = prevLesson ? isLessonUnlocked(prevLesson, currentLessonIndex - 1) : false;
    const isNextUnlocked = nextLesson ? isLessonUnlocked(nextLesson, currentLessonIndex + 1) : false;
    const isCurrentLessonLocked = selectedData ? !isLessonUnlocked(selectedData, currentLessonIndex) : false;

    const currentModuleIndex = data?.modules?.findIndex(m => m.id === currentLesson?.module_id) ?? -1;

    // Course history: every lesson the learner opens becomes the resume point on the server.
    const lastRecordedRef = useRef(null);
    useEffect(() => {
        const lessonId = selectedData?.lesson;
        if (status !== 'authenticated' || !lessonId || isCurrentLessonLocked) return;
        if (lastRecordedRef.current === String(lessonId)) return;

        lastRecordedRef.current = String(lessonId);
        callWithAuthRetry(() => recordLessonVisitAction({ courseId: params.id, lessonId })).catch(() => {
            lastRecordedRef.current = null;
        });
    }, [selectedData?.lesson, status, isCurrentLessonLocked, params.id]);

    const handleToggleSyllabus = () => {
        if (isCompact) {
            setMobileSyllabus(prev => !prev);
        } else {
            setDesktopSyllabus(prev => !prev);
        }
    };

    const isSyllabusVisible = isCompact ? mobileSyllabus : desktopSyllabus;

    const syllabusProps = {
        data,
        isLoading,
        isError,
        error,
        refetch,
        isFetching,
        allLessons,
        selectedData,
        setSelectedData,
        isLessonUnlocked,
        onSelectLesson: handleSelectLesson,
        completedLessonsCount,
        totalLessonsCount,
    };

    return (
        <div className="flex h-dvh w-full min-w-0 flex-col bg-background">
            {/* Workspace bar */}
            <header className="flex h-12 shrink-0 items-center gap-2 border-b px-2 sm:px-3">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button variant="ghost" size="icon-sm" onClick={() => navigate({ path: '/learning' })} aria-label={t("backToList")}>
                            <LuArrowLeft />
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">{t("backToList")}</TooltipContent>
                </Tooltip>

                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={handleToggleSyllabus}
                            aria-label={isSyllabusVisible ? t("hideSyllabus") : t("showSyllabus")}
                            aria-pressed={isSyllabusVisible}
                        >
                            {isSyllabusVisible ? <LuPanelLeftClose /> : <LuPanelLeftOpen />}
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">{isSyllabusVisible ? t("hideSyllabus") : t("showSyllabus")}</TooltipContent>
                </Tooltip>

                <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />

                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={data?.language_logo || '/image/static/default.svg'}
                        alt=""
                        width={18}
                        height={18}
                        className="size-[18px] shrink-0 object-contain max-sm:hidden"
                        onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = '/image/static/default.svg';
                        }}
                    />
                    {isLoading ? (
                        <Skeleton className="h-4 w-48" />
                    ) : (
                        <p className="truncate text-sm font-semibold" title={data?.title}>
                            {data?.title || t("course")}
                        </p>
                    )}
                    {totalLessonsCount > 0 && (
                        <div className="ml-2 hidden shrink-0 items-center gap-2 md:flex">
                            <Progress value={progressPercent} className="h-1.5 w-28 bg-primary/15" aria-label={t("courseProgress")} />
                            <span className="text-xs text-muted-foreground tabular">
                                {completedLessonsCount}/{totalLessonsCount} &middot; {progressPercent}%
                            </span>
                        </div>
                    )}
                </div>

                <SignedIn><LevelPointsChip /></SignedIn>
                <NotificationCenter />

                <Button variant="ghost" size="sm" onClick={() => setDetailsOpen(true)} className="text-muted-foreground hover:text-foreground">
                    <LuInfo />
                    <span className="max-sm:sr-only">{t("details")}</span>
                </Button>
            </header>

            <div className="flex min-h-0 flex-1">
                {!isCompact && desktopSyllabus && (
                    <aside className="w-72 shrink-0 border-r bg-card xl:w-80" aria-label={t("syllabusPanel")}>
                        <SyllabusPanel {...syllabusProps} />
                    </aside>
                )}

                <main className="min-w-0 flex-1">
                    {isLoading ? (
                        <div className="mx-auto w-full max-w-3xl space-y-4 px-5 py-10 sm:px-8">
                            <Skeleton className="h-3 w-40" />
                            <Skeleton className="h-9 w-3/4" />
                            <Skeleton className="h-4 w-full" />
                            <Skeleton className="h-4 w-5/6" />
                            <Skeleton className="mt-6 h-40 w-full" />
                        </div>
                    ) : isError ? (
                        <div className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
                            <ErrorReload data={error} refetch={refetch} />
                        </div>
                    ) : (
                        <LearningLesson
                            lessonId={selectedData?.lesson}
                            courseId={params.id}
                            isSubmit={selectedData?.status === 'completed'}
                            isLocked={isCurrentLessonLocked}
                            onSubmitted={() => refetch()}
                            prevLesson={prevLesson}
                            nextLesson={nextLesson}
                            isPrevUnlocked={isPrevUnlocked}
                            isNextUnlocked={isNextUnlocked}
                            onSelectLesson={(lesson) => handleSelectLesson(lesson, lesson.module_id)}
                            challenges={currentLesson?.challenges || []}
                            moduleLabel={currentModuleIndex >= 0 ? t("chapter", { number: currentModuleIndex + 1 }) : null}
                            moduleTitle={currentLesson?.module_title}
                            lessonPosition={currentLessonIndex >= 0 ? t("lessonPosition", { position: currentLessonIndex + 1, total: totalLessonsCount }) : null}
                        />
                    )}
                </main>
            </div>

            {/* Syllabus on tablets and phones */}
            <Sheet open={isCompact && mobileSyllabus} onOpenChange={setMobileSyllabus}>
                <SheetContent
                    side="left"
                    showCloseButton={false}
                    className="w-[min(20rem,88vw)] gap-0 bg-card p-0"
                    onOpenAutoFocus={(event) => {
                        // Land on the current lesson instead of the first toolbar
                        // button, which would also pop its tooltip.
                        const current = event.currentTarget?.querySelector?.('[aria-current="step"]');
                        if (current) {
                            event.preventDefault();
                            current.focus();
                        }
                    }}
                >
                    <SheetHeader className="sr-only">
                        <SheetTitle>{tSyllabus("navLabel")}</SheetTitle>
                        <SheetDescription>{tSyllabus("sheetDescription")}</SheetDescription>
                    </SheetHeader>
                    <SyllabusPanel {...syllabusProps} onClose={() => setMobileSyllabus(false)} />
                </SheetContent>
            </Sheet>

            {/* Course details */}
            <Sheet open={detailsOpen} onOpenChange={setDetailsOpen}>
                <SheetContent side="right" className="w-[min(26rem,92vw)] gap-0">
                    <SheetHeader className="border-b">
                        <SheetTitle>{t("details")}</SheetTitle>
                        <SheetDescription>{t("detailsDescription")}</SheetDescription>
                    </SheetHeader>

                    <div className="flex-1 space-y-6 overflow-y-auto p-4">
                        {isLoading ? (
                            <div className="space-y-3">
                                <Skeleton className="h-10 w-10 rounded-md" />
                                <Skeleton className="h-5 w-3/4" />
                                <Skeleton className="h-16 w-full" />
                            </div>
                        ) : isError ? (
                            <ErrorReload data={error} refetch={refetch} compact />
                        ) : data ? (
                            <>
                                <div className="space-y-3">
                                    <span className="flex size-10 items-center justify-center rounded-md border bg-background">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                            src={data?.language_logo || '/image/static/default.svg'}
                                            alt=""
                                            width={24}
                                            height={24}
                                            className="size-6 object-contain"
                                            onError={(e) => {
                                                e.currentTarget.onerror = null;
                                                e.currentTarget.src = '/image/static/default.svg';
                                            }}
                                        />
                                    </span>
                                    <h2 className="text-lg font-semibold tracking-tight">{data?.title}</h2>
                                    <p className="text-sm leading-relaxed text-muted-foreground">
                                        {data?.description || data?.concept || t("noDescription")}
                                    </p>
                                </div>

                                <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border">
                                    {[
                                        { key: 'chapters', value: data?.modules?.length || 0 },
                                        { key: 'lessons', value: totalLessonsCount },
                                        { key: 'challenges', value: totalChallengesCount },
                                        { key: 'completed', value: `${progressPercent}%` },
                                    ].map((stat) => (
                                        <div key={stat.key} className="bg-background px-3 py-2.5">
                                            <dt className="text-xs text-muted-foreground">{t(`stats.${stat.key}`)}</dt>
                                            <dd className="text-lg font-medium tabular">{stat.value}</dd>
                                        </div>
                                    ))}
                                </dl>
                            </>
                        ) : (
                            <p className="text-sm text-muted-foreground">{t("dataUnavailable")}</p>
                        )}
                    </div>

                    <SheetFooter className="border-t">
                        <Button
                            onClick={() => startTransition(() => navigate({ path: `/course/${data?.id}` }))}
                            disabled={isNavigating || isLoading || !data?.id}
                        >
                            {isNavigating ? <LuLoaderCircle className="animate-spin" /> : <LuExternalLink />}
                            {t("openCourse")}
                        </Button>
                    </SheetFooter>
                </SheetContent>
            </Sheet>
        </div>
    );
}
