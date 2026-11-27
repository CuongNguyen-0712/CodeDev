import { Skeleton } from "@/components/shadcn/skeleton";

/** Loading rows for a list: `li`s only, the caller keeps its own `ul` and aria-busy section. */
export default function ListSkeleton({ rows = 6, height = "h-10" }) {
    return Array.from({ length: rows }, (_, index) => <li key={index} className="px-4 py-3"><Skeleton className={`${height} w-full`} /></li>);
}

export function EmptyLine({ children }) {
    return <p className="p-4 text-sm text-muted-foreground">{children}</p>;
}
