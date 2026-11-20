import { cn } from "@/lib/utils";

/** A 16:9 cover: the post's image, or a tile with its first topic when it has none. */
export default function PostCover({ post, className, priority = false, sizes }) {
    const base = "aspect-video overflow-hidden rounded-xl bg-muted";
    const box = cn(base, className);
    if (!post.cover) {
        return (
            <div aria-hidden="true" className={cn(base, "flex items-center justify-center bg-primary-soft p-4 text-center text-2xl font-bold break-words text-primary-ink", className)}>
                {post.tags?.[0] ?? "CodeDev"}
            </div>
        );
    }
    return (
        <div className={box}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={post.cover}
                alt=""
                sizes={sizes}
                loading={priority ? undefined : "lazy"}
                decoding="async"
                className="size-full object-cover transition-opacity group-hover/card:opacity-90"
            />
        </div>
    );
}
