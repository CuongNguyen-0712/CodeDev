"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/shadcn/button";
import { useApp } from "@/contexts/appContext";

import { LuShare2 } from "react-icons/lu";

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
