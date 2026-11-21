"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";

import { getRevisionAction, listRevisionsAction, restoreRevisionAction } from "@/actions/blog.actions";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/shadcn/empty";
import { ScrollArea } from "@/components/shadcn/scroll-area";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/shadcn/sheet";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/shadcn/tabs";
import ConfirmDialog from "@/components/blog/confirmDialog";
import RevisionDiff from "@/components/blog/revisionDiff";
import { READING_PROSE } from "@/components/blog/shared";
import { ErrorReload } from "@/components/ui/error";
import { useApp } from "@/contexts/appContext";
import { callAction } from "@/lib/actionResult";
import { cn } from "@/lib/utils";

import { LuHistory } from "react-icons/lu";

const BlogMarkdown = dynamic(() => import("@/components/blog/markdown"), { loading: () => <Skeleton className="h-40 w-full" /> });
const MEDIA_ORIGINS = (process.env.NEXT_PUBLIC_MEDIA_ORIGINS || "https://res.cloudinary.com").split(",");
const REASONS = { manual: "reasonManual", commit: "reasonCommit", restore: "reasonRestore", periodic: "reasonPeriodic" };

/**
 * The revision history Sheet: versions, a read view, a line diff against `currentBody`, and restore.
 * `expectedVersion`: the draft version the editor holds (the server refuses a restore on any other).
 * `beforeRestore()` resolves the draft version after saving pending edits, or null when text is still unsaved (the restore is then blocked).
 * `onConflict(draft)`: the server draft a stale restore met (409), for the editor conflict flow.
 * `onRestored(draft)` gets { version, savedAt, title, body, tags, coverUrl }. `readOnly` hides restore.
 */
export default function RevisionHistory({ postId, open, onOpenChange, currentBody, expectedVersion, onRestored, onConflict, beforeRestore, readOnly = false, returnFocusRef }) {
    const t = useTranslations("blog.editor");
    const locale = useLocale();
    const { showAlert } = useApp();
    const [list, setList] = useState({ status: "loading", items: [], error: null });
    const [selected, setSelected] = useState(null);
    const [detail, setDetail] = useState({ id: null, status: "idle", data: null, error: null });
    const [confirming, setConfirming] = useState(false);
    const [restoring, setRestoring] = useState(false);
    const [tab, setTab] = useState("content");
    const listSeq = useRef(0);

    const fetchList = useCallback(() => {
        const seq = ++listSeq.current; // an older answer arriving late is dropped
        return callAction(() => listRevisionsAction({ id: postId })).then(
            (items) => seq === listSeq.current && setList({ status: "ok", items, error: null }),
            (error) => seq === listSeq.current && setList({ status: "error", items: [], error }),
        );
    }, [postId]);
    // Reloaded on every open, so a version saved since shows up; a pick does not outlive the Sheet (see `close`).
    useEffect(() => {
        if (open && postId) fetchList();
    }, [open, postId, fetchList]);
    const retry = () => { setList((s) => ({ ...s, status: "loading" })); fetchList(); };
    const close = (next) => {
        if (!next) {
            setSelected(null);
            setList({ status: "loading", items: [], error: null });
        }
        onOpenChange(next);
    };

    const pick = (id) => {
        setSelected(id);
        setDetail({ id, status: "loading", data: null, error: null });
        // A slower answer for an earlier pick is dropped.
        callAction(() => getRevisionAction({ id: postId, revisionId: id })).then(
            (data) => setDetail((d) => (d.id === id ? { id, status: "ok", data, error: null } : d)),
            (error) => setDetail((d) => (d.id === id ? { id, status: "error", data: null, error } : d)),
        );
    };

    const restore = async () => {
        setRestoring(true);
        try {
            let version = expectedVersion;
            if (beforeRestore) {
                version = await beforeRestore(); // the flush may have bumped it
                if (version == null) return showAlert(409, t("restoreUnsaved"));
            }
            const draft = await callAction(() => restoreRevisionAction({ id: postId, revisionId: selected, expectedVersion: version }));
            onRestored(draft);
            showAlert(200, t("restored"));
            close(false);
        } catch (error) {
            if (error?.status === 409 && error.details?.draft && error.code !== "APPEAL_PENDING") {
                close(false);
                onConflict?.(error.details.draft);
            } else showAlert(error?.status || 500, error?.message || t("restoreFailed"));
        } finally {
            setRestoring(false);
        }
    };

    const when = (value) => new Date(value).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
    const picked = list.items.find((item) => item.id === selected);

    return (
        <>
            <Sheet open={open} onOpenChange={close}>
                <SheetContent
                    className="gap-0 max-sm:w-full sm:max-w-lg"
                    onCloseAutoFocus={(event) => { event.preventDefault(); returnFocusRef?.current?.focus(); }}
                >
                    <SheetHeader>
                        <SheetTitle>{t("historyTitle")}</SheetTitle>
                        <SheetDescription>{t("historyHint")}</SheetDescription>
                    </SheetHeader>
                    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
                        {list.status === "loading" && (
                            <div role="status" aria-busy="true" aria-label={t("loading")} className="flex flex-col gap-2">
                                <Skeleton className="h-12 w-full" />
                                <Skeleton className="h-12 w-full" />
                                <Skeleton className="h-12 w-full" />
                            </div>
                        )}
                        {list.status === "error" && <ErrorReload data={list.error} refetch={retry} compact />}
                        {list.status === "ok" && list.items.length === 0 && (
                            <Empty className="border border-dashed">
                                <EmptyHeader>
                                    <EmptyMedia variant="icon"><LuHistory aria-hidden="true" /></EmptyMedia>
                                    <EmptyTitle><h2 className="text-lg font-medium tracking-tight">{t("historyEmpty")}</h2></EmptyTitle>
                                    <EmptyDescription>{t("historyEmptyBody")}</EmptyDescription>
                                </EmptyHeader>
                            </Empty>
                        )}
                        {list.status === "ok" && list.items.length > 0 && (
                            <>
                                <ScrollArea className="max-h-56 shrink-0 rounded-md border">
                                    <ul aria-label={t("historyList")} className="divide-y">
                                        {list.items.map((item) => (
                                            <li key={item.id}>
                                                <button
                                                    type="button"
                                                    aria-pressed={item.id === selected}
                                                    onClick={() => pick(item.id)}
                                                    className={cn("flex w-full flex-col gap-1 px-3 py-2 text-left outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50", item.id === selected && "bg-muted")}
                                                >
                                                    <span className="flex flex-wrap items-center gap-2">
                                                        <Badge variant="muted">{t(REASONS[item.reason] ?? "reasonPeriodic")}</Badge>
                                                        {item.live && <Badge variant="success">{t("liveBadge")}</Badge>}
                                                    </span>
                                                    <span className="text-xs text-muted-foreground tabular-nums">{when(item.createdAt)} · {t("historyWords", { n: item.words })}</span>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </ScrollArea>
                                {!picked && <p className="text-sm text-muted-foreground">{t("historyPick")}</p>}
                            </>
                        )}
                        {picked && detail.status === "loading" && <Skeleton role="status" aria-label={t("loading")} className="h-40 w-full" />}
                        {picked && detail.status === "error" && <ErrorReload data={detail.error} refetch={() => pick(picked.id)} compact />}
                        {picked && detail.status === "ok" && (
                            <Tabs value={tab} onValueChange={setTab}>
                                <TabsList>
                                    <TabsTrigger value="content">{t("historyContent")}</TabsTrigger>
                                    <TabsTrigger value="compare">{t("historyCompare")}</TabsTrigger>
                                </TabsList>
                                <TabsContent value="content" className="pt-3">
                                    {detail.data.title && <h3 className="mb-3 text-xl font-semibold tracking-tight">{detail.data.title}</h3>}
                                    {detail.data.body.trim()
                                        ? <BlogMarkdown body={detail.data.body} origins={MEDIA_ORIGINS} className={READING_PROSE} />
                                        : <p className="text-sm text-muted-foreground">{t("historyNoContent")}</p>}
                                </TabsContent>
                                <TabsContent value="compare" className="flex flex-col gap-2 pt-3">
                                    <p className="text-xs text-muted-foreground">{t("historyCompareHint")}</p>
                                    <RevisionDiff current={currentBody} other={detail.data.body} />
                                </TabsContent>
                            </Tabs>
                        )}
                    </div>
                    {picked && detail.status === "ok" && !readOnly && (
                        <SheetFooter className="border-t">
                            <p className="text-xs text-muted-foreground">{t("restoreNote")}</p>
                            <Button type="button" disabled={restoring} onClick={() => setConfirming(true)}>{restoring ? t("restoring") : t("restoreVersion")}</Button>
                        </SheetFooter>
                    )}
                </SheetContent>
            </Sheet>
            <ConfirmDialog
                variant="default"
                open={confirming}
                onOpenChange={setConfirming}
                title={t("restoreTitle")}
                description={t("restoreBody")}
                confirmLabel={t("restoreConfirm")}
                onConfirm={restore}
            />
        </>
    );
}
