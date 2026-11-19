import { redis } from "@/lib/cache";
import { countQueries } from "@/lib/queryCount";

/** countQueries with the in-process Redis memory cache emptied first, so a hit is not hidden. */
export async function countCold(fn) {
    redis.clearMemory();
    return countQueries(fn);
}
