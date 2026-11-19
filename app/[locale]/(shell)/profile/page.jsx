import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import ProfilePage, { ProfilePageSkeleton } from "@/components/profile/profilePage";
import { getAuthSession } from "@/lib/session";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "profile" });
    return {
        title: `${t("metaTitle")} | CodeDev`,
        description: t("metaDescription"),
    }
}

export const instant = false;

export default async function Page() {
    const session = await getAuthSession({ soft: true });
    const viewerId = session?.user?.id;

    return (
        <Suspense fallback={<ProfilePageSkeleton />}>
            <ProfilePage viewerId={viewerId} />
        </Suspense>
    )
}