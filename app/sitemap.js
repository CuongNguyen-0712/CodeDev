import { getPrerenderedCourseIds, getSitemapPosts, getTranslatedCourseIds } from "@/lib/cachedData";
import { siteOrigin } from "@/lib/siteUrl";
import { localeAlternates } from "@/lib/localization/alternates";

const safe = (label, read) => read().catch((error) => {
    console.error(`[sitemap] ${label} read failed`, error?.message);
    return [];
});

// Pages whose whole text is translated; a course joins in /vi only once its translation is published.
const TRANSLATED = ["/", "/course", "/roadmap", "/about", "/help"];

export default async function sitemap() {
    const origin = siteOrigin();
    const statics = [
        ...TRANSLATED.map((path) => ({ url: `${origin}${path}`, alternates: { languages: localeAlternates(path).languages } })),
        { url: `${origin}/blog` },
    ];
    const [posts, prerendered, translated] = await Promise.all([
        safe("posts", getSitemapPosts), safe("courses", getPrerenderedCourseIds), safe("translated courses", () => getTranslatedCourseIds("vi")),
    ]);
    const courseIds = [...new Set([...prerendered, ...translated])];
    const isTranslated = new Set(translated);
    const courseEntries = courseIds.flatMap((id) => {
        const path = `/course/${id}`;
        if (!isTranslated.has(id)) return [{ url: `${origin}${path}` }];
        const { languages } = localeAlternates(path);
        return [{ url: `${origin}${path}`, alternates: { languages } }, { url: `${origin}/vi${path}`, alternates: { languages } }];
    });
    return [
        ...statics,
        ...posts.map((p) => ({ url: `${origin}/blog/${p.slug}`, lastModified: p.updatedAt })),
        ...courseEntries,
    ];
}
