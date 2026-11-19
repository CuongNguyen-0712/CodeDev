"use client";

import { useMemo } from "react";
import { NextIntlClientProvider, useLocale, useMessages } from "next-intl";

// A nested provider replaces its parent's messages, so the page's namespaces are added to the root's.
export default function MergeMessages({ messages, children }) {
    const locale = useLocale();
    const parent = useMessages();
    const merged = useMemo(() => ({ ...parent, ...messages }), [parent, messages]);
    return <NextIntlClientProvider locale={locale} messages={merged}>{children}</NextIntlClientProvider>;
}
