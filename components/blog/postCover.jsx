import { cn } from "@/lib/utils";

import { LuFileText } from "react-icons/lu";

/** A 16:9 cover: the post's image, or a quiet gradient tile with a faint icon when it has none. */
export default function PostCover({ post, className, priority = false, sizes }) {
    const base = "aspect-video overflow-hidden rounded-xl bg-muted";
    if (!post.cover) {
        return (
            <div aria-hidden="true" data-cover-tile="" className={cn(base, "flex items-center justify-center bg-linear-to-br from-primary-soft to-muted", className)}>
                <LuFileText className="size-10 text-primary-ink/40" />
            </div>
        );
    }
    return (
        <div className={cn(base, className)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={post.cover}
                alt=""
                sizes={sizes}
                loading={priority ? undefined : "lazy"}
                decoding="async"
                className="size-full object-cover transition-transform duration-300 motion-safe:group-hover/card:scale-[1.03]"
            />
        </div>
    );
}
