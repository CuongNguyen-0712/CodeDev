"use client";

import Hint from "@/components/admin/ui/hint";
import { formatDateTime, formatRelative } from "@/components/admin/ui/format";

/** Relative time ("3 h ago") with the absolute date and time in a keyboard-reachable hint. */
export default function RelTime({ value, className }) {
    const date = new Date(value);
    return (
        <Hint content={formatDateTime(value)}>
            <time dateTime={Number.isNaN(date.getTime()) ? undefined : date.toISOString()} className={className}>{formatRelative(value)}</time>
        </Hint>
    );
}
