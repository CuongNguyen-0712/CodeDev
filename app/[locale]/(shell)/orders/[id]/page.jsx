import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import OrderStatusPage, { OrderStatusPageSkeleton } from '@/components/commerce/orderStatusPage';

// Order status is per request and never cached.
export const instant = false;

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "commerce.meta" });

    return {
        title: `${t("orderTitle")} | CodeDev`,
        description: t("orderDescription"),
    };
}

// Payment return page: the order status always comes from the server, never from query params.
export default async function Page({ params }) {
    const { id } = await params;

    return (
        <Suspense fallback={<OrderStatusPageSkeleton />}>
            <OrderStatusPage orderId={id} />
        </Suspense>
    );
}
