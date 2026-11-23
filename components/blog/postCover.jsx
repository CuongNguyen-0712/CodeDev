import { cn } from "@/lib/utils";
import { ImageWithFallback } from "@/components/ui/imageWithFallback";
import { imageSource } from "@/lib/media/imageSource";

import { LuFileText } from "react-icons/lu";

/** A 16:9 cover: the post's image, or a quiet gradient tile with a faint icon when it has none. */
export default function PostCover({ post, className, priority = false, sizes }) {
    const base = "aspect-video overflow-hidden rounded-xl bg-muted";
    const cover = imageSource(post.cover);
    if (!cover) {
        return (
            <div aria-hidden="true" data-cover-tile="" className={cn(base, "flex items-center justify-center bg-linear-to-br from-primary-soft to-muted", className)}>
                <LuFileText className="size-10 text-primary-ink/40" />
            </div>
        );
    }
    return (
        <div className={cn(base, className)}>
            <ImageWithFallback
                src={cover}
                alt=""
                sizes={sizes}
                loading={priority ? undefined : "lazy"}
                decoding="async"
                className="size-full object-cover"
            />
        </div>
    );
}
