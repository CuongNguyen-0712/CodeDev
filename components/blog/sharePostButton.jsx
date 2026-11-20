"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/shadcn/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/shadcn/tooltip";
import { useApp } from "@/contexts/appContext";
import { cn } from "@/lib/utils";

import { shareLinks } from "@/lib/blog/shareLinks.mjs";

import { LuFacebook, LuLink, LuLinkedin, LuShare2, LuTwitter } from "react-icons/lu";

// Ghost icon buttons: a 40px tap target below lg, 32px in the desktop rail.
const ICON_BUTTON = "size-10 text-muted-foreground hover:text-foreground lg:size-8";

function Tip({ label, children }) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>{children}</TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}

// The device's share sheet on touch screens; otherwise copies the post's URL, as CopyCourseLink
// does for courses (components/course/params/courseIslands.jsx). `copy` labels it as the copy-link button.
export default function SharePostButton({ slug, title, copy = false, className }) {
    const t = useTranslations("blog.actions");
    const { showAlert: alert } = useApp();
    const label = copy ? t("copyPostLink") : t("share");
    const Icon = copy ? LuLink : LuShare2;
    const share = async () => {
        const url = `${window.location.origin}/blog/${slug}`;
        // Desktop browsers have navigator.share too, but there a click on "Copy link" should copy.
        if (navigator.share && window.matchMedia?.("(pointer: coarse)").matches) {
            // Rejects when the reader closes the sheet: nothing to report.
            await navigator.share({ url, title }).catch(() => { });
            return;
        }
        try {
            await navigator.clipboard.writeText(url);
            alert(200, t("linkCopied"));
        } catch {
            alert(0, t("copyLink", { url }));
        }
    };

    return (
        <Tip label={label}>
            <Button variant="ghost" size="icon" className={cn(ICON_BUTTON, className)} onClick={share} aria-label={label}>
                <Icon aria-hidden="true" />
            </Button>
        </Tip>
    );
}

// One row of ghost icons: copy link, then the three networks, each opening in a new tab. `url` is the post's absolute URL.
export function ShareLinks({ slug, title, url }) {
    const t = useTranslations("blog.page");
    const links = shareLinks(url, title);
    const items = [
        ["x", LuTwitter, t("shareOnX")],
        ["facebook", LuFacebook, t("shareOnFacebook")],
        ["linkedin", LuLinkedin, t("shareOnLinkedin")],
    ];
    return (
        // -ml-2 puts the first icon's glyph on the label's left edge.
        <div className="-ml-2 flex items-center gap-0.5">
            <SharePostButton slug={slug} title={title} copy />
            {items.map(([key, Icon, label]) => (
                <Tip key={key} label={label}>
                    <Button asChild variant="ghost" size="icon" className={ICON_BUTTON}>
                        <a href={links[key]} target="_blank" rel="noopener noreferrer" aria-label={label}>
                            <Icon aria-hidden="true" />
                        </a>
                    </Button>
                </Tip>
            ))}
        </div>
    );
}
