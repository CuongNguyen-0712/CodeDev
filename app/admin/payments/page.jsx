import PaymentsPage from "@/components/admin/payments/paymentsPage";
import NoAccess from "@/components/admin/shell/noAccess";
import PageHeader from "@/components/admin/shell/pageHeader";
import { adminCan } from "@/lib/adminPage";

// The admin layout gates every request (`instant = false` there), but Next validates each page
// segment on its own, so without this the layout session read is reported as blocking navigation.
export const instant = false;

export const metadata = { title: "Payments" };

export default async function PaymentsRoute() {
    if (!(await adminCan("payment.read"))) return <NoAccess title="Payments" />;
    return (
        <>
            <PageHeader title="Payments" description="Online payments and the webhook deliveries behind them." />
            <PaymentsPage />
        </>
    );
}
