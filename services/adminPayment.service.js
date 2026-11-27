import { adminPaymentDb, PAYMENT_STATUSES } from "@/db/adminPayment.db";
import { ApiError } from "@/lib/error/apiError";
import { decodeCursor, encodeCursor, pageOf } from "@/lib/keysetCursor";

const PAGE = 50;
const cursorOf = (last) => encodeCursor(last.cursor_at, last.cursor_id);

/** Payments and verified webhook deliveries (payment.read). Read-only; no checkout URL or payload leaves the database layer. */
export const adminPaymentService = {
    list: async ({ tab = "payments", status, provider, from, to, cursor }) => {
        const common = { provider, from, to, cursor: decodeCursor(cursor, /^\d{1,19}$/), limit: PAGE + 1 };
        if (tab === "webhooks") {
            if (status && status !== "unprocessed") throw new ApiError("Invalid status", 400);
            return pageOf(await adminPaymentDb.listEvents({ ...common, unprocessed: status === "unprocessed" }), PAGE, cursorOf);
        }
        if (status && !PAYMENT_STATUSES.includes(status)) throw new ApiError("Invalid status", 400);
        return pageOf(await adminPaymentDb.listPayments({ ...common, status }), PAGE, cursorOf);
    },
};
