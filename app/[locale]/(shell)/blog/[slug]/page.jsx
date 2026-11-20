import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import PostPage from "@/components/blog/postPage";

import { getBlogPage, getPrerenderedPostSlugs, getPublicPost } from "@/lib/cachedData";
import { extractHeadings } from "@/lib/blog/text.mjs";

const RELATED = 2;

// `params` stays outside <Suspense>, as on app/course/[id]; `instant = false` only turns that check off.
export const instant = false;

// The newest posts are built ahead; any other slug is generated on first visit. A declared list is
// what makes an unknown slug answer a real 404, and Cache Components rejects an empty one, so
// "__none__" stands in (it resolves to notFound()).
export async function generateStaticParams() {
    const slugs = await getPrerenderedPostSlugs().catch(() => []);
    return (slugs.length ? slugs : ["__none__"]).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }) {
    const { slug, locale } = await params;
    const post = await getPublicPost(slug).catch(() => null);
    const t = await getTranslations({ locale, namespace: "blog.meta" });

    if (!post) return { title: t("notFound") };

    return {
        title: t("post", { title: post.title }),
        description: post.excerpt,
        alternates: { canonical: `/blog/${post.slug}` },
        openGraph: {
            type: "article",
            publishedTime: new Date(post.publishedAt).toISOString(),
            modifiedTime: new Date(post.updatedAt || post.publishedAt).toISOString(),
            authors: [post.author.username],
        },
        twitter: { card: "summary" },
    };
}

export default async function Page({ params }) {
    const { slug } = await params;

    // A failed read throws to the error boundary rather than caching a 404.
    const post = await getPublicPost(slug);
    if (!post) notFound();

    // Other posts on the first topic (cached list); the article still renders when this read fails.
    const sameTopic = await getBlogPage(post.tags?.[0] ?? null).catch(() => null);
    const related = (sameTopic?.items || []).filter((item) => item.id !== post.id).slice(0, RELATED);

    return <PostPage post={post} headings={extractHeadings(post.body)} related={related} />;
}
