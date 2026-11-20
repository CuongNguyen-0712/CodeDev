"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

import { LuCheck, LuCircle } from "react-icons/lu";

const ARC = "M 10 50 A 40 40 0 0 1 90 50";
// The icon is keyed on its state, so only a flip replays the pop.
const POP = "animate-in fade-in zoom-in-50 duration-300";

// Semicircle gauge (pathLength 100, so the dash is the score) over a checklist; a failed row is a button that sends the writer to its field.
// `className` is the card frame; at 80 or more the card takes a success tint (data-ready).
export default function ReadinessCard({ result, onFix, className }) {
    const t = useTranslations("blog.editor");
    const { score, checks } = result;
    const ready = score >= 80;
    // Starts at 0 and follows the score a frame later, so the arc sweeps on mount and on every change.
    const [shown, setShown] = useState(0);
    useEffect(() => {
        const frame = requestAnimationFrame(() => setShown(score));
        return () => cancelAnimationFrame(frame);
    }, [score]);
    return (
        <section
            aria-labelledby="readiness-heading"
            data-ready={ready ? "" : undefined}
            className={cn("flex flex-col gap-3 transition-colors duration-500 data-ready:border-success/40 data-ready:bg-success-soft", className)}
        >
            <h2 id="readiness-heading" className="text-sm font-semibold">{t("readiness.heading")}</h2>
            <div className="relative mx-auto w-40">
                <svg viewBox="0 0 100 56" role="img" aria-label={t("readiness.score", { n: score })} className="w-full">
                    <path d={ARC} pathLength="100" fill="none" strokeWidth="8" strokeLinecap="round" className="stroke-muted" />
                    {/* Always drawn so the dash can animate; hidden at 0, where the round cap would leave a dot. */}
                    <path
                        d={ARC}
                        pathLength="100"
                        fill="none"
                        strokeWidth="8"
                        strokeLinecap="round"
                        strokeDasharray={`${shown} 100`}
                        data-arc=""
                        className={cn("transition-[stroke-dasharray,stroke] duration-700 ease-out", shown === 0 && "opacity-0", ready ? "stroke-success" : "stroke-primary")}
                    />
                </svg>
                <p key={score} aria-hidden="true" className="animate-enter absolute inset-x-0 bottom-0 text-center text-2xl leading-none font-bold tabular-nums">{score}</p>
            </div>
            <ul className="flex list-none flex-col gap-1 p-0 text-sm">
                {checks.map((check) => (
                    <li key={check.id}>
                        {check.passed ? (
                            <span className="flex items-center gap-2 px-2 py-1 text-muted-foreground">
                                <LuCheck key="passed" className={cn(POP, "size-4 shrink-0 text-success")} aria-hidden="true" />
                                {t(`readiness.${check.id}`)}
                                <span className="sr-only">{t("readiness.done")}</span>
                            </span>
                        ) : (
                            <button type="button" className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" onClick={() => onFix(check.id)}>
                                <LuCircle key="missing" className={cn(POP, "size-4 shrink-0 text-muted-foreground")} aria-hidden="true" />
                                {t(`readiness.${check.id}`)}
                                <span className="sr-only">{t("readiness.missing")}</span>
                            </button>
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
}
