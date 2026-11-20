"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/shadcn/sheet";

const KEY = "blog.editor.panel";
const QUERY = "(min-width: 1024px)";
const subscribe = (onChange) => {
    const mq = window.matchMedia?.(QUERY);
    mq?.addEventListener("change", onChange);
    return () => mq?.removeEventListener("change", onChange);
};
// Without matchMedia (jsdom, old browsers) and on the server the inline panel is assumed.
const wide = () => window.matchMedia?.(QUERY).matches ?? true;

// Remembered across visits; `memory` keeps the choice for the page when storage is blocked.
const listeners = new Set();
let memory = true;
const subscribeInline = (onChange) => { listeners.add(onChange); return () => listeners.delete(onChange); };
const readInline = () => {
    try { return localStorage.getItem(KEY) !== "closed"; } catch { return memory; }
};
const writeInline = (open) => {
    memory = open;
    try { localStorage.setItem(KEY, open ? "open" : "closed"); } catch { /* not remembered */ }
    listeners.forEach((fn) => fn());
};

/** Open state for the panel: remembered inline from `lg`, a throwaway Sheet below it. */
export function useEditorPanel() {
    const desktop = useSyncExternalStore(subscribe, wide, () => true);
    const inline = useSyncExternalStore(subscribeInline, readInline, () => true);
    const [sheet, setSheet] = useState(false);
    const toggle = useCallback(() => (desktop ? writeInline(!inline) : setSheet((open) => !open)), [desktop, inline]);
    return { desktop, open: desktop ? inline : sheet, toggle, setSheet };
}

// The same content sits in the aside from `lg` and in a Sheet below it, so ids stay unique.
export default function EditorPanel({ panel, children }) {
    const t = useTranslations("blog.editor");
    if (panel.desktop) {
        return panel.open ? (
            <aside aria-label={t("panelLabel")} className="flex w-64 shrink-0 flex-col gap-6 self-start lg:sticky lg:top-[calc(3rem+2.75rem+1.5rem)] lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto">{children}</aside>
        ) : null;
    }
    return (
        <Sheet open={panel.open} onOpenChange={panel.setSheet}>
            <SheetContent className="overflow-y-auto">
                <SheetHeader>
                    <SheetTitle>{t("panelLabel")}</SheetTitle>
                    <SheetDescription className="sr-only">{t("panelHint")}</SheetDescription>
                </SheetHeader>
                <div className="flex flex-col gap-6 px-4 pb-6">{children}</div>
            </SheetContent>
        </Sheet>
    );
}
