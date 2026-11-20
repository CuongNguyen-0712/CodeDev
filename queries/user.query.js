import { keepPreviousData } from "@tanstack/react-query";

import { userClient } from "@/clients/user.client";

import { userKeys } from "@/keys/user.keys";
import { QUERY_TIMES } from "@/lib/queryTimes";

export const userQueries = {
    me(status) {
        return {
            queryKey: userKeys.me(),
            queryFn: () => userClient.getMe(),
            enabled: status === 'authenticated',
            // Profile / points: changed by the user's own actions, which invalidate userKeys.
            ...QUERY_TIMES.profile,
            refetchOnWindowFocus: false,
        };
    },

    overview(status, locale) {
        return {
            queryKey: [...userKeys.overview(), locale],
            queryFn: () => userClient.getOverview({ locale }),
            enabled: status === 'authenticated',
            ...QUERY_TIMES.personal,
            refetchOnWindowFocus: true,
        };
    },

    courseProgress(status, params, locale) {
        return {
            queryKey: [...userKeys.courseProgressList(params), locale],

            enabled: status === 'authenticated',

            initialPageParam: null,

            queryFn: ({ pageParam }) =>
                userClient.getCourseProgress({
                    ...params,
                    ...(pageParam ? { nextCursor: pageParam } : {}),
                }, { locale }),

            getNextPageParam: (lastPage) =>
                lastPage?.hasMore ? lastPage.nextCursor : undefined,

            placeholderData: keepPreviousData,
            ...QUERY_TIMES.personal,
            refetchOnWindowFocus: true,
        };
    },

    /** Inbox pages (useInfiniteQuery); the count is `notificationCount`. */
    notifications(status, { unread = false } = {}) {
        return {
            queryKey: userKeys.notificationList(unread),
            queryFn: ({ pageParam }) =>
                userClient.getNotifications({
                    ...(unread ? { unread: 1 } : {}),
                    ...(pageParam ? { nextCursor: pageParam } : {}),
                }),
            initialPageParam: null,
            getNextPageParam: (lastPage) => (lastPage?.hasMore ? lastPage.nextCursor : undefined),
            enabled: status === 'authenticated',
            ...QUERY_TIMES.personal,
        };
    },

    /** Unread notification count (number), for the bell. Under the `notifications` prefix, so its invalidations cover it. */
    notificationCount(status) {
        return {
            queryKey: userKeys.notificationCount(),
            queryFn: () => userClient.getUnreadNotificationCount(),
            enabled: status === 'authenticated',
            ...QUERY_TIMES.personal,
            refetchOnWindowFocus: true,
        };
    },

    /** Level table + EXP history pages (useInfiniteQuery). */
    experience(status) {
        return {
            queryKey: userKeys.experience(),
            queryFn: ({ pageParam }) => userClient.getExperience(pageParam),
            initialPageParam: null,
            getNextPageParam: (lastPage) => lastPage?.next || undefined,
            enabled: status === 'authenticated',
            ...QUERY_TIMES.personal,
        };
    },

    /** One leaderboard (board + period); shown while the next one loads. */
    ranking(status, board, period) {
        return {
            queryKey: userKeys.ranking(board, period),
            queryFn: () => userClient.getRanking({ board, period }),
            enabled: status === 'authenticated',
            placeholderData: keepPreviousData,
            ...QUERY_TIMES.personal,
        };
    },

    ranks(status) {
        return {
            queryKey: userKeys.ranks(),
            queryFn: () => userClient.getMyRanks(),
            enabled: status === 'authenticated',
            ...QUERY_TIMES.personal,
        };
    },

    privacy(status) {
        return {
            queryKey: userKeys.privacy(),
            queryFn: () => userClient.getPrivacy(),
            enabled: status === 'authenticated',
            ...QUERY_TIMES.profile,
        };
    },

    sessions(status) {
        return {
            queryKey: userKeys.sessions(),
            queryFn: () => userClient.getSessions(),
            enabled: status === 'authenticated',
            ...QUERY_TIMES.personal,
            refetchOnWindowFocus: true,
        };
    },

    avatars(status) {
        return {
            queryKey: userKeys.avatars(),
            queryFn: () => userClient.getAvatars(),
            enabled: status === 'authenticated',
            ...QUERY_TIMES.profile,
            refetchOnWindowFocus: false,
        };
    },

    signInMethods(status) {
        return {
            queryKey: userKeys.signInMethods(),
            queryFn: () => userClient.getSignInMethods(),
            enabled: status === 'authenticated',
            ...QUERY_TIMES.personal,
        };
    },

    learningProgress(status, courseId, locale) {
        return {
            queryKey: [...userKeys.learningProgress(courseId), locale],
            queryFn: () => userClient.getLearningProgress({ courseId }, { locale }),
            enabled: status === 'authenticated',
            ...QUERY_TIMES.personal,
            refetchOnWindowFocus: true,
        };
    },

    users(status, search) {
        return {
            queryKey: userKeys.users(search?.trim() || ''),
            enabled: status === 'authenticated',
            queryFn: ({ pageParam }) =>
                userClient.getUsers({
                    ...(search?.trim() ? { search: search.trim() } : {}),
                    ...(pageParam ? { cursor: pageParam } : {}),
                }),
            initialPageParam: null,
            getNextPageParam: (lastPage) => lastPage?.nextCursor || undefined,
            placeholderData: keepPreviousData,
            ...QUERY_TIMES.personal,
        };
    }
}
