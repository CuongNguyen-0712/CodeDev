'use client'

import { useTranslations } from "next-intl";

import { LuInfo } from "react-icons/lu";

// Placeholder: the Stripe card form replaces this body. Props: { courseId, course, money, onProblem }.
export function CardPanel() {
    const t = useTranslations("commerce.checkout");
    return (
        <p role="note" className="flex items-start gap-2 text-sm text-muted-foreground">
            <LuInfo className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{t("cardUnavailable")}</span>
        </p>
    );
}

export default CardPanel;
