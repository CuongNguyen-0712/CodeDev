'use client';

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import { useQueryParams } from "@/router/useQueryParams";

import SearchInput from "@/components/ui/searchInput";

import { Button } from "@/components/shadcn/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/shadcn/collapsible";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/shadcn/empty";

import {
    LuBookOpen,
    LuChevronDown,
    LuMessageSquareText,
    LuSearchX,
} from "react-icons/lu";

// Module data holds message keys; the component translates them at render.
const QUICK_TOPICS = ['course', 'challenge', 'points', 'profile'];

// FAQ ids; the question and answer text is in messages (help.faq.<id>).
const FAQ_IDS = ['enroll', 'withdraw', 'challenge-grading', 'challenge-limit', 'points', 'profile-edit', 'roadmaps', 'feedback'];

export default function HelpPage() {
    const t = useTranslations("help");
    const updateQuery = useQueryParams();

    const [searchQuery, setSearchQuery] = useState("");
    const [openFaq, setOpenFaq] = useState(FAQ_IDS[0]);

    // Search runs over the text the learner sees, so it follows the active locale.
    const faqs = FAQ_IDS.map((id) => ({ id, q: t(`faq.${id}.q`), a: t(`faq.${id}.a`) }));
    const query = searchQuery.trim().toLowerCase();
    const filteredFaqs = faqs.filter(
        (faq) => faq.q.toLowerCase().includes(query) || faq.a.toLowerCase().includes(query)
    );

    return (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            <header className="space-y-2">
                <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{t("title")}</h1>
                <p className="max-w-[60ch] text-sm text-muted-foreground">
                    {t("lead")}
                </p>
            </header>

            <section aria-label={t("searchSection")} className="flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                    <label htmlFor="help-search" className="text-xs font-semibold text-foreground">{t("searchLabel")}</label>
                    <SearchInput
                        id="help-search"
                        name="help-search"
                        placeholder={t("searchPlaceholder")}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onClear={() => setSearchQuery("")}
                    />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">{t("popularTopics")}</span>
                    {QUICK_TOPICS.map((topic) => {
                        const topicQuery = t(`topics.${topic}.query`);
                        const active = query === topicQuery;
                        return (
                            <Button
                                key={topic}
                                type="button"
                                size="xs"
                                variant={active ? 'soft' : 'outline'}
                                aria-pressed={active}
                                onClick={() => setSearchQuery(active ? '' : topicQuery)}
                            >
                                {t(`topics.${topic}.label`)}
                            </Button>
                        );
                    })}
                </div>
            </section>

            <section aria-labelledby="help-faq-heading" className="flex flex-col gap-3">
                <div className="flex min-h-8 items-center justify-between gap-3">
                    <h2 id="help-faq-heading" className="text-base font-semibold text-foreground">
                        {t("faqTitle")}
                    </h2>
                    <span className="text-xs text-muted-foreground tabular" aria-live="polite">
                        {t("faqCount", { count: filteredFaqs.length, total: faqs.length })}
                    </span>
                </div>

                {filteredFaqs.length > 0 ? (
                    <ul className="m-0 list-none divide-y overflow-hidden rounded-lg border bg-card p-0">
                        {filteredFaqs.map((faq) => {
                            const isOpen = openFaq === faq.id;
                            return (
                                <li key={faq.id}>
                                    <Collapsible
                                        open={isOpen}
                                        onOpenChange={(open) => setOpenFaq(open ? faq.id : null)}
                                    >
                                        <h3 className="m-0 text-sm font-medium">
                                            <CollapsibleTrigger className="group/faq flex min-h-12 w-full items-center justify-between gap-4 px-4 py-3 text-left text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                                                <span>{faq.q}</span>
                                                <LuChevronDown
                                                    className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]/faq:rotate-180"
                                                    aria-hidden="true"
                                                />
                                            </CollapsibleTrigger>
                                        </h3>
                                        <CollapsibleContent>
                                            <p className="m-0 max-w-[70ch] px-4 pb-4 text-sm leading-relaxed text-muted-foreground">
                                                {faq.a}
                                            </p>
                                        </CollapsibleContent>
                                    </Collapsible>
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <Empty className="border border-dashed">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <LuSearchX aria-hidden="true" />
                            </EmptyMedia>
                            <EmptyTitle>
                                <h3 className="text-sm font-semibold">{t("emptyTitle")}</h3>
                            </EmptyTitle>
                            <EmptyDescription className="max-w-[48ch] break-words">
                                {t("emptyDescription", { query: searchQuery })}
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                            <Button variant="outline" size="sm" onClick={() => setSearchQuery("")}>
                                {t("clearSearch")}
                            </Button>
                        </EmptyContent>
                    </Empty>
                )}
            </section>

            <section
                aria-labelledby="help-contact-heading"
                className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
            >
                <div className="space-y-1">
                    <h2 id="help-contact-heading" className="text-base font-semibold text-foreground">
                        {t("stuck.title")}
                    </h2>
                    <p className="max-w-[56ch] text-sm text-muted-foreground">
                        {t("stuck.description")}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button asChild variant="outline">
                        <Link href="/learning"><LuBookOpen />{t("stuck.learning")}</Link>
                    </Button>
                    <Button onClick={() => updateQuery({ modal: 'feedback' })}>
                        <LuMessageSquareText />
                        {t("stuck.feedback")}
                    </Button>
                </div>
            </section>
        </div>
    );
}
