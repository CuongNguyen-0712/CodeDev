'use client';

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

import { LuStar } from "react-icons/lu";

const STARS = [1, 2, 3, 4, 5];

/** 1-5 stars as a native radio group (arrow keys move, Space picks); hover previews the choice. */
export function RatingStars({ value, onChange, label, disabled = false, size = "md" }) {
    const t = useTranslations("course.ratings");
    const name = useId();
    const [hover, setHover] = useState(0);
    const shown = hover || value || 0;
    const icon = size === "lg" ? "size-8" : "size-5";

    return (
        <div role="radiogroup" aria-label={label ?? t("yourRating")} className="flex items-center" onMouseLeave={() => setHover(0)}>
            {STARS.map((stars) => (
                <label
                    key={stars}
                    onMouseEnter={() => !disabled && setHover(stars)}
                    className={cn(
                        "relative rounded-md p-0.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                        disabled ? "cursor-default" : "cursor-pointer"
                    )}
                >
                    <input
                        type="radio"
                        name={name}
                        value={stars}
                        checked={value === stars}
                        onChange={() => onChange(stars)}
                        disabled={disabled}
                        className="sr-only"
                    />
                    <LuStar
                        className={cn(icon, "transition-colors", stars <= shown ? "text-xp fill-xp" : "text-muted-foreground")}
                        aria-hidden="true"
                    />
                    <span className="sr-only">{t("star", { count: stars })}</span>
                </label>
            ))}
        </div>
    );
}

/** A comment author's own rating of the course, beside their name. */
export function AuthorStars({ stars }) {
    const t = useTranslations("course.ratings");
    if (!stars) return null;
    return (
        <span className="flex shrink-0 items-center gap-0.5 text-xs font-medium text-foreground tabular" title={t("authorRated", { stars })}>
            <LuStar className="size-3.5 text-xp fill-xp/20" aria-hidden="true" />
            <span className="sr-only">{t("authorRatedShort")}</span>
            {stars}
            <span className="sr-only">{t("outOf")}</span>
        </span>
    );
}
