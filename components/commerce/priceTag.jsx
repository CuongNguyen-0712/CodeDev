import { cn } from "@/lib/utils";

import { Badge } from "@/components/shadcn/badge";

import { LuCrown } from "react-icons/lu";

import { useTranslations } from "next-intl";

import { isPremium, offersOf } from "./format";
import { useCommerceFormat } from "./useCommerceFormat";

/**
 * Price of a course: "Free", or "Premium" with the money price and / or the points price.
 * Accepts a course details response (`offers`) or a list item (`money_price` / `points_price`).
 */
export function PriceTag({ course, className }) {
    const { t, money: formatMoney, points: formatPoints } = useCommerceFormat();
    const tCommon = useTranslations("common");
    if (!course) return null;

    if (!isPremium(course)) {
        return <Badge variant="success" className={className}>{t("price.free")}</Badge>;
    }

    const { money, points } = offersOf(course);
    const moneyLabel = money ? formatMoney(money.amountMinor, money.currency) : null;
    const pointsLabel = points ? formatPoints(points) : null;

    const kind = moneyLabel && pointsLabel ? "both" : moneyLabel ? "money" : pointsLabel ? "points" : "none";
    const description = t("price.description", { kind, money: moneyLabel ?? "", points: pointsLabel ?? "" });

    return (
        <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
            {/* aria-label is ignored on a role-less span, so the description is real (visually hidden) text. */}
            <span className="sr-only">{description}</span>
            <Badge variant="primary" aria-hidden="true">
                <LuCrown aria-hidden="true" />
                {tCommon("premium")}
            </Badge>
            {moneyLabel && (
                <span className="text-xs font-medium text-foreground tabular" aria-hidden="true">
                    {moneyLabel}
                </span>
            )}
            {pointsLabel && (
                <span className="text-xs text-muted-foreground tabular" aria-hidden="true">
                    {moneyLabel ? t("price.orPoints", { points: pointsLabel }) : pointsLabel}
                </span>
            )}
        </span>
    );
}

export default PriceTag;
