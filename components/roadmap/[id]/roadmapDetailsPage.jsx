'use client';

import { useState } from 'react';
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useRouterActions } from '@/router/useRouterActions';
import { useQuery } from '@tanstack/react-query';
import { useSession } from 'next-auth/react';
import { roadmapQueries } from '@/queries/roadmap.query';
import { levelMapping } from '@/constants/constants';
import { useApp } from '@/contexts/appContext';
import useViewport from '@/hooks/useViewport';

import { ErrorReload } from '@/components/ui/error';

import { Badge } from '@/components/shadcn/badge';
import { Button } from '@/components/shadcn/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/shadcn/dropdown-menu';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/shadcn/empty';
import { Kbd } from '@/components/shadcn/kbd';
import { Progress } from '@/components/shadcn/progress';
import { Separator } from '@/components/shadcn/separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/shadcn/sheet';
import { Skeleton } from '@/components/shadcn/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/shadcn/tooltip';
import { cn } from '@/lib/utils';

import Node, { NODE_STATUS, NodeCourseList, nodeStatusLabel, StageMarker, getCourseProgress, getNodeProgress } from './items';

import {
    LuArrowLeft,
    LuArrowRight,
    LuCheck,
    LuChevronsUpDown,
    LuLink,
    LuMap,
    LuRotateCcw,
    LuRoute,
    LuX,
} from 'react-icons/lu';

// Nodes that share an order_index sit in the same stage of the path.
function groupStages(nodes) {
    return nodes.reduce((stages, node) => {
        const last = stages[stages.length - 1];
        if (last && node.order_index != null && last.order === node.order_index) {
            last.nodes.push(node);
        } else {
            stages.push({ order: node.order_index, nodes: [node] });
        }
        return stages;
    }, []);
}

function stageStatus(stage) {
    const statuses = stage.nodes.map((node) => getNodeProgress(node).status);
    if (statuses.every((status) => status === 'completed')) return 'completed';
    if (statuses.some((status) => status === 'completed' || status === 'in_progress')) return 'in_progress';
    return 'not_started';
}

function PathSkeleton() {
    return (
        <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-6 sm:px-6 lg:py-8">
            <div className="space-y-3">
                <Skeleton className="h-8 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
            </div>
            <Skeleton className="h-16 w-full" />
            <div className="space-y-6">
                {[0, 1, 2].map((index) => (
                    <div key={index} className="flex gap-4">
                        <Skeleton className="size-7 shrink-0 rounded-full" />
                        <div className="flex-1 space-y-2">
                            <Skeleton className="h-3 w-16" />
                            <Skeleton className="h-20 w-full rounded-lg" />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

export function RoadmapDetailsSkeleton() {
    return (
        <div className="flex h-full min-h-0 w-full flex-col bg-background [&>*]:![animation:none]" aria-hidden="true">
            <header className="flex h-14 shrink-0 items-center justify-between border-b px-4">
                <div className="flex items-center gap-2">
                    <Skeleton className="h-8 w-24 rounded-md" />
                    <Skeleton className="h-5 w-40" />
                </div>
                <Skeleton className="h-8 w-24 rounded-md" />
            </header>
            <div className="flex min-h-0 flex-1">
                <main className="min-w-0 flex-1 overflow-y-auto">
                    <PathSkeleton />
                </main>
            </div>
        </div>
    );
}

function NodeDetailsPanel({ node, stepNumber, onClose = null }) {
    const t = useTranslations('roadmap.detail');
    const tRoadmap = useTranslations('roadmap');
    const tCatalog = useTranslations('catalog');
    if (!node) {
        return (
            <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
                {t('selectStep')}
            </div>
        );
    }

    const progress = getNodeProgress(node);
    const status = NODE_STATUS[progress.status];
    const nextCourse = progress.courses.find((course) => !getCourseProgress(course).isComplete) || progress.courses[0];
    const nextIsReview = nextCourse ? getCourseProgress(nextCourse).isComplete : false;

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b pr-2 pl-4">
                <h2 className="text-sm font-semibold">{t('stepDetails')}</h2>
                {onClose && (
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-muted-foreground"
                        onClick={onClose}
                        aria-label={t('closeStepDetails')}
                    >
                        <LuX />
                    </Button>
                )}
            </div>

            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
                <div className="space-y-2">
                    <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground tabular">{t('stepNumber', { step: stepNumber })}</span>
                        <Badge variant={status.variant}>{nodeStatusLabel(tRoadmap, tCatalog, progress.status)}</Badge>
                    </div>
                    <h3 className="text-lg leading-snug font-semibold tracking-tight text-foreground">{node.title}</h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                        {node.description || t('noDescription')}
                    </p>
                </div>

                {progress.totalLessons > 0 && (
                    // Violet-tinted so the step's own progress reads first; the track is a primary tint, not
                    // bg-muted, which matched the panel and hid the bar.
                    <div className="space-y-2.5 rounded-lg border border-primary/20 bg-primary-soft/60 px-3.5 py-3">
                        <div className="flex items-baseline justify-between gap-2">
                            <span className="text-xs font-medium text-primary-soft-foreground">{t('coreLessonsCompleted')}</span>
                            <span className="text-xs text-foreground tabular">
                                {progress.completedLessons}/{progress.totalLessons}
                                <span className="ml-1.5 font-semibold text-primary-ink">{progress.percent}%</span>
                            </span>
                        </div>
                        <Progress value={progress.percent} className="h-2 bg-primary/15" aria-label={t('progressOf', { title: node.title })} />
                    </div>
                )}

                <NodeCourseList courses={progress.courses} />
            </div>

            {nextCourse?.id && (
                <div className="shrink-0 border-t p-4">
                    {/* A short label: the course title is in the list above, and a long one was cut off mid-word. */}
                    <Button asChild className="w-full">
                        <Link href={`/course/${nextCourse.id}`} aria-label={t(nextIsReview ? 'review' : 'open', { title: nextCourse.title })}>
                            {nextIsReview ? <LuRotateCcw /> : <LuArrowRight />}
                            {nextIsReview ? t('reviewCourse') : t('openNextCourse')}
                        </Link>
                    </Button>
                </div>
            )}
        </div>
    );
}

// The server renders the guest view (cached for everyone) straight from `initialData`, without the
// React Query cache, so the page can be prerendered. A signed-in learner's copy, with their course
// progress, loads under its own key while the guest view stays on screen.
export default function RoadmapDetailsPage({ params, initialData = null }) {
    const { status } = useSession();
    if (status !== 'authenticated' && initialData) {
        return <RoadmapView params={params} initialData={initialData} query={{}} />;
    }
    return <RoadmapWithQuery params={params} initialData={initialData} scope={status === 'authenticated' ? 'viewer' : 'public'} />;
}

function RoadmapWithQuery({ params, initialData, scope }) {
    const publicData = initialData ? { success: true, data: initialData } : undefined;
    const query = useQuery({
        ...roadmapQueries.details(params.id, scope),
        ...(scope === 'public' ? { initialData: publicData } : { placeholderData: (previous) => previous ?? publicData }),
    });
    return <RoadmapView params={params} initialData={initialData} query={query} />;
}

function RoadmapView({ params, initialData, query }) {
    const { id } = params;
    const t = useTranslations('roadmap.detail');
    const tList = useTranslations('roadmap.list');
    const tCatalog = useTranslations('catalog');
    const { navigate } = useRouterActions();
    const { showAlert } = useApp();
    const viewport = useViewport();
    const isCompact = viewport.width > 0 && viewport.width < 1024;
    const isMobile = viewport.width > 0 && viewport.width < 640;

    const { data: queryData, isLoading = false, isError = false, error = null, refetch } = query;

    const roadmapData = queryData?.data || initialData || {};
    const nodes = roadmapData?.nodes || [];
    const allRoadmaps = roadmapData?.allRoadmaps || [];

    // Presentation state: which step the details panel shows, and whether
    // the details sheet is open on small screens.
    const [selectedNodeId, setSelectedNodeId] = useState(null);
    const [detailsOpen, setDetailsOpen] = useState(false);

    // Leaving the compact layout closes the details sheet (adjusted during render, not in an effect).
    const [wasCompact, setWasCompact] = useState(isCompact);
    if (wasCompact !== isCompact) {
        setWasCompact(isCompact);
        if (!isCompact) setDetailsOpen(false);
    }

    const stages = groupStages(nodes);
    const nodeProgress = nodes.map((node) => getNodeProgress(node));
    const completedSteps = nodeProgress.filter((p) => p.status === 'completed').length;
    const totalSteps = nodes.length;
    const pathPercent = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;
    const courseCount = new Set(
        nodes.flatMap((node) => (node.courses || []).map((course) => course.id)).filter(Boolean)
    ).size;

    // Default to the first step that still has work left.
    const nextUpIndex = nodeProgress.findIndex((p) => p.status === 'in_progress' || p.status === 'not_started');
    const defaultNode = nodes[nextUpIndex >= 0 ? nextUpIndex : 0] || null;
    const selectedNode = nodes.find((node) => node.id === selectedNodeId) || defaultNode;
    // The stage the learner should open now (-1 once every step is done); its marker takes the brand hue.
    const nextStageIndex = nextUpIndex >= 0
        ? stages.findIndex((stage) => stage.nodes.some((node) => node.id === nodes[nextUpIndex].id))
        : -1;
    const nextProgress = nextUpIndex >= 0 ? nodeProgress[nextUpIndex] : null;
    const nextCourse = nextProgress?.courses.find((course) => !getCourseProgress(course).isComplete) || null;
    const selectedStepNumber = selectedNode
        ? stages.findIndex((stage) => stage.nodes.some((node) => node.id === selectedNode.id)) + 1
        : 0;

    const levelLabel = roadmapData?.level
        ? (levelMapping[roadmapData.level.toLowerCase()] ? tCatalog(`level.${roadmapData.level.toLowerCase()}`) : roadmapData.level)
        : null;

    const handleSelectNode = (nodeId) => {
        setSelectedNodeId(nodeId);
        if (isCompact) setDetailsOpen(true);
    };

    // Arrow keys move focus along the path; Enter or Space opens the step.
    const handlePathKeyDown = (event) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        const buttons = Array.from(event.currentTarget.querySelectorAll('[data-roadmap-node]'));
        const index = buttons.indexOf(document.activeElement);
        if (index === -1 || buttons.length === 0) return;

        event.preventDefault();
        let next = index;
        if (event.key === 'ArrowDown') next = Math.min(index + 1, buttons.length - 1);
        if (event.key === 'ArrowUp') next = Math.max(index - 1, 0);
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = buttons.length - 1;
        buttons[next]?.focus();
    };

    // Copy share link
    const handleShare = async () => {
        if (typeof window === 'undefined') return;
        try {
            await navigator.clipboard.writeText(window.location.href);
            showAlert(200, t('linkCopied'));
        } catch {
            showAlert(500, t('linkFailed'));
        }
    };

    const showLoading = isLoading && !initialData;
    const showError = isError && !initialData;
    const hasNodes = !showLoading && !showError && nodes.length > 0;
    const title = roadmapData?.title || t('title');

    return (
        <div className="flex h-dvh w-full min-w-0 flex-col bg-background">
            {/* Workspace bar */}
            <header className="flex h-12 shrink-0 items-center gap-2 border-b px-2 sm:px-3">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button variant="ghost" size="icon-sm" onClick={() => navigate({ path: '/roadmap' })} aria-label={t('back')}>
                            <LuArrowLeft />
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">{t('back')}</TooltipContent>
                </Tooltip>

                <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />

                <div className="flex min-w-0 flex-1 items-center gap-2">
                    {showLoading ? (
                        <Skeleton className="h-4 w-48" />
                    ) : allRoadmaps.length > 1 ? (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="min-w-0 max-w-full justify-start px-2 data-[state=open]:bg-accent"
                                    aria-label={t('switchTitle', { title })}
                                >
                                    <span className="truncate font-semibold">{title}</span>
                                    <LuChevronsUpDown className="text-muted-foreground" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="w-72 max-w-[calc(100vw-2rem)]">
                                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                                    {t('switch')}
                                </DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                {allRoadmaps.map((roadmap) => {
                                    const isCurrent = roadmap.id === id;
                                    const steps = parseInt(roadmap.nodes, 10) || 0;
                                    return (
                                        <DropdownMenuItem key={roadmap.id} asChild>
                                            <Link
                                                href={`/roadmap/${roadmap.id}`}
                                                aria-current={isCurrent ? 'page' : undefined}
                                                className="flex items-center gap-2"
                                            >
                                                <LuCheck className={isCurrent ? 'text-primary-ink' : 'invisible'} aria-hidden="true" />
                                                <span className="min-w-0 flex-1 truncate">{roadmap.title}</span>
                                                <span className="shrink-0 text-xs text-muted-foreground tabular">
                                                    {tList('steps', { count: steps })}
                                                </span>
                                            </Link>
                                        </DropdownMenuItem>
                                    );
                                })}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    ) : (
                        <span className="truncate px-2 text-sm font-semibold">{title}</span>
                    )}

                    {hasNodes && (
                        <div className="ml-2 hidden shrink-0 items-center gap-2 md:flex">
                            <Progress value={pathPercent} className="h-1.5 w-28 bg-muted" aria-label={t('progress')} />
                            <span className="text-xs text-muted-foreground tabular">
                                {t('stepsDone', { completed: completedSteps, total: totalSteps })}
                            </span>
                        </div>
                    )}
                </div>

                <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleShare}
                    disabled={showLoading || showError}
                    className="text-muted-foreground hover:text-foreground"
                >
                    <LuLink />
                    <span className="max-sm:sr-only">{t('copyLink')}</span>
                </Button>
            </header>

            <div className="flex min-h-0 flex-1">
                <main className="min-w-0 flex-1 overflow-y-auto">
                    {showLoading ? (
                        <PathSkeleton />
                    ) : showError ? (
                        <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
                            <ErrorReload data={error} refetch={() => refetch()} />
                        </div>
                    ) : (
                        <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-6 sm:px-6 lg:py-8">
                            <section className="space-y-4" aria-labelledby="roadmap-title">
                                <div className="space-y-2">
                                    <h1 id="roadmap-title" className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                                        {title}
                                    </h1>
                                    {roadmapData?.description && (
                                        <p className="max-w-[65ch] text-sm leading-relaxed text-muted-foreground">
                                            {roadmapData.description}
                                        </p>
                                    )}
                                </div>

                                <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-4">
                                    {[
                                        { key: 'level', value: levelLabel || tList('allLevels'), mono: false },
                                        { key: 'steps', value: totalSteps, mono: true },
                                        { key: 'courses', value: courseCount, mono: true },
                                        { key: 'completed', value: `${pathPercent}%`, mono: true },
                                    ].map((stat) => (
                                        <div key={stat.key} className="bg-card px-3 py-2.5">
                                            <dt className="text-xs text-muted-foreground">{t(`stats.${stat.key}`)}</dt>
                                            <dd className={stat.mono ? 'text-lg font-medium tabular' : 'text-base leading-7 font-medium'}>
                                                {stat.value}
                                            </dd>
                                        </div>
                                    ))}
                                </dl>

                                {/* The screen's answer: where to continue. On large screens the step panel holds the action. */}
                                {hasNodes && (
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border bg-card px-4 py-3">
                                        <StageMarker status={nextStageIndex >= 0 ? 'next' : 'completed'} number={nextStageIndex + 1} />
                                        <div className="min-w-0 flex-1">
                                            {nextStageIndex >= 0 ? (
                                                <>
                                                    <p className="text-xs text-muted-foreground tabular">{t('nextUp', { step: nextStageIndex + 1 })}</p>
                                                    <p className="truncate text-sm font-semibold text-foreground">{nodes[nextUpIndex].title}</p>
                                                </>
                                            ) : (
                                                <>
                                                    <p className="text-xs text-muted-foreground">{t('pathComplete')}</p>
                                                    <p className="text-sm font-semibold text-foreground">{t('finishedAll', { total: totalSteps })}</p>
                                                </>
                                            )}
                                        </div>
                                        {nextCourse?.id && (
                                            <Button asChild className="max-sm:w-full lg:hidden">
                                                <Link href={`/course/${nextCourse.id}`} aria-label={t('continueWith', { title: nextCourse.title })}>
                                                    <LuArrowRight />
                                                    {t('continue')}
                                                </Link>
                                            </Button>
                                        )}
                                    </div>
                                )}
                            </section>

                            {hasNodes ? (
                                <section aria-labelledby="roadmap-path-heading" className="space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h2 id="roadmap-path-heading" className="flex items-center gap-2 text-sm font-semibold text-foreground">
                                            <LuRoute className="size-4 text-muted-foreground" aria-hidden="true" />
                                            {t('learningPath')}
                                        </h2>
                                        <p className="hidden items-center gap-1.5 text-xs text-muted-foreground lg:flex">
                                            {t.rich('moveBetween', { key: (chunks) => <Kbd>{chunks}</Kbd> })}
                                        </p>
                                    </div>

                                    <ol className="list-none" onKeyDown={handlePathKeyDown}>
                                        {stages.map((stage, stageIndex) => {
                                            const isLast = stageIndex === stages.length - 1;
                                            const stepNumber = stageIndex + 1;

                                            return (
                                                <li key={`${stage.order ?? 'stage'}-${stageIndex}`} className="flex gap-3 sm:gap-4">
                                                    <div className="flex w-7 shrink-0 flex-col items-center">
                                                        <StageMarker
                                                            status={stageIndex === nextStageIndex && stageStatus(stage) === 'not_started' ? 'next' : stageStatus(stage)}
                                                            number={stepNumber}
                                                        />
                                                        {/* The rail fills with the brand hue up to the last finished step. */}
                                                        {!isLast && (
                                                            <span
                                                                className={cn('mt-1 flex-1', stageStatus(stage) === 'completed' ? 'w-0.5 bg-primary' : 'w-px bg-border')}
                                                                aria-hidden="true"
                                                            />
                                                        )}
                                                    </div>

                                                    <div className={isLast ? 'min-w-0 flex-1' : 'min-w-0 flex-1 pb-6'}>
                                                        <p className="flex h-7 items-center gap-2 text-xs text-muted-foreground tabular">
                                                            {t.rich('stageLabel', {
                                                                step: stepNumber,
                                                                hasTopics: String(stage.nodes.length > 1),
                                                                count: stage.nodes.length,
                                                                more: (chunks) => <span className="font-sans">{chunks}</span>,
                                                            })}
                                                        </p>
                                                        <ul className="list-none space-y-2">
                                                            {stage.nodes.map((node) => (
                                                                <li key={node.id}>
                                                                    <Node
                                                                        data={node}
                                                                        isSelected={selectedNode?.id === node.id}
                                                                        handleNodeClick={() => handleSelectNode(node.id)}
                                                                    />
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ol>
                                </section>
                            ) : (
                                <Empty className="border border-dashed">
                                    <EmptyHeader>
                                        <EmptyMedia variant="icon">
                                            <LuRoute aria-hidden="true" />
                                        </EmptyMedia>
                                        <EmptyTitle>
                                            <h2 className="text-sm font-semibold">{t('emptyTitle')}</h2>
                                        </EmptyTitle>
                                        <EmptyDescription className="max-w-[48ch]">
                                            {t('emptyDescription')}
                                        </EmptyDescription>
                                    </EmptyHeader>
                                    <EmptyContent>
                                        <Button asChild size="sm" variant="outline">
                                            <Link href="/roadmap"><LuMap />{t('allRoadmaps')}</Link>
                                        </Button>
                                    </EmptyContent>
                                </Empty>
                            )}
                        </div>
                    )}
                </main>

                {hasNodes && (
                    <aside className="hidden w-96 shrink-0 border-l bg-card lg:block xl:w-[26rem]" aria-label={t('panelLabel')}>
                        <NodeDetailsPanel node={selectedNode} stepNumber={selectedStepNumber} />
                    </aside>
                )}
            </div>

            {/* Step details on tablets and phones */}
            <Sheet open={isCompact && detailsOpen} onOpenChange={setDetailsOpen}>
                <SheetContent
                    side={isMobile ? 'bottom' : 'right'}
                    showCloseButton={false}
                    className={cn(
                        'gap-0 bg-card p-0',
                        isMobile
                            ? 'max-h-[85vh] rounded-t-2xl border-t'
                            : 'w-[min(26rem,92vw)]'
                    )}
                    onCloseAutoFocus={(event) => {
                        // Opened from a step button, so return focus to it.
                        if (!selectedNode) return;
                        const trigger = document.querySelector(`[data-roadmap-node="${selectedNode.id}"]`);
                        if (trigger) {
                            event.preventDefault();
                            trigger.focus();
                        }
                    }}
                >
                    {isMobile && (
                        <div className="mx-auto my-2.5 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30 sm:hidden" aria-hidden="true" />
                    )}
                    <SheetHeader className="sr-only">
                        <SheetTitle>{t('stepDetails')}</SheetTitle>
                        <SheetDescription>{t('stepDetailsDescription')}</SheetDescription>
                    </SheetHeader>
                    <NodeDetailsPanel
                        node={selectedNode}
                        stepNumber={selectedStepNumber}
                        onClose={() => setDetailsOpen(false)}
                    />
                </SheetContent>
            </Sheet>
        </div>
    );
}
