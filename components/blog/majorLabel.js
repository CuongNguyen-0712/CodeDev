import { useTranslations } from "next-intl";

// No "use client": the post page (a server component) and the client cards both call it.
/** `(slug) => label` of a major; a tag that is not one (data from before the majors) shows as is. */
export function useMajorLabel() {
    const t = useTranslations("blog.majors");
    return (slug) => (t.has(slug) ? t(slug) : slug);
}
