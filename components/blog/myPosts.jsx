"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useQuery } from "@tanstack/react-query";

import ConfirmDialog from "@/components/blog/confirmDialog";
import PostCover from "@/components/blog/postCover";
import { formatPostDate } from "@/components/blog/shared";
import { ErrorReload } from "@/components/ui/error";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/shadcn/empty";
import { Skeleton } from "@/components/shadcn/skeleton";

import { useApp } from "@/contexts/appContext";
import { retryTransient } from "@/lib/queryTimes";
import { cn } from "@/lib/utils";
import { useDeletePost } from "@/mutations/blog.mutation";
import { blogQueries } from "@/queries/blog.query";

import { LuHeart, LuMessageCircle, LuPenLine, LuShieldQuestion, LuTrash2 } from "react-icons/lu";

const STATUS = {
    draft: "muted",
    pending: "info",
    published: "success",
    rejected: "warning",
    hidden: "destructive",
};

export default function MyPosts() {
    const t = useTranslations("blog.mine");
    const locale = useLocale();
    const { showAlert } = useApp();
    const remove = useDeletePost();
    const [target, setTarget] = useState(null);
    const query = useQuery({ ...blogQueries.mine(), retry: retryTransient });

    const items = query.data?.items || [];

    const confirmDelete = () => remove.mutate(target.id, {
        onSuccess: () => showAlert(200, t("deleted")),
        onError: (error) => showAlert(error?.status || 500, error?.message || t("notDeleted")),
    });

    if (query.isPending) {
        return (
            // A row's shape: title, then status · date · counts; Edit and delete on the right from sm.
            <ul className="flex flex-col gap-3" aria-busy="true" aria-label={t("loading")}>
                {Array.from({ length: 3 }, (_, index) => (
                    <li key={index} className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-start">
                        <div className="flex min-w-0 flex-1 gap-3">
                            <Skeleton className="aspect-[4/3] w-16 shrink-0 rounded-lg sm:aspect-video sm:w-24" />
                            <div className="min-w-0 flex-1 space-y-2">
                                <Skeleton className="h-5 w-2/3" />
                                <div className="flex items-center gap-2">
                                    <Skeleton className="h-5 w-16" />
                                    <Skeleton className="h-3.5 w-32" />
                                </div>
                            </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1 self-end sm:self-start">
                            <Skeleton className="h-10 w-16 sm:h-8" />
                            <Skeleton className="size-10 sm:size-8" />
                        </div>
                    </li>
                ))}
            </ul>
        );
    }
    if (query.isError) return <ErrorReload data={query.error} refetch={() => query.refetch()} />;
    if (items.length === 0) {
        return (
            <Empty className="border border-dashed">
                <EmptyHeader>
                    <EmptyMedia variant="icon">
                        <LuPenLine aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyTitle><h2 className="text-lg font-medium tracking-tight">{t("empty")}</h2></EmptyTitle>
                    <EmptyDescription>{t("emptyBody")}</EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                    <Button asChild>
                        <Link href="/blog/new">
                            <LuPenLine aria-hidden="true" />
                            {t("write")}
                        </Link>
                    </Button>
                </EmptyContent>
            </Empty>
        );
    }

    return (
        <>
            <ul className="flex flex-col gap-3">
                {items.map((post) => {
                    const statusVariant = STATUS[post.status] || "muted";
                    const appealRejected = post.status === "hidden" && post.appealedAt;
                    const canAppeal = post.status === "hidden" && !post.appealedAt;
                    // A published title opens the post; any other opens the editor, the only place it can be read.
                    const titleHref = post.status === "published" ? `/blog/${post.slug}` : `/blog/edit/${post.id}`;
                    const deleting = remove.isPending && remove.variables === post.id;
                    return (
                        <li key={post.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-start">
                            {/* The thumbnail sits with the text, so the actions keep their own line on a phone; there it is smaller, and a post without an image shows none. */}
                            <div className="flex min-w-0 flex-1 gap-3">
                                <PostCover post={post} className={cn("w-16 shrink-0 self-start rounded-lg max-sm:aspect-[4/3] sm:w-24 [&>svg]:size-5", !post.cover && "max-sm:hidden")} sizes="(min-width: 640px) 96px, 64px" />
                                <div className="min-w-0 flex-1 space-y-1.5">
                                    <Link href={titleHref} className="block font-semibold break-words text-foreground underline-offset-4 hover:underline">{post.title}</Link>
                                    {/* Tells drafts with similar titles apart. */}
                                    {post.excerpt && <p className="line-clamp-1 text-sm text-muted-foreground">{post.excerpt}</p>}
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                        <Badge variant={statusVariant}>{STATUS[post.status] ? t(`status.${post.status}`) : post.status}</Badge>
                                        <span>{t("updated", { date: formatPostDate(post.updatedAt, locale) })}</span>
                                        {post.status === "published" && (
                                            <>
                                                <span className="inline-flex items-center gap-1">
                                                    <LuHeart className="size-3.5" aria-hidden="true" />
                                                    <span className="tabular-nums">{post.likeCount ?? 0}</span>
                                                    <span className="sr-only">{t("likesUnit", { count: post.likeCount ?? 0 })}</span>
                                                </span>
                                                <span className="inline-flex items-center gap-1">
                                                    <LuMessageCircle className="size-3.5" aria-hidden="true" />
                                                    <span className="tabular-nums">{post.commentCount ?? 0}</span>
                                                    <span className="sr-only">{t("commentsUnit", { count: post.commentCount ?? 0 })}</span>
                                                </span>
                                            </>
                                        )}
                                    </div>
                                    {post.status === "rejected" && post.rejectReason && (
                                        <p className="text-sm break-words text-warning">{t("rejected", { reason: post.rejectReason })}</p>
                                    )}
                                    {post.status === "hidden" && (
                                        <>
                                            {post.hiddenReason && <p className="text-sm break-words text-muted-foreground">{t("hidden", { reason: post.hiddenReason })}</p>}
                                            {/* The one line with a deadline: it must not read like the rest of the meta. */}
                                            {post.purgeAt && <p className="text-sm font-medium text-destructive">{t("deletesOn", { date: formatPostDate(post.purgeAt, locale) })}</p>}
                                            {appealRejected && <p className="text-sm text-muted-foreground">{t("appealRejected")}</p>}
                                        </>
                                    )}
                                </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1 self-end sm:self-start">
                                <Button asChild variant="outline" size="sm" className="max-sm:h-10">
                                    <Link href={`/blog/edit/${post.id}`}>
                                        {canAppeal ? <LuShieldQuestion aria-hidden="true" /> : <LuPenLine aria-hidden="true" />}
                                        {canAppeal ? t("appeal") : t("edit")}
                                    </Link>
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="text-muted-foreground hover:bg-destructive-soft hover:text-destructive max-sm:size-10"
                                    disabled={deleting}
                                    onClick={() => setTarget(post)}
                                    aria-label={t("deleteLabel", { title: post.title })}
                                >
                                    <LuTrash2 aria-hidden="true" />
                                </Button>
                            </div>
                        </li>
                    );
                })}
            </ul>

            <ConfirmDialog
                open={!!target}
                onOpenChange={(open) => !open && setTarget(null)}
                title={t("confirmTitle")}
                description={target ? t("confirmBody", { title: target.title }) : t("confirmBodyFallback")}
                confirmLabel={t("confirmLabel")}
                onConfirm={confirmDelete}
            />
        </>
    );
}
