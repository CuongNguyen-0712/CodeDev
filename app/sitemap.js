import { getPrerenderedCourseIds, getSitemapPosts } from "@/lib/cachedData";
import { siteOrigin } from "@/lib/siteUrl";
import { localeAlternates } from "@/lib/localization/alternates";

const safe = (label, read) => read().catch((error) => {
    console.error(`[sitemap] ${label} read failed`, error?.message);
    return [];
});

// Pages whose whole text is translated; course and blog content stays English until step 3 of the multilingual spec.
const TRANSLATED = ["/", "/course", "/roadmap", "/about", "/help"];

export default async function sitemap() {
    const origin = siteOrigin();
    const statics = [
        ...TRANSLATED.map((path) => ({ url: `${origin}${path}`, alternates: { languages: localeAlternates(path).languages } })),
        { url: `${origin}/blog` },
    ];
    const [posts, courseIds] = await Promise.all([safe("posts", getSitemapPosts), safe("courses", getPrerenderedCourseIds)]);
    return [
        ...statics,
        ...posts.map((p) => ({ url: `${origin}/blog/${p.slug}`, lastModified: p.updatedAt })),
        ...courseIds.map((id) => ({ url: `${origin}/course/${id}` })),
    ];
}
