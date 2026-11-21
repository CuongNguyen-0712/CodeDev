import { apiClient } from '@/clients/api.client';

export const courseClient = {
    // `locale` picks the course text (?locale=); the API reads anything unknown as en.
    getDetails: async (courseId, { locale } = {}) => {
        const res = await apiClient.get('/course/course-details', { params: { courseId, locale } });
        return Array.isArray(res.data) ? res.data[0] : res.data;
    },

    getViewerState: async (courseId) => {
        const res = await apiClient.get('/course/viewer-state', { params: { courseId } });
        return res.data;
    },

    getList: async (params, { locale } = {}) => {
        const res = await apiClient.get('/course/courses', { params: { ...params, locale } });
        return res.data;
    },

    getFilters: async ({ locale } = {}) => {
        const res = await apiClient.get('/course/filters', { params: { locale } });
        return res.data;
    },

    // params: { lessonId, locale }; the API reads an unknown locale as en.
    getLearning: async (params) => {
        const res = await apiClient.get('/course/learning', { params });
        return res.data;
    },

    getComments: async (params) => {
        const res = await apiClient.get('/course/comments', { params });
        return res.data;
    },

    // { average, count, stars, eligible } (average null below 3 ratings).
    getRating: async (params) => {
        const res = await apiClient.get('/course/rating', { params });
        return res.data;
    }
};