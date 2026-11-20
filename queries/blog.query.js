import { blogClient } from "../clients/blog.client";

import { blogKeys } from "@/keys/blog.keys";
import { QUERY_TIMES } from "@/lib/queryTimes";

export const blogQueries = {
    // Pages after the server-rendered first one: `initialCursor` is that page's nextCursor.
    list({ tag, sort, q } = {}, initialCursor) {
        return {
            queryKey: blogKeys.list({ tag, sort, q }),
            initialPageParam: initialCursor,
            queryFn: ({ pageParam }) =>
                blogClient.getList({
                    ...(tag ? { tag } : {}),
                    ...(sort === "top" ? { sort } : {}),
                    ...(q ? { q } : {}),
                    cursor: pageParam,
                }),
            getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
            // Runs only on "Load more"; the first page is already on screen.
            enabled: false,
            ...QUERY_TIMES.catalog,
        };
    },
    viewer(id) {
        return { queryKey: blogKeys.viewer(id), queryFn: () => blogClient.getViewer(id), ...QUERY_TIMES.personal };
    },
    comments(id) {
        return {
            queryKey: blogKeys.comments(id),
            initialPageParam: undefined,
            queryFn: ({ pageParam }) => blogClient.getComments({ id, cursor: pageParam }),
            getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
            ...QUERY_TIMES.live,
        };
    },
    // One request per page of posts, shared by every Like and Comment button on it; runs signed out too (live counts).
    feedState(ids, enabled = true) {
        return { queryKey: blogKeys.feedState(ids), queryFn: () => blogClient.getFeedState(ids), enabled: enabled && ids.length > 0, ...QUERY_TIMES.personal };
    },
    mine() {
        return { queryKey: blogKeys.mine(), queryFn: () => blogClient.getMine(), ...QUERY_TIMES.personal };
    },
    // gcTime 0: the editor must open on fresh server state, never a cached copy of another session.
    post(id) {
        return { queryKey: blogKeys.post(id), queryFn: () => blogClient.getPost(id), staleTime: 0, gcTime: 0 };
    },
};
