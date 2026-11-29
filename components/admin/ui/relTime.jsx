"use client";

import Hint from "@/components/admin/ui/hint";
import { formatDateTime, formatRelative } from "@/components/admin/ui/format";

/** Relative time ("3 h ago") with the absolute date and time in a keyboard-reachable hint. `plain` drops the hint, for use inside a button. */
export default function RelTime({ value, className, plain = false }) {
    const date = new Date(value);
    const time = <time dateTime={Number.isNaN(date.getTime()) ? undefined : date.toISOString()} className={className}>{formatRelative(value)}</time>;
    return plain ? time : <Hint content={formatDateTime(value)}>{time}</Hint>;
}
