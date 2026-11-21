"use client";

import { useOptimistic, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";

import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/shadcn/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";

import { useFeedNav } from "@/components/blog/feedTransition";
import { useMajorLabel } from "@/components/blog/majorLabel";
import { blogHref } from "@/lib/blog/filters.mjs";
import { majorDot } from "@/lib/blog/majors.mjs";
import { cn } from "@/lib/utils";

import { LuSearch, LuX } from "react-icons/lu";

// Below lg a topic is a pill in a sideways-scrolling row (32px drawn, a 40px tap area reaching into the row's padding);
// from lg it is a row of a vertical list with a left rule. A major with no posts stays in its place, muted, so the
// list never reorders or jumps; its page is the empty state that invites the first post.
const ITEM = "relative flex h-8 transition-[color,background-color,border-color] duration-200 items-center gap-1.5 rounded-full border bg-background px-3 text-sm whitespace-nowrap text-foreground hover:border-primary/40 hover:bg-primary-soft lg:h-auto lg:rounded-none lg:border-0 lg:border-l-2 lg:border-transparent lg:bg-transparent lg:py-1.5 lg:pr-0 lg:pl-3 lg:hover:border-primary/40 lg:hover:bg-transparent after:absolute after:inset-x-0 after:-inset-y-1.5 lg:after:hidden";
const ITEM_ON = "border-primary bg-primary text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground dark:text-white lg:border-primary lg:bg-transparent lg:font-semibold lg:text-foreground lg:hover:bg-transparent lg:hover:text-foreground dark:lg:text-foreground";

/** Search, sort and topics of /blog. Every control keeps the other filters in the URL (`q`, `tag`, `sort`). */
export default function BlogFilters({ filters, topics }) {
    const t = useTranslations("blog.feed");
    const router = useRouter();
    const label = useMajorLabel();
    const { tag, sort, q } = filters;
    // A filter change runs in the feed's transition: the chosen topic lights up at once, the feed dims until the new posts arrive.
    const { start } = useFeedNav();
    const [shownTag, setShownTag] = useOptimistic(tag);
    const go = (href, nextTag = tag) => start(() => {
        setShownTag(nextTag);
        router.push(href);
    });
    const onTopic = (event, href, nextTag) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        go(href, nextTag);
    };
    const [text, setText] = useState(q || "");
    // The URL's q can change while this stays mounted (clear link, back/forward): follow it without a remount, which would drop focus.
    const [prevQ, setPrevQ] = useState(q);
    if (q !== prevQ) {
        setPrevQ(q);
        setText(q || "");
    }

    const inputRef = useRef(null);
    const clear = () => {
        setText("");
        inputRef.current?.focus();
        if (q) go(blogHref({ tag, sort }));
    };

    const submit = (event) => {
        event.preventDefault();
        const value = text.trim();
        // One character is ignored by the server; an empty box clears the search.
        if (value.length === 1) return;
        go(blogHref({ tag, sort, q: value || null }));
    };

    return (
        <div className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start">
            <div className="flex gap-2 lg:flex-col lg:gap-4">
                {/* A GET form, so Enter submits it; without script it still reaches /blog?q=. */}
                <form role="search" action="/blog" method="get" onSubmit={submit} className="min-w-0 flex-1 lg:space-y-1.5">
                    <label htmlFor="blog-search" className="hidden text-xs font-semibold text-muted-foreground lg:block">{t("search")}</label>
                    {tag && <input type="hidden" name="tag" value={tag} />}
                    {sort === "top" && <input type="hidden" name="sort" value="top" />}
                    <InputGroup className="rounded-full max-lg:h-10">
                        <InputGroupAddon aria-hidden="true"><LuSearch /></InputGroupAddon>
                        <InputGroupInput
                            id="blog-search"
                            ref={inputRef}
                            name="q"
                            type="search"
                            value={text}
                            onChange={(event) => setText(event.target.value)}
                            placeholder={t("searchPlaceholder")}
                            aria-label={t("search")}
                            autoComplete="off"
                            // The clear link below is the only ×: the browser's own cancel button would be a second one.
                            className="[&::-webkit-search-cancel-button]:appearance-none"
                            minLength={2}
                            maxLength={100}
                        />
                        {text && (
                            <InputGroupAddon align="inline-end">
                                {/* Empties the box at once and, when a search is applied, drops it from the URL; focus stays in the box for the next query. */}
                                <InputGroupButton size="icon-xs" className="rounded-full" aria-label={t("clearSearch")} onClick={clear}>
                                    <LuX aria-hidden="true" />
                                </InputGroupButton>
                            </InputGroupAddon>
                        )}
                    </InputGroup>
                </form>
                <div className="flex shrink-0 flex-col gap-1.5">
                    <span id="blog-sort-label" className="hidden text-xs font-semibold text-muted-foreground lg:block">{t("sort")}</span>
                    <Select value={sort} onValueChange={(value) => go(blogHref({ tag, sort: value, q }))}>
                        <SelectTrigger size="sm" className="w-28 text-xs max-lg:data-[size=sm]:h-10 sm:w-36 lg:w-full" aria-labelledby="blog-sort-label">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent align="end">
                            <SelectItem value="new">{t("sortNew")}</SelectItem>
                            <SelectItem value="top">{t("sortTop")}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>

            {topics.length > 0 && (
                <nav aria-labelledby="blog-topics-label" className="space-y-2">
                    <h2 id="blog-topics-label" className="hidden text-xs font-semibold text-muted-foreground lg:block">{t("byTopic")}</h2>
                    <ul className="-mx-4 flex list-none flex-nowrap gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] *:shrink-0 sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-col lg:gap-0 lg:p-0">
                        <li>
                            <Link href={blogHref({ sort, q })} onClick={(event) => onTopic(event, blogHref({ sort, q }), undefined)} aria-current={shownTag ? undefined : "page"} className={cn(ITEM, !shownTag && ITEM_ON)}>
                                {t("allTopics")}
                            </Link>
                        </li>
                        {topics.map(({ name, posts }) => (
                            <li key={name}>
                                <Link
                                    href={blogHref({ tag: name, sort, q })}
                                    onClick={(event) => onTopic(event, blogHref({ tag: name, sort, q }), name)}
                                    aria-current={name === shownTag ? "page" : undefined}
                                    className={cn(ITEM, posts === 0 && name !== shownTag && "text-muted-foreground", name === shownTag && ITEM_ON)}
                                >
                                    <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", majorDot(name), posts === 0 && name !== shownTag && "opacity-40")} />
                                    {label(name)}
                                    {posts != null && (
                                        <span className="text-xs tabular-nums opacity-70 lg:ml-auto">
                                            {posts}<span className="sr-only"> {t("postsUnit", { count: posts })}</span>
                                        </span>
                                    )}
                                </Link>
                            </li>
                        ))}
                    </ul>
                </nav>
            )}
        </div>
    );
}
