"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/shadcn/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { Skeleton } from "@/components/shadcn/skeleton";
import ConfirmDialog from "@/components/blog/confirmDialog";
import { READING_PROSE } from "@/components/blog/shared";
import { cn } from "@/lib/utils";
import { deleteLocalDraft, readLocalDraft } from "@/lib/blog/draftStore";
import { recoveryDecision } from "@/lib/blog/localRecovery.mjs";

import { LuCircleAlert, LuInfo } from "react-icons/lu";

const BlogMarkdown = dynamic(() => import("@/components/blog/markdown"), { loading: () => <Skeleton className="h-40 w-full" /> });
const MEDIA_ORIGINS = (process.env.NEXT_PUBLIC_MEDIA_ORIGINS || "https://res.cloudinary.com").split(",");

// The local copy found on open, read once: "offer" can be restored; "stale" (the server moved on since) can only be viewed.
// After a conflict the author's copy waits under `<key>:conflict`, shown the same way when no plain copy is offered.
// `server` is the draft the editor opened with: { title, body, tags, coverUrl, version, savedAt }. `onDone`: Restore or Discard ran.
export default function RecoveryBanner({ storageKey, server, onRestore, onDone }) {
    const t = useTranslations("blog.editor");
    const locale = useLocale();
    const [found, setFound] = useState(null);
    const [confirming, setConfirming] = useState(false);
    const [viewing, setViewing] = useState(false);

    useEffect(() => {
        let live = true;
        (async () => {
            for (const key of [storageKey, `${storageKey}:conflict`]) {
                const local = await readLocalDraft(key);
                const decision = recoveryDecision({ local, server });
                if (decision !== "none") return live && setFound({ key, local, decision });
            }
        })();
        return () => { live = false; };
        // Read once on open: later local writes are this session's own.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storageKey]);

    if (!found) return null;
    const { key, local, decision } = found;
    const time = new Date(local.updatedAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
    const offer = decision === "offer";
    const Icon = offer ? LuInfo : LuCircleAlert;
    const discard = () => {
        deleteLocalDraft(key);
        setFound(null);
        onDone?.();
    };

    return (
        <div
            role="status"
            className={cn(
                "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-3 py-2 text-xs sm:flex-nowrap sm:text-sm",
                offer ? "border-primary-border bg-primary-soft text-primary-soft-foreground" : "border-warning/30 bg-warning-soft text-warning",
            )}
        >
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            <p className="min-w-0 flex-1">{t(key.endsWith(":conflict") ? "recoveryConflict" : offer ? "recoveryOffer" : "recoveryStale", { time })}</p>
            <div className="flex shrink-0 gap-2">
                {offer ? (
                    <Button type="button" size="sm" onClick={() => { onRestore(local); setFound(null); onDone?.(); }}>{t("restore")}</Button>
                ) : (
                    <Button type="button" variant="outline" size="sm" className="border-warning/40 text-foreground hover:bg-warning/15 dark:border-warning/40 dark:hover:bg-warning/15" onClick={() => setViewing(true)}>{t("view")}</Button>
                )}
                {/* Neutral text, so the two actions do not both take the banner's tint. */}
                <Button type="button" variant="ghost" size="sm" className={cn("text-foreground", offer ? "hover:bg-primary/10 dark:hover:bg-primary/15" : "hover:bg-warning/15 dark:hover:bg-warning/15")} onClick={() => setConfirming(true)}>{t("discard")}</Button>
            </div>
            {/* Both cases hold text the server does not have, so Discard always asks. */}
            <ConfirmDialog
                open={confirming}
                onOpenChange={setConfirming}
                title={t("discardTitle")}
                description={t("discardBody")}
                confirmLabel={t("discard")}
                onConfirm={discard}
            />
            {!offer && (
                <Dialog open={viewing} onOpenChange={setViewing}>
                    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
                        <DialogHeader>
                            <DialogTitle>{t("localCopyTitle")}</DialogTitle>
                            <DialogDescription>{t("localCopyHint", { time })}</DialogDescription>
                        </DialogHeader>
                        {local.title && <h2 className="text-2xl font-semibold tracking-tight text-foreground">{local.title}</h2>}
                        {local.body?.trim() && <BlogMarkdown body={local.body} origins={MEDIA_ORIGINS} className={READING_PROSE} />}
                    </DialogContent>
                </Dialog>
            )}
        </div>
    );
}
