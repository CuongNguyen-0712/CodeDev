import { keepPreviousData } from "@tanstack/react-query";

import { courseClient } from "../clients/course.client";

import { courseKeys } from "@/keys/course.keys";
import { QUERY_TIMES } from "@/lib/queryTimes";

export const courseQueries = {
    // Public course page (+ the viewer's enrolment); register / withdraw / progress invalidate it.
    // The locale is always in the key (en too), so the server's prefetch matches the browser's read.
    details(courseId, locale) {
        return {
            queryKey: [...courseKeys.details(courseId), locale],
            queryFn: () => courseClient.getDetails(courseId, { locale }),
            ...QUERY_TIMES.catalog,
        }
    },

    // The signed-in viewer's favourite / enrolment / progress / ownership of a course; the page and
    // `details` are cached for everyone. Read both through hooks/useCourseDetails.
    viewer(status, courseId) {
        return {
            queryKey: courseKeys.viewer(courseId),
            queryFn: () => courseClient.getViewerState(courseId),
            enabled: status === 'authenticated' && !!courseId,
            ...QUERY_TIMES.personal,
        }
    },

    /**
     * @param {Record<string,string>} params canonical query from lib/listFilters (`toQueryParams`)
     * Each distinct query is its own cache entry, so going back to an earlier search is instant;
     * the previous results stay on screen while a new query loads.
     */
    list(params = {}, { limit, locale } = {}) {
        const query = limit ? { ...params, limit: String(limit) } : params;
        return {
            queryKey: [...courseKeys.list(query), locale],

            initialPageParam: null,

            queryFn: ({ pageParam }) =>
                courseClient.getList({
                    ...query,
                    ...(pageParam ? { lastId: pageParam } : {}),
                }, { locale }),

            getNextPageParam: (lastPage) => {
                if (!lastPage.hasMore) return undefined;

                return lastPage.lastId;
            },

            placeholderData: keepPreviousData,
            ...QUERY_TIMES.catalog,
        };
    },

    filters(locale) {
        return {
            queryKey: [...courseKeys.filters(), locale],
            queryFn: () => courseClient.getFilters({ locale }),
            ...QUERY_TIMES.reference,
        };
    },

    // Lesson content + the learner's lesson state; submitting a lesson invalidates courseKeys.all.
    // Kept for a while so switching back to a lesson is instant.
    // The locale is in the key so a language switch never shows the other language's body.
    learning(lessonId, locale) {
        return {
            queryKey: [...courseKeys.learning(lessonId), locale],
            queryFn: () => courseClient.getLearning({ lessonId, locale }),
            enabled: !!lessonId,
            ...QUERY_TIMES.personal,
        };
    },

    // Other learners post and vote: short stale time, refreshed when the tab regains focus.
    comments(courseId) {
        return {
            queryKey: courseKeys.comments(courseId),
            initialPageParam: null,
            queryFn: ({ pageParam }) =>
                courseClient.getComments({
                    courseId,
                    cursor: pageParam || undefined
                }),
            getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
            enabled: !!courseId,
            ...QUERY_TIMES.live,
            // New comments and votes arrive over Pusher; a focus refetch would reload every page.
            refetchOnWindowFocus: false,
        };
    },

    // The course average and the learner's own rating (plan 12); `status` keeps signed-out reads apart.
    rating(courseId, status) {
        return {
            queryKey: [...courseKeys.rating(courseId), status],
            queryFn: () => courseClient.getRating({ courseId }),
            enabled: !!courseId && status !== 'loading',
            ...QUERY_TIMES.personal,
        };
    }
}
