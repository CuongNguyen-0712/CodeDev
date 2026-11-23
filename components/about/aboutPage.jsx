"use client";

import SignInLink from "@/components/auth/signInLink";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import { CourseShelf } from "@/components/index";
import { Button } from "@/components/shadcn/button";

import {
    LuArrowRight,
    LuCode,
    LuLibrary,
    LuMap,
    LuTrophy,
} from "react-icons/lu";

// Module data holds message keys; the component translates them at render.
const PRINCIPLES = ["practice", "nextStep", "help"];

const AREAS = [
    { icon: LuLibrary, key: "courses", href: "/course" },
    { icon: LuMap, key: "roadmaps", href: "/roadmap" },
    { icon: LuCode, key: "learning", href: "/learning" },
    { icon: LuTrophy, key: "ranking", href: "/ranking" },
];

/** The catalog in one sentence, from live figures; null without them. */
function catalogSentence(t, format, stats) {
    if (!stats?.courses) return null;
    const n = (value) => format.number(Number(value || 0));
    const work = [
        stats.lessons && t("work.lessons", { count: n(stats.lessons) }),
        stats.coding_challenges && t("work.challenges", { count: n(stats.coding_challenges) }),
        stats.quizzes && t("work.quizzes", { count: n(stats.quizzes) }),
    ].filter(Boolean);
    return t("catalog", {
        courses: n(stats.courses),
        hasFree: String(Boolean(stats.free_courses)),
        free: n(stats.free_courses),
        work: format.list(work, { type: "unit" }),
        hasLanguages: String(Boolean(stats.languages)),
        languages: n(stats.languages),
        hasRoadmaps: String(Boolean(stats.roadmaps)),
        roadmaps: n(stats.roadmaps),
    });
}

export default function AboutPage({ stats = null, courses = [] }) {
    const t = useTranslations("about");
    const format = useFormatter();
    const catalog = catalogSentence(t, format, stats);

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-14 px-4 pt-6 pb-12 sm:px-6 lg:gap-20 lg:pt-10">
            <header className="flex max-w-3xl flex-col gap-4">
                <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-5xl">
                    {t("title")}
                </h1>
                <p className="max-w-[60ch] text-lg leading-relaxed text-pretty text-foreground">
                    {t("lead")}
                </p>
            </header>

            <section aria-labelledby="why-title" className="grid gap-10 lg:grid-cols-12">
                <div className="flex flex-col gap-4 lg:col-span-7">
                    <h2 id="why-title" className="text-2xl font-semibold tracking-tight">
                        {t("why.title")}
                    </h2>
                    <div className="flex max-w-[65ch] flex-col gap-4 text-base leading-relaxed text-foreground">
                        <p>{t("why.p1")}</p>
                        <p>{t("why.p2")}</p>
                        {catalog && <p>{catalog}</p>}
                    </div>
                </div>

                <aside aria-labelledby="areas-title" className="flex flex-col gap-3 lg:col-span-5">
                    <h2 id="areas-title" className="text-base font-semibold text-foreground">
                        {t("areas.title")}
                    </h2>
                    {/* A tone step, not an outlined box: the rows separate by space and their own hover. */}
                    <ul className="flex list-none flex-col gap-1 rounded-lg bg-canvas p-1.5">
                        {AREAS.map(({ icon: Icon, key, href }) => (
                            <li key={href}>
                                <Link
                                    href={href}
                                    className="group flex items-center gap-3 rounded-md px-3 py-3 outline-none transition-colors hover:bg-background focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-background/80"
                                >
                                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-background text-foreground">
                                        <Icon className="size-4" aria-hidden="true" />
                                    </span>
                                    <span className="flex min-w-0 flex-1 flex-col">
                                        <span className="text-sm font-semibold text-foreground">{t(`areas.${key}.title`)}</span>
                                        <span className="text-sm text-muted-foreground">{t(`areas.${key}.description`)}</span>
                                    </span>
                                    <LuArrowRight
                                        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                                        aria-hidden="true"
                                    />
                                </Link>
                            </li>
                        ))}
                    </ul>
                </aside>
            </section>

            <CourseShelf
                courses={courses}
                title={t("shelf.title")}
                lead={t("shelf.lead")}
                className="flex w-full flex-col gap-8"
                titleClassName="text-2xl font-semibold tracking-tight"
            />

            <section aria-labelledby="principles-title" className="flex flex-col gap-8">
                <h2 id="principles-title" className="text-2xl font-semibold tracking-tight">
                    {t("principles.title")}
                </h2>
                <ul className="flex list-none flex-col gap-10">
                    {PRINCIPLES.map((key) => (
                        <li key={key} className="grid gap-2 sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] sm:gap-10">
                            <h3 className="text-lg font-semibold text-foreground">{t(`principles.${key}.title`)}</h3>
                            <p className="max-w-[62ch] text-base leading-relaxed text-foreground">
                                {t(`principles.${key}.description`)}
                            </p>
                        </li>
                    ))}
                </ul>
            </section>

            <section
                aria-labelledby="about-cta-title"
                className="flex flex-col gap-5 rounded-lg bg-canvas p-6 sm:p-8 md:flex-row md:items-center md:justify-between"
            >
                <div className="flex flex-col gap-2">
                    <h2 id="about-cta-title" className="text-xl font-semibold tracking-tight">
                        {t("cta.title")}
                    </h2>
                    <p className="max-w-[52ch] text-base leading-relaxed text-foreground">
                        {t("cta.description")}
                    </p>
                </div>
                <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                    <Button asChild>
                        <Link href="/course">
                            <LuLibrary />
                            {t("cta.browse")}
                        </Link>
                    </Button>
                    <Button asChild variant="outline">
                        <SignInLink>{t("cta.create")}</SignInLink>
                    </Button>
                </div>
            </section>
        </div>
    );
}
