import crypto from "crypto";

import { courseDb } from "@/db/course.db";
import { existsDb } from "@/db/exists.db";
import { ApiError } from "@/lib/error/apiError";
import { redis } from "@/lib/cache";
import { cacheKeys, TTL, invalidateUserCache, rememberForUser } from "@/lib/cacheKeys";
import { listCacheIdentity } from "@/lib/listFilters";
import { DEFAULT_LOCALE } from "@/lib/localization/locale.config";
import { revalidateCoursePage } from "@/lib/pageCache";
import { publish, publishToUser } from "@/lib/pusher";
import { channels, events, progressReasons } from "@/lib/realtime";
import { challengeService } from "@/services/challenge.service";
import { ratePromptFor } from "@/services/courseRating.service";
import { notificationService } from "@/services/notification.service";
import { getAvailableMethods } from "@/services/payments";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cache + realtime side effects after a write that changes a user's learning state. */
async function afterProgressChange({ userId, courseId, reason }) {
    await invalidateUserCache(userId);
    if (courseId && (reason === progressReasons.REGISTERED || reason === progressReasons.WITHDRAWN)) {
        // Learner counts on the public course page changed.
        revalidateCoursePage(courseId);
        await redis.del(cacheKeys.courseDetailsAllLocales(courseId));
    }
    await publishToUser(userId, events.PROGRESS_UPDATED, { courseId: courseId || null, reason });
}

// Keyset cursor of the comment list: (created_at, id) of the last row, opaque to the client.
// created_at travels as the database's own text (microseconds, no time zone), not a JS Date.
function encodeCommentCursor(row) {
    return Buffer.from(JSON.stringify([row.cursor_at, row.cursor_id])).toString("base64url");
}

export function decodeCommentCursor(raw) {
    if (!raw) return null;
    try {
        const [createdAt, id] = JSON.parse(Buffer.from(String(raw), "base64url").toString("utf-8"));
        if (/^\d{4}-\d{2}-\d{2}[ T][\d:.]{8,15}$/.test(createdAt) && /^\d{1,19}$/.test(id)) return { createdAt, id };
    } catch {
        // fall through
    }
    throw new ApiError("Invalid cursor", 400);
}

/** Short hash of a normalised list query (search case-folded, filters canonical). */
function listHash(kind, state, extra) {
    return crypto.createHash("sha1").update(listCacheIdentity(kind, state, extra)).digest("hex").slice(0, 16);
}

/** Enabled payment methods follow env, not the course: added after the cache read so a config change applies at once. */
function withPaymentMethods(row) {
    const money = row?.offers?.money;
    if (!money) return row;
    const methods = getAvailableMethods({ amountMinor: Number(money.amountMinor), currency: money.currency });
    return { ...row, offers: { ...row.offers, money: { ...money, methods } } };
}

export const courseService = {
    getDetails: async (data) => withPaymentMethods(await courseService.loadDetails(data)),

    loadDetails: async (data) => {
        const load = async () => {
            const response = await courseDb.getCourseDetails(data);

            if (!response) {
                throw new Error('Failed to fetch course details, try again later');
            }

            return response.rows[0] ?? null;
        };

        if (!data?.courseId) return load();

        const loadPublic = () => redis.remember(cacheKeys.courseDetailsPublic(data.courseId, data.locale), TTL.COURSE_DETAILS_PUBLIC, () => courseDb
            .getCourseDetails({ courseId: data.courseId, locale: data.locale })
            .then((response) => response.rows[0] ?? null));

        if (!data.userId) return loadPublic();

        // Signed in: the shared published row plus the viewer's own columns (never cached together).
        const [publicRow, viewer] = await Promise.all([loadPublic(), courseService.getViewerState(data)]);
        // Not published: only its owners may see it, which the full per-user query decides.
        if (!publicRow) return load();

        return { ...publicRow, ...viewer };
    },

    /** The viewer's own columns of a course page; the page itself is cached for everyone (ISR). */
    getViewerState: async ({ userId, courseId }) => {
        const { rows } = await courseDb.getCourseViewerState({ userId, courseId });
        const own = rows[0] || {};
        return {
            is_favorite: own.is_favorite ?? null,
            status: own.status ?? null,
            progress: own.progress ?? 0,
            owned: own.owned ?? false,
        };
    },

    /** Public ids of the visible courses whose `locale` translation is published. */
    getTranslatedIds: async (locale) => (await courseDb.getTranslatedCourseIds(locale)).rows.map((row) => row.id),

    /** Exists and is not deleted, published or not: tells a real 404 from an unpublished course. */
    exists: async (courseId) => (await existsDb.course(courseId)).rowCount > 0,

    /**
     * Catalog list. `filter` comes from lib/listFilters (validated). Results are cached per
     * normalised query: guests share one entry, signed-in users get a versioned per-user entry
     * because enrolment hides courses and fills `is_registered`.
     */
    getList: async ({ userId = null, search = "", filter = {}, sort = "", lastId = null, limit = 20, locale = DEFAULT_LOCALE } = {}) => {
        const hash = listHash("course", { search, filter, sort }, { lastId, limit, locale });
        const load = () => courseService.loadList({ userId, search, filter, sort, lastId, limit, locale });

        if (!userId) {
            const ttl = search ? TTL.COURSE_SEARCH_PUBLIC : TTL.COURSE_LIST_PUBLIC;
            return redis.remember(cacheKeys.courseListPublic(hash), ttl, load);
        }

        return rememberForUser(userId, (v) => cacheKeys.userCourseList(userId, v, hash), TTL.USER_COURSE_LIST, load);
    },

    loadList: async ({ userId = null, search = "", filter = {}, sort = "", lastId = null, limit = 20, locale = DEFAULT_LOCALE }) => {
        const response = await courseDb.getCourseList({
            userId,
            locale,
            search,
            sort,
            levels: filter.level || [],
            price: filter.price?.[0] || null,
            minRating: Number(filter.rating?.[0]) || null,
            languageIds: (filter.language || []).map(Number),
            categoryIds: (filter.category || []).map(Number),
            roleCodes: filter.role || [],
            industryCodes: filter.industry || [],
            skillCodes: filter.skill || [],
            lastId,
            limit,
            // Searching also finds the courses the learner is already enrolled in.
            hideEnrolled: Boolean(userId) && !search,
        });

        if (!response) {
            throw new Error('Failed to fetch course list, try again later');
        }

        const hasMore = response.rowCount > limit;
        const data = response.rows.slice(0, limit);

        return {
            data,
            hasMore,
            lastId: hasMore ? data[data.length - 1]?.id : null
        };
    },

    /** Catalog figures for the public pages (courses, lessons, languages, roadmaps, challenges). */
    getCatalogStats: async () => {
        return redis.remember(cacheKeys.catalogStats(), TTL.CATALOG_STATS, async () => {
            const response = await courseDb.getCatalogStats();
            return response.rows?.[0] || null;
        });
    },

    /** Filter options that actually match courses: languages and categories with counts. */
    getFilterOptions: async (locale = DEFAULT_LOCALE) => {
        return redis.remember(cacheKeys.courseFilterOptions(locale), TTL.COURSE_FILTER_OPTIONS, async () => {
            const response = await courseDb.getCourseFilterOptions(locale);
            const pick = (kind) => response.rows
                .filter((row) => row.kind === kind)
                .map(({ id, name, courses }) => ({ id: String(id), name, courses: Number(courses) }));

            return {
                languages: pick("language"),
                categories: pick("category"),
                roles: pick("role"),
                industries: pick("industry"),
                skills: pick("skill"),
            };
        });
    },

    postRegister: async (data) => {
        const response = await courseDb.postRegister(data);

        if (!response || response.rowCount === 0) {
            throw new Error('Failed to register for the course, try again later');
        }

        const course = response.rows[0];

        await afterProgressChange({ userId: data.userId, courseId: data.courseId, reason: progressReasons.REGISTERED });

        return !!course;
    },

    postWithdraw: async (data) => {
        const response = await courseDb.postWithdraw(data);

        if (!response || response.rowCount === 0) {
            throw new Error('Only an enrolled course you have not started can be withdrawn');
        }

        await afterProgressChange({ userId: data.userId, courseId: data.courseId, reason: progressReasons.WITHDRAWN });

        return true;
    },

    /**
     * Saves the resume point (lesson + course last_seen) and drops the user's cached views, so
     * "continue where you left off" and the My learning order never read a stale lesson.
     */
    recordLessonVisit: async ({ userId, courseId, lessonId }) => {
        const response = await courseDb.touchLesson({ userId, courseId, lessonId });
        const touched = Number(response?.rows?.[0]?.lessons) > 0;

        if (touched) {
            // last_seen orders "My learning" and the overview: drop every cached view of the user.
            await invalidateUserCache(userId);
        }

        return { recorded: touched };
    },

    getLearning: async (data) => {
        const response = await courseDb.getLearning(data);

        if (!response || response.rowCount === 0) {
            throw new ApiError('This lesson is locked or you are not registered for its course', 403);
        }

        const learning = response.rows[0];

        return learning;
    },

    postSubmitLesson: async (data) => {
        // submit_lesson() does not check unlock state, so guard it here.
        const statusRes = await courseDb.getLessonStatus(data);
        const lessonStatus = statusRes?.rows?.[0]?.status;

        if (!lessonStatus) {
            throw new ApiError('You are not registered for this lesson', 403);
        }

        if (lessonStatus === 'enrolled') {
            throw new ApiError('Complete the previous lessons to unlock this one', 403);
        }

        // Completing a lesson unlocks the next one, so every challenge must be passed first.
        await challengeService.assertLessonChallengesPassed({ userId: data.userId, lessonId: data.lessonId });

        const response = await courseDb.postSubmitLesson(data);

        if (!response || response.rowCount === 0) {
            throw new Error('Failed to submit lesson, try again later');
        }

        const row = response.rows[0];

        await afterProgressChange({ userId: data.userId, courseId: data.courseId, reason: progressReasons.LESSON_COMPLETED });

        // What this completion earned (0 when the lesson was already completed before).
        const awardedExp = Number(row.awardedExp) || 0;
        if (row.courseCompleted) await notificationService.notifyCourse(data.userId, "course_completed", data.courseId);
        if (awardedExp > 0) await notificationService.notifyRewards(data.userId, row);
        return {
            awardedPoints: Number(row.awardedPoints) || 0,
            awardedExp,
            courseCompleted: Boolean(row.courseCompleted),
            // null, or { stars } when this completion should ask for a course rating (plan 12.3).
            ratePrompt: await ratePromptFor({ userId: data.userId, courseId: data.courseId, result: row }),
            ...(awardedExp > 0 && {
                exp: Number(row.exp) || 0,
                level: Number(row.level) || 1,
                previousLevel: Number(row.previousLevel) || Number(row.level) || 1,
            }),
        };
    },

    postFavorite: async (data) => {
        const response = await courseDb.postFavorite(data);

        if (!response || response.rowCount === 0) {
            throw new Error('Failed to favorite course, try again later');
        }

        await afterProgressChange({ userId: data.userId, courseId: data.courseId, reason: progressReasons.FAVORITE_CHANGED });

        return true;
    },

    getComments: async (params) => {
        const response = await courseDb.getComments(params);

        if (!response) {
            throw new Error('Failed to fetch comments, try again later');
        }

        const LIMIT = 20
        const hasMore = response.rowCount > LIMIT
        const rows = response.rows.slice(0, LIMIT);
        const items = rows.map(({ cursor_id, cursor_at, ...item }) => ({
            ...item,
            upvotes: Number(item.upvotes) || 0,
            downvotes: Number(item.downvotes) || 0,
            vote: item.vote || null,
        }));

        return {
            items,
            nextCursor: hasMore ? encodeCommentCursor(rows[rows.length - 1]) : null,
        }
    },

    postComment: async (data) => {
        const response = await courseDb.postComment(data);

        if (!response || response.rowCount === 0) {
            throw new Error('Failed to post comment, try again later');
        }

        const comment = response.rows[0];

        if (data.courseId) {
            await publish(channels.course(data.courseId), events.COMMENT_CREATED, {
                id: comment.id,
                user_id: comment.user_id,
                username: comment.username,
                avatar: comment.avatar,
                comment: comment.comment,
                upvotes: Number(comment.upvotes) || 0,
                downvotes: Number(comment.downvotes) || 0,
                created_at: comment.created_at,
                vote: null,
            });
        }

        return comment || true;
    },

    postVotingComment: async (data) => {
        // The channel comes from the comment's own course, never from the client's courseId.
        const courseId = UUID.test(String(data.commentId)) ? await courseDb.getVisibleCommentCourse(data) : null;
        if (!courseId) throw new ApiError("Comment not found", 404);

        const response = await courseDb.postVotingComment(data);

        if (!response || response.rowCount === 0) {
            throw new Error('Failed to vote on comment, try again later');
        }

        const voteRow = response.rows[0];
        const result = {
            commentId: data.commentId,
            upvotes: Number(voteRow.upvotes) || 0,
            downvotes: Number(voteRow.downvotes) || 0,
            vote: voteRow.vote || null,
        };

        await publish(channels.course(courseId), events.COMMENT_VOTED, {
            commentId: data.commentId,
            upvotes: result.upvotes,
            downvotes: result.downvotes,
        });

        return result;
    },

    deleteFavorite: async (data) => {
        const response = await courseDb.deleteFavorite(data);

        if (!response || response.rowCount === 0) {
            throw new Error('Failed to delete favorite status, try again later');
        }

        const deleted = response.rows[0];

        await afterProgressChange({ userId: data.userId, courseId: data.courseId, reason: progressReasons.FAVORITE_CHANGED });

        return !!deleted;
    },
}