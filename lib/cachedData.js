import { cacheLife, cacheTag } from "next/cache";

import { courseService } from "@/services/course.service";
import { roadmapService } from "@/services/roadmap.service";
import { blogService } from "@/services/blog.service";
import { cacheTags } from "@/lib/pageCache";

/**
 * Public data that pages prerender ('use cache', Cache Components). Each entry carries a tag, and
 * lib/pageCache drops it where the matching Redis copy is dropped; the lifetime is only the safety
 * net and mirrors the Redis TTL (lib/cacheKeys). Errors are never cached: callers catch them.
 */

/** Course, lesson, language and roadmap counts shown on the landing and about pages. */
export async function getCatalogStats() {
    "use cache";
    cacheLife({ stale: 300, revalidate: 600, expire: 86_400 });
    cacheTag(cacheTags.catalog);
    return courseService.getCatalogStats();
}

/** The newest courses for the landing and about shelves (the guest view of the catalog), per locale. */
export async function getShelfCourses(limit = 4, locale) {
    "use cache";
    cacheLife({ stale: 300, revalidate: 600, expire: 86_400 });
    cacheTag(cacheTags.catalog);
    const { data } = await courseService.getList({ limit, locale });
    return data;
}

/**
 * Public course page in one locale (null when it is not published); the viewer's part loads in the
 * browser. Every locale shares the course tag, so one revalidateCoursePage drops them all.
 */
// A PAYMENT_METHODS change shows on these server-rendered pages after at most 5 minutes, or on redeploy.
export async function getPublicCourse(courseId, locale) {
    "use cache";
    cacheLife({ stale: 300, revalidate: 300, expire: 86_400 });
    cacheTag(cacheTags.course(courseId));
    return courseService.getDetails({ courseId, locale });
}

/** Whether the course exists at all (published or not): a missing one is a cached 404. */
export async function courseExists(courseId) {
    "use cache";
    cacheLife({ stale: 300, revalidate: 300, expire: 86_400 });
    cacheTag(cacheTags.course(courseId));
    return courseService.exists(courseId);
}

/** Guest view of a roadmap (throws ApiError 404 for an unknown id). */
export async function getPublicRoadmap(roadmapId) {
    "use cache";
    cacheLife({ stale: 300, revalidate: 600, expire: 86_400 });
    cacheTag(cacheTags.roadmap(roadmapId));
    return roadmapService.getDetails({ publicId: roadmapId });
}

/** Course ids prerendered at build time (newest published); the rest are generated on first visit. */
export async function getPrerenderedCourseIds(limit = 12) {
    const { data } = await courseService.getList({ limit });
    return data.map((course) => course.id);
}

/**
 * Public ids of the published courses with a published translation in `locale` (sitemap). Tagged
 * `catalog`: the per-course tag cannot cover a list, and the catalog tag is what a publish also drops.
 */
export async function getTranslatedCourseIds(locale) {
    "use cache";
    cacheLife({ stale: 300, revalidate: 600, expire: 86_400 });
    cacheTag(cacheTags.catalog);
    return courseService.getTranslatedIds(locale);
}

/** First page of the published blog posts, optionally for one tag. */
export async function getBlogPage(tag = null, sort = "new") {
    "use cache";
    // Like counts move without a revalidation, so the top ranking lives shorter.
    cacheLife(sort === "top" ? { stale: 60, revalidate: 120, expire: 3600 } : { stale: 300, revalidate: 600, expire: 86_400 });
    cacheTag(cacheTags.blog);
    return blogService.listPublished({ tag, sort });
}

/** The post of the week; likes move without a revalidation, so it lives short. */
export async function getBlogFeatured() {
    "use cache";
    cacheLife({ stale: 60, revalidate: 120, expire: 3600 });
    cacheTag(cacheTags.blog);
    return blogService.getFeatured();
}

/** The feed's topic filter: the majors with their post counts; dropped with the feed when a post changes. */
export async function getBlogTopics() {
    "use cache";
    cacheLife({ stale: 300, revalidate: 600, expire: 86_400 });
    cacheTag(cacheTags.blog);
    return blogService.listTopics();
}

/** One published post by slug (null when missing or not published). */
export async function getPublicPost(slug) {
    "use cache";
    cacheLife({ stale: 300, revalidate: 600, expire: 86_400 });
    cacheTag(cacheTags.blog);
    const post = await blogService.getPublishedBySlug(slug);
    // The id is only known after the read; tag it so one post can be dropped alone.
    if (post) cacheTag(cacheTags.post(post.id));
    return post;
}

/** Slugs of the newest published posts, built ahead; the rest are generated on first visit. */
export async function getPrerenderedPostSlugs(limit = 12) {
    const { items } = await blogService.listPublished({});
    return items.slice(0, limit).map((post) => post.slug);
}

/** Published post slugs for the sitemap; throws on a read failure so an error is never cached. */
export async function getSitemapPosts() {
    "use cache";
    cacheLife({ stale: 3600, revalidate: 3600, expire: 86_400 });
    cacheTag(cacheTags.blog);
    return blogService.listSitemap();
}
