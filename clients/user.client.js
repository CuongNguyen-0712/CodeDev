import { apiClient } from '@/clients/api.client';
import { getBadge } from '@/clients/badges.client';

export const userClient = {
    signUp: async (data) => {
        return await apiClient.post('/user/signup', data);
    },

    getMe: async () => {
        const res = await apiClient.get('/user/me');
        const user = Array.isArray(res.data) ? res.data[0] : res.data;
        return user;
    },

    getOverview: async ({ locale } = {}) => {
        const res = await apiClient.get('/user/overview', { params: { locale } });
        return res.data;
    },

    getCourseProgress: async (params, { locale } = {}) => {
        const res = await apiClient.get('/user/course-progress', { params: { ...params, locale } });
        return res.data;
    },

    // One inbox page: { items, hasMore, nextCursor }.
    getNotifications: async (params) => {
        const res = await apiClient.get('/user/notifications', { params });
        return res.data;
    },

    // Unread notifications, number; shares one request with the chat badge.
    getUnreadNotificationCount: () => getBadge('notifications'),

    getLearningProgress: async (params, { locale } = {}) => {
        const res = await apiClient.get('/user/learning-progress', { params: { ...params, locale } });
        return res.data;
    },

    // Level table + one page of EXP history; `cursor` is the previous page's `next`.
    getExperience: async (cursor) => {
        const res = await apiClient.get('/user/experience', {
            params: cursor ? { beforeAt: cursor.createdAt, beforeId: cursor.id } : {},
        });
        return res.data;
    },

    // ?board=overall|exp|points&period=all|30d -> { entries, me, tiers, isPublic, updatedAt }
    getRanking: async ({ board, period }) => {
        const res = await apiClient.get('/ranking', { params: { board, period } });
        return res.data;
    },

    // { overall, exp, points }: the caller's all-time standing on each board.
    getMyRanks: async () => {
        const res = await apiClient.get('/ranking/me');
        return res.data;
    },

    getPrivacy: async () => {
        const res = await apiClient.get('/user/privacy');
        return res.data;
    },

    getSessions: async () => {
        const res = await apiClient.get('/user/sessions');
        return res.data || [];
    },

    revokeSession: async (sessionId) => {
        const res = await apiClient.delete('/user/sessions', { data: { sessionId } });
        return res.data;
    },

    revokeOtherSessions: async () => {
        const res = await apiClient.delete('/user/sessions', { data: { others: true } });
        return res.data;
    },

    getAvatars: async () => {
        const res = await apiClient.get('/user/avatars');
        return res.data || [];
    },

    getSignInMethods: async () => {
        const res = await apiClient.get('/user/accounts');
        return res.data || { password: false, providers: [] };
    },

    disconnectProvider: async (provider) => {
        const res = await apiClient.delete(`/user/accounts/${provider}`);
        return res.data;
    },

    // Connect refused because the provider account is another user's (plan 12.4).
    getLinkConflict: async () => {
        const res = await apiClient.get('/user/delete-unverified');
        return res.data?.conflict || null;
    },

    deleteUnverified: async (confirm) => {
        return await apiClient.post('/user/delete-unverified', { confirm });
    },

    deleteAccount: async ({ confirm, password }) => {
        return await apiClient.post('/user/delete-account', { confirm, password });
    },

    getUsers: async (params) => {
        const res = await apiClient.get('/users', { params });
        return res.data;
    },

    // { items, nextCursor }; ?search=&cursor=
    getFriends: async (params) => {
        const res = await apiClient.get('/friends', { params });
        return res.data;
    },

    // ?direction=received|sent&cursor= -> { items, nextCursor }
    getFriendInvitations: async (params) => {
        const res = await apiClient.get('/friends/invitations', { params });
        return res.data;
    },

    // { friends, received, teamInvitations }
    getFriendCounts: async () => {
        const res = await apiClient.get('/friends/counts');
        return res.data;
    },

    // { items, nextCursor }; ?cursor=
    getTeamInvitations: async (params) => {
        const res = await apiClient.get('/teams/invitations', { params });
        return res.data;
    },

    getTeamMembers: async (teamId) => {
        const res = await apiClient.get(`/teams/${teamId}/members`);
        return res.data;
    },
};