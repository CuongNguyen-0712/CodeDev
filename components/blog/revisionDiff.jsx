"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";

import { ScrollArea } from "@/components/shadcn/scroll-area";
import { lineDiff } from "@/lib/blog/lineDiff.mjs";
import { cn } from "@/lib/utils";

const ROW = {
    add: { mark: "+", word: "diffAdd", className: "bg-success-soft text-success" },
    del: { mark: "−", word: "diffDel", className: "bg-destructive-soft text-destructive" },
    same: { mark: "", word: "diffSame", className: "text-muted-foreground" },
};

// Line diff from `current` (what is in the editor) to `other` (a version): + is only in `other`, - only in `current`.
export default function RevisionDiff({ current, other }) {
    const t = useTranslations("blog.editor");
    const rows = useMemo(() => lineDiff(current, other), [current, other]);
    if (rows[0]?.type === "too-large") return <p className="text-sm text-muted-foreground">{t("diffTooLarge")}</p>;
    if (rows.every((row) => row.type === "same")) return <p className="text-sm text-muted-foreground">{t("diffEqual")}</p>;
    return (
        <ScrollArea className="max-h-[50vh] rounded-md border">
            <div role="list" className="min-w-max font-mono text-xs">
                {rows.map((row, i) => {
                    const { mark, word, className } = ROW[row.type];
                    return (
                        <div role="listitem" key={i} className={cn("flex gap-2 px-2 py-0.5 whitespace-pre", className)}>
                            <span aria-hidden="true" className="w-3 shrink-0 select-none">{mark}</span>
                            {row.type !== "same" && <span className="sr-only">{t(word)}</span>}
                            <span>{row.text || " "}</span>
                        </div>
                    );
                })}
            </div>
        </ScrollArea>
    );
}
