import { useLocale, useTranslations } from "next-intl";

import { commerceErrorMessage, formatDate, formatMoney } from "./format";

/** Commerce translator plus formatters bound to the active locale (prices, points, dates, errors). */
export function useCommerceFormat() {
    const locale = useLocale();
    const t = useTranslations("commerce");

    return {
        t,
        locale,
        money: (amountMinor, currency) => formatMoney(amountMinor, currency, locale),
        points: (value) => {
            const number = Number(value);
            return t("price.points", { points: Number.isFinite(number) ? number : 0 });
        },
        date: (value, options) => formatDate(value, { ...options, locale }),
        errorMessage: (error, fallback) => commerceErrorMessage(error, fallback, t),
    };
}
