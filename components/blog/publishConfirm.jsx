"use client";

import { useTranslations } from "next-intl";

import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { Spinner } from "@/components/shadcn/spinner";
import { useMajorLabel } from "@/components/blog/majorLabel";
import PostCover from "@/components/blog/postCover";

// Asked before a post goes out for the first time: what readers will see on the card, and how ready it is.
export default function PublishConfirm({ open, onOpenChange, title, tags, cover, score, confirmLabel, busy = false, onConfirm }) {
    const t = useTranslations("blog.editor");
    const tMine = useTranslations("blog.mine");
    const majorLabel = useMajorLabel();
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("confirmPublishTitle")}</DialogTitle>
                    <DialogDescription>{t("confirmPublishBody")}</DialogDescription>
                </DialogHeader>
                <div className="flex gap-3">
                    <PostCover post={{ cover }} className="w-24 shrink-0 self-start rounded-lg [&>svg]:size-5" sizes="96px" />
                    <div className="min-w-0 flex-1 space-y-2">
                        <p className="font-semibold break-words text-foreground">{title}</p>
                        <div className="flex flex-wrap gap-1">
                            {tags.map((slug) => <Badge key={slug} variant="outline">{majorLabel(slug)}</Badge>)}
                        </div>
                        <p className="text-sm text-muted-foreground tabular-nums">{t("readiness.score", { n: score })}</p>
                    </div>
                </div>
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tMine("cancel")}</Button>
                    <Button type="button" disabled={busy} onClick={onConfirm}>
                        {busy && <Spinner />}
                        {confirmLabel}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
