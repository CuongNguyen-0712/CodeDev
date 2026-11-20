"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/shadcn/button";
import { useApp } from "@/contexts/appContext";

import { shareLinks } from "@/lib/blog/shareLinks.mjs";

import { LuFacebook, LuLinkedin, LuShare2, LuTwitter } from "react-icons/lu";

// The device's share sheet where there is one (phones); otherwise copies the post's URL,
// as CopyCourseLink does for courses (components/course/params/courseIslands.jsx).
export default function SharePostButton({ slug, title, className }) {
    const t = useTranslations("blog.actions");
    const { showAlert: alert } = useApp();
    const share = async () => {
        const url = `${window.location.origin}/blog/${slug}`;
        if (navigator.share) {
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
        <Button variant="ghost" className={className} onClick={share}>
            <LuShare2 aria-hidden="true" />
            {t("share")}
        </Button>
    );
}

// The share/copy button plus the three networks, each opening in a new tab. `url` is the post's absolute URL.
export function ShareLinks({ slug, title, url }) {
    const t = useTranslations("blog.page");
    const links = shareLinks(url, title);
    const items = [
        ["x", LuTwitter, t("shareOnX")],
        ["facebook", LuFacebook, t("shareOnFacebook")],
        ["linkedin", LuLinkedin, t("shareOnLinkedin")],
    ];
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            {items.map(([key, Icon, label]) => (
                <Button key={key} asChild variant="outline" size="icon" className="max-lg:size-10">
                    <a href={links[key]} target="_blank" rel="noopener noreferrer" aria-label={label}>
                        <Icon aria-hidden="true" />
                    </a>
                </Button>
            ))}
            <SharePostButton slug={slug} title={title} className="text-muted-foreground max-lg:h-10" />
        </div>
    );
}
