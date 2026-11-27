import OrdersAdmin from "@/components/admin/ordersAdmin";
import NoAccess from "@/components/admin/shell/noAccess";
import { adminCan } from "@/lib/adminPage";

// The admin layout gates every request (`instant = false` there), but Next validates each page
// segment on its own, so without this the layout session read is reported as blocking navigation.
export const instant = false;

export const metadata = { title: "Orders" };

export default async function OrdersPage() {
    if (!(await adminCan("order.list"))) return <NoAccess title="Orders" />;
    return <OrdersAdmin />;
}
