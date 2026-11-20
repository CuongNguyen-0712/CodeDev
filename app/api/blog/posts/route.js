import { apiRoute } from "@/lib/routeHandler";
import { postListSchema } from "@/lib/validation/blog";
import { parseOrThrow } from "@/lib/validation/premium";
import { blogService } from "@/services/blog.service";

// GET ?tag=&sort=&q=&cursor=: published posts, newest first (sort=top: most liked first). Public, but never cached: hidden posts must vanish at once.
export const GET = apiRoute(
    async ({ req }) => {
        const input = parseOrThrow(postListSchema, Object.fromEntries(new URL(req.url).searchParams));
        return blogService.listPublished({ tag: input.tag, sort: input.sort, q: input.q, cursor: input.cursor });
    },
    { context: "api/blog/posts", auth: "none" }
);
