'use client'

import SignInLink from "@/components/auth/signInLink";
import { useState, useRef } from "react";
import Form from 'next/form';
import { useTranslations } from "next-intl";

import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";

import { ErrorReload } from "@/components/ui/error";
import { courseQueries } from "@/queries/course.query";
import { courseKeys } from "@/keys/course.keys";
import { useCourseComment } from "@/mutations/course.mutation";
import { useApp } from "@/contexts/appContext";
import { TextAreaGroup } from "@/components/ui/input";
import { usePusherChannel } from "@/hooks/usePusherChannel";
import { useHydrated } from "@/hooks/useHydrated";
import { channels, events } from "@/lib/realtime";

import { Button } from "@/components/shadcn/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/shadcn/empty";
import { Skeleton } from "@/components/shadcn/skeleton";

import CommentItem from "./commentItem";
import uniqBy from "lodash/uniqBy";

import { LuLoaderCircle, LuLogIn, LuMessagesSquare, LuSendHorizontal } from "react-icons/lu";

const MAX_COMMENT_LENGTH = 200;

function CommentSkeleton() {
    return (
        <div className="flex flex-col gap-2 px-4 py-3.5" aria-hidden="true">
            <div className="flex items-center gap-2.5">
                <Skeleton className="size-8 rounded-full" />
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-12" />
            </div>
            <div className="space-y-1.5 pl-[42px]">
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-2/3" />
            </div>
        </div>
    );
}

export default function CommentPage({ courseId }) {
    const t = useTranslations("course.comments");
    const inputRef = useRef(null);
    const scrollRef = useRef(null);
    const queryClient = useQueryClient();

    const [comment, setComment] = useState({
        content: '',
    });
    const [fieldError, setFieldError] = useState(null);

    const { data: session, status } = useSession();
    const hydrated = useHydrated();
    const { showAlert: alert } = useApp();
    const useComment = useCourseComment();

    const { data, isLoading, isError, refetch, hasNextPage, fetchNextPage, error, isFetchingNextPage } = useInfiniteQuery(
        courseQueries.comments(courseId)
    );

    const rawComments = data?.pages?.flatMap(page => page.items || []) || [];
    const comments = uniqBy(rawComments, 'id');

    // Realtime discussion feed (new comments + vote counts from other learners).
    const updateComments = (updater) => {
        queryClient.setQueryData(courseKeys.comments(courseId), (oldData) => {
            if (!oldData || !oldData.pages) return oldData;
            return updater(oldData);
        });
    };

    usePusherChannel(courseId ? channels.course(courseId) : null, {
        [events.COMMENT_CREATED]: (newComment) => {
            if (newComment?.stale) {
                queryClient.invalidateQueries({ queryKey: courseKeys.comments(courseId) });
                return;
            }
            if (!newComment?.id) return;

            updateComments((oldData) => {
                // The author already has it from the mutation response.
                const exists = oldData.pages.some(page =>
                    page.items?.some(item => item.id === newComment.id)
                );
                if (exists) return oldData;

                const [firstPage, ...rest] = oldData.pages;
                return {
                    ...oldData,
                    pages: [{ ...firstPage, items: [newComment, ...(firstPage?.items || [])] }, ...rest],
                };
            });
        },

        [events.COMMENT_VOTED]: ({ commentId, upvotes, downvotes } = {}) => {
            if (!commentId) return;

            updateComments((oldData) => ({
                ...oldData,
                pages: oldData.pages.map((page) => ({
                    ...page,
                    items: (page.items || []).map((item) => item.id !== commentId ? item : {
                        ...item,
                        upvotes: Number(upvotes) || 0,
                        downvotes: Number(downvotes) || 0,
                    }),
                })),
            }));
        },
    }, {
        // Events sent while the socket was down are lost: resync the feed.
        onReconnect: () => queryClient.invalidateQueries({ queryKey: courseKeys.comments(courseId) }),
    });

    const scrollToTop = () => {
        if (scrollRef.current) {
            scrollRef.current.scrollTo({
                top: 0,
                behavior: 'smooth'
            });
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (!session) {
            alert(401, t("mustLogin"));
            return;
        }

        if (useComment.isPending) return;

        const trimmed = comment.content.trim();
        if (trimmed.length === 0) {
            setFieldError(t("writeFirstError"));
            inputRef.current?.focus();
            return;
        }

        if (comment.content.length > MAX_COMMENT_LENGTH) {
            setFieldError(t("tooLong", { max: MAX_COMMENT_LENGTH }));
            inputRef.current?.focus();
            return;
        }

        try {
            await useComment.mutateAsync({
                courseId,
                content: trimmed
            });

            setComment({
                content: '',
            });

            inputRef.current?.focus();
            scrollToTop();
        } catch (err) {
            alert(500, err?.message || t("submitFailed"));
        }
    };

    const handleChange = (e) => {
        const { name, value } = e.target;
        setComment(prev => ({
            ...prev,
            [name]: value,
        }));
        if (fieldError) setFieldError(null);
    };

    return (
        <section id="comments" aria-labelledby="course-comments-heading" className="scroll-mt-16 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
                <h2 id="course-comments-heading" className="text-base font-semibold">{t("heading")}</h2>
                {!isLoading && !isError && (
                    <span className="text-xs text-muted-foreground tabular">
                        {t('count', { count: comments.length, shown: `${comments.length}${hasNextPage ? '+' : ''}` })}
                    </span>
                )}
            </div>

            {/* Comment form or guest notice. The page is prerendered for guests: until hydrated and the
                session is known, hold the form's height instead of guessing (a guess that turns out wrong
                is a hydration mismatch, and React rebuilds the whole section). */}
            {!hydrated || status === 'loading' ? (
                <Skeleton className="h-[245px] rounded-lg" role="status" aria-label={t("formLoading")} />
            ) : !session ? (
                <div className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm text-muted-foreground">{t("signInPrompt")}</p>
                    <Button asChild variant="outline" size="sm" className="self-start sm:self-auto">
                        <SignInLink><LuLogIn />{t("signIn")}</SignInLink>
                    </Button>
                </div>
            ) : (
                <Form onSubmit={handleSubmit} className="flex flex-col gap-2 rounded-lg border bg-card p-4" noValidate>
                    <TextAreaGroup
                        label={t("add")}
                        name="content"
                        rows={3}
                        value={comment.content}
                        onChange={handleChange}
                        ref={inputRef}
                        maxLength={MAX_COMMENT_LENGTH}
                        error={fieldError}
                        placeholder={t("placeholder")}
                    />

                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button type="submit" size="sm" disabled={useComment.isPending}>
                            {useComment.isPending ? (
                                <LuLoaderCircle className="animate-spin" aria-hidden="true" />
                            ) : (
                                <LuSendHorizontal aria-hidden="true" />
                            )}
                            {useComment.isPending ? t("posting") : t("post")}
                        </Button>
                    </div>
                </Form>
            )}

            {/* Comments feed */}
            {isLoading ? (
                <div className="divide-y rounded-lg border bg-card">
                    {[0, 1, 2].map((index) => <CommentSkeleton key={index} />)}
                </div>
            ) : isError ? (
                <ErrorReload
                    data={error}
                    refetch={() => refetch()}
                />
            ) : comments.length > 0 ? (
                <div ref={scrollRef} className="flex flex-col gap-2">
                    <ol className="list-none divide-y rounded-lg border bg-card">
                        {comments.map((item) => (
                            <li key={item.id}>
                                <CommentItem
                                    data={item}
                                    courseId={courseId}
                                />
                            </li>
                        ))}
                    </ol>

                    {hasNextPage && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="self-center"
                            onClick={() => fetchNextPage()}
                            disabled={isFetchingNextPage}
                        >
                            {isFetchingNextPage && <LuLoaderCircle className="animate-spin" aria-hidden="true" />}
                            {isFetchingNextPage ? t("loadingMore") : t("loadMore")}
                        </Button>
                    )}
                </div>
            ) : (
                <Empty className="border border-dashed">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <LuMessagesSquare aria-hidden="true" />
                        </EmptyMedia>
                        <EmptyTitle>
                            <h3 className="text-sm font-semibold">{t("emptyTitle")}</h3>
                        </EmptyTitle>
                        <EmptyDescription className="max-w-[48ch]">
                            {t("emptyText")}
                        </EmptyDescription>
                    </EmptyHeader>
                    {/* Guests already get the sign-in prompt above the feed. */}
                    {session && (
                        <EmptyContent>
                            <Button variant="outline" size="sm" onClick={() => inputRef.current?.focus()}>
                                {t("writeFirst")}
                            </Button>
                        </EmptyContent>
                    )}
                </Empty>
            )}
        </section>
    );
}
