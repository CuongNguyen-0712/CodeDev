import { useTranslations } from "next-intl";

import { Badge } from "@/components/shadcn/badge";

import { LuCircleCheck } from "react-icons/lu";

// Only render this from server-confirmed ownership (details.owned or a successful entitlements query).
export function OwnershipBadge({ className, label }) {
    const t = useTranslations("commerce.ownership");
    return (
        <Badge variant="success" className={className}>
            <LuCircleCheck aria-hidden="true" />
            {label ?? t("owned")}
        </Badge>
    );
}

export default OwnershipBadge;
