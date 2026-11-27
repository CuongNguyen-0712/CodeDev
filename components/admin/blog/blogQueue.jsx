'use client';

import { useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { useApp } from "@/contexts/appContext";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import PageHeader from "@/components/admin/shell/pageHeader";
import RowAction from "@/components/admin/ui/rowAction";
import TabBar from "@/components/admin/ui/tabBar";
import ListSearch, { trim } from "@/components/admin/ui/listSearch";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import { formatDate, formatRelative } from "@/components/admin/ui/format";
import BatchBar, { RowCheckbox, SelectAll, useSelection } from "@/components/admin/ui/batchBar";
import { useAdminBlogAction, useAdminBulkBlog, useAdminSetBlogCommentHidden } from "@/mutations/premium.mutation";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { Skeleton } from "@/components/shadcn/skeleton";

import { LuCheck, LuEye, LuEyeOff, LuExternalLink, LuX } from "react-icons/lu";

const BlogMarkdown = dynamic(() => import("@/components/blog/markdown"), { loading: () => <Skeleton className="h-40 w-full" /> });
const MEDIA_ORIGINS = (process.env.NEXT_PUBLIC_MEDIA_ORIGINS || "https://res.cloudinary.com").split(",");
const DAY = 86400000;

const TABS = [
    { key: "pending", label: "Pending" },
    { key: "appeal", label: "Appeals" },
    { key: "reported", label: "Reported" },
    { key: "hidden", label: "Hidden" },
    { key: "rejected", label: "Rejected" },
    { key: "published", label: "Published" },
    { key: "comments", label: "Comments" },
];
// Batch actions per post state; the reported tab only dismisses (like the single action).
const BATCH = {
    approve: { key: "approve", label: "Approve", description: "The posts are published on the blog.", destructive: false },
    reject: { key: "reject", label: "Reject", reason: true, description: "The authors are told why and can edit and send the posts again.", destructive: true },
    show: { key: "show", label: "Show", description: "The posts appear on the blog again.", destructive: false },
    hide: { key: "hide", label: "Hide", reason: true, description: "The posts leave the blog and are deleted after the grace period unless shown again.", destructive: true },
    dismiss: { key: "dismiss", label: "Dismiss reports", reason: true, description: "The posts stay published and their open reports are closed.", destructive: false },
};
const BY_STATUS = { pending: ["approve", "reject"], hidden: ["show"], published: ["hide"] };
const EMPTY = {
    pending: "No first posts are waiting for review.", appeal: "No appeals are waiting.", reported: "No posts have open reports.",
    hidden: "No hidden posts.", rejected: "No rejected posts.", published: "No published posts yet.", comments: "No comments yet.",
};
const DONE = { approve: "Post approved", reject: "Post rejected", hide: "Post hidden", show: "Post shown", dismiss: "Reports dismissed" };
const STATUS = {
    pending: { label: "Pending", variant: "info" }, published: { label: "Published", variant: "success" },
    hidden: { label: "Hidden", variant: "warning" }, rejected: { label: "Rejected", variant: "muted" },
};

function purgeText(purgeAt) {
    if (!purgeAt) return null;
    const days = Math.ceil((new Date(purgeAt).getTime() - Date.now()) / DAY);
    return days <= 0 ? "Deletes today" : `Deletes in ${days} ${days === 1 ? "day" : "days"}`;
}

const isAppeal = (post) => post.status === "pending" && Boolean(post.appealedAt);

// Read-only: moderators see the full post before deciding.
function PreviewDialog({ post, onClose }) {
    const query = useQuery({
        queryKey: adminKeys.blogPost(post?.id),
        queryFn: () => adminClient.getBlogPost(post.id),
        enabled: Boolean(post),
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });
    return (
        <Dialog open={Boolean(post)} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>{post?.title}</DialogTitle>
                    <DialogDescription>By {post?.author.username}. Read-only preview.</DialogDescription>
                </DialogHeader>
                {query.isPending ? <Skeleton className="h-40 w-full" />
                    : query.isError ? <p className="text-sm">Couldn&apos;t load the post. <button type="button" className="font-medium text-primary-ink hover:underline" onClick={() => query.refetch()}>Retry</button></p>
                        : <BlogMarkdown body={query.data.body} origins={MEDIA_ORIGINS} />}
            </DialogContent>
        </Dialog>
    );
}

// Blog comments for moderators: hide takes a comment off the post with a reason (as in the course comment list).
function CommentsPanel() {
    const { showAlert } = useApp();
    const setHidden = useAdminSetBlogCommentHidden();
    const [target, setTarget] = useState(null);
    const query = useInfiniteQuery({
        queryKey: adminKeys.blogComments(),
        queryFn: ({ pageParam }) => adminClient.listBlogComments({ cursor: pageParam || undefined }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextCursor || undefined,
        ...QUERY_TIMES.live,
        retry: retryTransient,
    });
    const comments = (query.data?.pages || []).flatMap((page) => page.items);

    return (
        <>
            <div className="overflow-hidden rounded-lg border border-border bg-card" aria-busy={query.isPending}>
                {query.isPending ? (
                    <ul className="divide-y divide-border">
                        {Array.from({ length: 4 }, (_, index) => <li key={index} className="px-4 py-3"><Skeleton className="h-12 w-full" /></li>)}
                    </ul>
                ) : query.isError ? (
                    <p className="p-4 text-sm">Couldn&apos;t load the comments. <button type="button" className="font-medium text-primary-ink hover:underline" onClick={() => query.refetch()}>Retry</button></p>
                ) : comments.length === 0 ? (
                    <p className="p-4 text-sm text-muted-foreground">{EMPTY.comments}</p>
                ) : (
                    <ul className="divide-y divide-border">
                        {comments.map((comment) => (
                            <li key={comment.id} className="flex items-start gap-3 px-4 py-3">
                                <div className="min-w-0 flex-1 space-y-1">
                                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                        <span className="font-medium text-foreground">{comment.author.username}</span>
                                        <span title={formatDate(comment.createdAt)}>{formatRelative(comment.createdAt)}</span>
                                        {comment.hidden && <Badge variant="muted">Hidden</Badge>}
                                    </p>
                                    <p className={comment.hidden ? "line-clamp-3 text-sm break-words whitespace-pre-line text-muted-foreground" : "line-clamp-3 text-sm break-words whitespace-pre-line"}>{comment.body}</p>
                                    <p className="text-xs text-muted-foreground">
                                        On {comment.post.status === "published" && !comment.post.deleted ? (
                                            <Link href={`/blog/${comment.post.slug}#comments`} target="_blank" rel="noopener" className="font-medium text-foreground hover:underline">{comment.post.title}</Link>
                                        ) : (
                                            <>
                                                <span className="font-medium text-foreground">{comment.post.title}</span> ({comment.post.deleted ? "post deleted" : "post hidden"})
                                            </>
                                        )}
                                    </p>
                                </div>
                                <RowAction
                                    icon={comment.hidden ? LuEye : LuEyeOff}
                                    label={comment.hidden ? "Show" : "Hide"}
                                    target={`the comment by ${comment.author.username}`}
                                    tone={comment.hidden ? "primary" : "danger"}
                                    disabled={setHidden.isPending}
                                    onClick={() => setTarget(comment)}
                                />
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {query.hasNextPage && (
                <div className="mt-3 flex justify-center">
                    <Button variant="outline" size="sm" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                        {query.isFetchingNextPage ? "Loading…" : "Load more"}
                    </Button>
                </div>
            )}

            <ConfirmDialog
                open={Boolean(target)}
                onOpenChange={(value) => !value && setTarget(null)}
                title={target ? `${target.hidden ? "Show" : "Hide"} the comment by ${target.author.username}` : ""}
                description={target?.hidden
                    ? "The comment appears on the post again."
                    : "The comment leaves the post for everyone. The text is kept and can be shown again."}
                confirmLabel={target?.hidden ? "Show comment" : "Hide comment"}
                destructive={!target?.hidden}
                reasonLabel="Reason"
                onConfirm={(reason) => setHidden.mutate(
                    { commentId: target.id, hidden: !target.hidden, reason },
                    {
                        onSuccess: (result) => showAlert(200, result?.changed === false ? "Already done" : target.hidden ? "Comment shown" : "Comment hidden"),
                        onError: (error) => showAlert(error?.status || 500, error?.message || "The comment was not changed"),
                    }
                )}
            />
        </>
    );
}

/** Blog moderation (blog.moderate): first-post review, appeals, hide / show, and when hidden posts are deleted. */
export default function BlogQueue() {
    const { showAlert } = useApp();
    const act = useAdminBlogAction();
    const [{ status, q }, update] = useUrlFilters({ status: TABS.map((tab) => tab.key), q: 100 }, { status: "pending" });
    const [preview, setPreview] = useState(null);
    const [target, setTarget] = useState(null);
    const [dismissing, setDismissing] = useState(null);
    // { post, action: "approve" | "show" } while the change waits for a confirmation (no reason needed).
    const [approving, setApproving] = useState(null);
    const bulk = useAdminBulkBlog();
    const filters = { status, q };
    const query = useInfiniteQuery({
        queryKey: adminKeys.blog(filters),
        queryFn: ({ pageParam }) => adminClient.listBlog({ status, q: q || undefined, cursor: pageParam || undefined }),
        initialPageParam: null,
        getNextPageParam: (page) => page.nextCursor || undefined,
        ...QUERY_TIMES.live,
        retry: retryTransient,
        enabled: status !== "comments",
    });
    const posts = (query.data?.pages || []).flatMap((page) => page.items);
    const counts = query.data?.pages[0]?.counts;

    const run = (post, action, reason) => act.mutate(
        { postId: post.id, action, reason },
        {
            onSuccess: (result) => showAlert(200, result?.changed === false ? "Already done" : DONE[action]),
            onError: (error) => showAlert(error?.status || 500, error?.message || "The post was not changed"),
        }
    );
    const busy = act.isPending;
    const selectable = (post) => status === "reported" || Boolean(BY_STATUS[post.status]);
    const selectableIds = posts.filter(selectable).map((post) => post.id);
    const selection = useSelection(`${status}|${q}`, selectableIds);
    const chosen = posts.filter((post) => selection.selected.has(post.id));
    const batchActions = chosen.length === 0 ? [] : (status === "reported" ? ["dismiss"] : Object.keys(BATCH).filter((key) => chosen.every((post) => BY_STATUS[post.status]?.includes(key)))).map((key) => BATCH[key]);

    return (
        <>
            <PageHeader title="Blog" description="Review first posts, decide appeals, and see when hidden posts are deleted." />
            <TabBar tabs={TABS} value={status} onChange={(key) => update({ status: key, q: "" })} counts={counts} label="Blog queues" />
            {status !== "comments" && <ListSearch value={q} normalize={trim} onChange={(value) => update({ q: value })} label="Search posts by title or author" delay={300} />}

            {status === "comments" ? <CommentsPanel /> : <>
            <div className="overflow-hidden rounded-lg border border-border bg-card" aria-busy={query.isPending}>
                {query.isPending ? (
                    <ul className="divide-y divide-border">
                        {Array.from({ length: 4 }, (_, index) => <li key={index} className="px-4 py-3"><Skeleton className="h-14 w-full" /></li>)}
                    </ul>
                ) : query.isError ? (
                    <p className="p-4 text-sm">Couldn&apos;t load the posts. <button type="button" className="font-medium text-primary-ink hover:underline" onClick={() => query.refetch()}>Retry</button></p>
                ) : posts.length === 0 ? (
                    <p className="p-4 text-sm text-muted-foreground">{EMPTY[status]}</p>
                ) : (
                    <>
                    {selectableIds.length > 0 && <SelectAll selection={selection} ids={selectableIds} />}
                    <ul className="divide-y divide-border">
                        {posts.map((post) => {
                            const purge = post.status === "hidden" ? purgeText(post.purgeAt) : null;
                            const appeal = isAppeal(post);
                            return (
                                <li key={post.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                                    {selectable(post) ? <RowCheckbox selection={selection} id={post.id} title={post.title} /> : <span className="size-4" aria-hidden="true" />}
                                    <div className="min-w-0 flex-1 space-y-1">
                                        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                            <span className="font-medium text-foreground">{post.author.username}</span>
                                            <span>{formatRelative(post.updatedAt)}</span>
                                            <Badge variant={appeal ? "primary" : STATUS[post.status]?.variant || "muted"}>{appeal ? "Appeal" : STATUS[post.status]?.label || post.status}</Badge>
                                            {status === "reported" && <Badge variant="warning">{post.reportCount} {post.reportCount === 1 ? "report" : "reports"}</Badge>}
                                            {purge && <Badge variant="warning" title={`Deleted on ${formatDate(post.purgeAt)}`}>{purge}</Badge>}
                                        </p>
                                        <p className="text-sm font-medium break-words">{post.title}</p>
                                        <p className="text-sm break-words text-muted-foreground">{post.excerpt}</p>
                                        {appeal && (
                                            <p className="text-sm break-words">
                                                <span className="font-medium">Appeal: </span>{post.appealReason || "No reason given."}
                                                {post.hiddenReason && <span className="block text-muted-foreground"><span className="font-medium">Hidden because: </span>{post.hiddenReason}</span>}
                                            </p>
                                        )}
                                        {status === "reported" && (
                                            <ul className="list-disc space-y-0.5 pl-4 text-sm break-words text-muted-foreground">
                                                {(post.reports || []).map((report, index) => <li key={index}>{report.reason}</li>)}
                                            </ul>
                                        )}
                                        {post.status === "hidden" && post.hiddenReason && <p className="text-sm break-words text-muted-foreground"><span className="font-medium">Hidden because: </span>{post.hiddenReason}</p>}
                                        {post.status === "rejected" && post.rejectReason && <p className="text-sm break-words text-muted-foreground"><span className="font-medium">Rejected because: </span>{post.rejectReason}</p>}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1">
                                        {post.status === "published" ? (
                                            <Button asChild variant="ghost" size="sm" className="text-foreground">
                                                <Link href={`/blog/${post.slug}`} target="_blank" rel="noopener" aria-label={`View ${post.title}`}><LuExternalLink aria-hidden="true" />View</Link>
                                            </Button>
                                        ) : (
                                            <RowAction icon={LuEye} label="View" target={post.title} onClick={() => setPreview(post)} />
                                        )}
                                        {(post.status === "pending" || post.status === "hidden") && (
                                            <RowAction
                                                icon={post.status === "hidden" ? LuEye : LuCheck}
                                                label={post.status === "hidden" ? "Show" : appeal ? "Restore" : "Approve"}
                                                target={post.title} tone="primary" disabled={busy}
                                                onClick={() => setApproving({ post, action: post.status === "hidden" ? "show" : "approve" })}
                                            />
                                        )}
                                        {post.status === "pending" && (
                                            <RowAction icon={LuX} label={appeal ? "Reject appeal" : "Reject"} target={post.title} tone="danger" disabled={busy} onClick={() => setTarget({ post, action: "reject" })} />
                                        )}
                                        {post.status === "published" && (
                                            <RowAction icon={LuEyeOff} label="Hide" target={post.title} tone="danger" disabled={busy} onClick={() => setTarget({ post, action: "hide" })} />
                                        )}
                                        {status === "reported" && (
                                            <RowAction icon={LuCheck} label="Dismiss reports" target={post.title} tone="primary" disabled={busy} onClick={() => setDismissing(post)} />
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                    </>
                )}
            </div>

            <BatchBar selection={selection} actions={batchActions} run={(action, ids, reason) => bulk.mutateAsync({ ids, action, reason })} />

            {query.hasNextPage && (
                <div className="mt-3 flex justify-center">
                    <Button variant="outline" size="sm" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                        {query.isFetchingNextPage ? "Loading…" : "Load more"}
                    </Button>
                </div>
            )}
            </>}

            <PreviewDialog post={preview} onClose={() => setPreview(null)} />
            <ConfirmDialog
                open={Boolean(target)}
                onOpenChange={(value) => !value && setTarget(null)}
                title={target ? `${target.action === "hide" ? "Hide" : isAppeal(target.post) ? "Reject the appeal for" : "Reject"} "${target.post.title}"` : ""}
                description={target?.action === "hide"
                    ? "The post leaves the blog and is deleted after the grace period unless it is shown again. The author is told why."
                    : isAppeal(target?.post || {})
                        ? "The post stays hidden and keeps its deletion date. The author is told why."
                        : "The author is told why and can edit and send the post again."}
                confirmLabel={target?.action === "hide" ? "Hide post" : "Reject"}
                reasonLabel="Reason"
                onConfirm={(reason) => run(target.post, target.action, reason)}
            />
            <ConfirmDialog
                open={Boolean(dismissing)}
                onOpenChange={(value) => !value && setDismissing(null)}
                title={dismissing ? `Dismiss the reports on "${dismissing.title}"` : ""}
                description="The post stays published and the open reports are closed."
                confirmLabel="Dismiss reports"
                destructive={false}
                reasonLabel="Reason"
                onConfirm={(reason) => run(dismissing, "dismiss", reason)}
            />
            <ConfirmDialog
                open={Boolean(approving)}
                onOpenChange={(value) => !value && setApproving(null)}
                title={approving ? `${approving.action === "show" ? "Show" : isAppeal(approving.post) ? "Restore" : "Approve"} "${approving.post.title}"?` : ""}
                description={approving?.action === "show" ? "The post appears on the blog again." : "The post is published on the blog."}
                confirmLabel={approving?.action === "show" ? "Show post" : isAppeal(approving?.post || {}) ? "Restore" : "Approve"}
                destructive={false}
                onConfirm={() => run(approving.post, approving.action)}
            />
        </>
    );
}
