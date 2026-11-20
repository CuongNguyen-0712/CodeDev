"use client";

import { useTranslations } from "next-intl";

import { LuCheck, LuCircle } from "react-icons/lu";

// Semicircle gauge (pathLength 100, so the dash is the score) over a checklist; a failed row is a button that sends the writer to its field.
export default function ReadinessCard({ result, onFix }) {
    const t = useTranslations("blog.editor");
    const { score, checks } = result;
    return (
        <section aria-labelledby="readiness-heading" className="flex flex-col gap-3">
            <h2 id="readiness-heading" className="text-sm font-semibold">{t("readiness.heading")}</h2>
            <div className="relative mx-auto w-40">
                <svg viewBox="0 0 100 56" role="img" aria-label={t("readiness.score", { n: score })} className="w-full">
                    <path d="M 10 50 A 40 40 0 0 1 90 50" pathLength="100" fill="none" strokeWidth="8" strokeLinecap="round" className="stroke-muted" />
                    {score > 0 && (
                        <path d="M 10 50 A 40 40 0 0 1 90 50" pathLength="100" fill="none" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${score} 100`} className={score >= 80 ? "stroke-success" : "stroke-primary"} />
                    )}
                </svg>
                <p aria-hidden="true" className="absolute inset-x-0 bottom-0 text-center text-2xl leading-none font-bold tabular-nums">{score}</p>
            </div>
            <ul className="flex list-none flex-col gap-1 p-0 text-sm">
                {checks.map((check) => (
                    <li key={check.id}>
                        {check.passed ? (
                            <span className="flex items-center gap-2 px-2 py-1 text-muted-foreground">
                                <LuCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
                                {t(`readiness.${check.id}`)}
                                <span className="sr-only">{t("readiness.done")}</span>
                            </span>
                        ) : (
                            <button type="button" className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" onClick={() => onFix(check.id)}>
                                <LuCircle className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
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
