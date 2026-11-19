import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";

import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/shadcn/empty";

import { LuMessageSquare } from "react-icons/lu";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "chat.meta" });
    return { title: t("title"), description: t("description") };
}

// Right pane when no conversation is open; the layout hides it below 768px.
export default function Page() {
    const t = useTranslations("chat.page");
    return (
        <Empty className="h-full border border-dashed">
            <EmptyHeader>
                <EmptyMedia variant="icon"><LuMessageSquare aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>{t("select")}</EmptyTitle>
                <EmptyDescription>{t("selectBody")}</EmptyDescription>
            </EmptyHeader>
        </Empty>
    );
}
