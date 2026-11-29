'use client'

import { useState } from "react";
import { useTranslations } from "next-intl";

import { useCancelOrder } from "@/mutations/premium.mutation";
import { useApp } from "@/contexts/appContext";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";
import { Button } from "@/components/shadcn/button";

import { LuLoaderCircle, LuX } from "react-icons/lu";

import { useCommerceFormat } from "./useCommerceFormat";

/**
 * Cancels the buyer's pending gateway order after a confirm. The provider is asked first, so a payment
 * that already arrived comes back as a completed order: `onDone(order)` gets whatever the server answered.
 */
export function CancelOrderButton({ orderId, onDone, className }) {
    const t = useTranslations("commerce.cancelOrder");
    const { errorMessage } = useCommerceFormat();
    const { showAlert } = useApp();
    const cancel = useCancelOrder();
    const [open, setOpen] = useState(false);

    const confirm = async () => {
        setOpen(false);
        if (cancel.isPending) return;
        try {
            const order = await cancel.mutateAsync(orderId);
            const done = { cancelled: "done", completed: "alreadyPaid" }[order?.status] ?? "changed";
            showAlert(200, t(done));
            onDone?.(order);
        } catch (error) {
            showAlert(error?.status || 500, errorMessage(error, t("failed")));
        }
    };

    return (
        <AlertDialog open={open} onOpenChange={setOpen}>
            <Button type="button" variant="outline" onClick={() => setOpen(true)} disabled={cancel.isPending} aria-busy={cancel.isPending} className={className}>
                {cancel.isPending ? <LuLoaderCircle className="animate-spin" aria-hidden="true" /> : <LuX aria-hidden="true" />}
                {cancel.isPending ? t("cancelling") : t("label")}
            </Button>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("title")}</AlertDialogTitle>
                    <AlertDialogDescription>{t("description")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
                    <AlertDialogAction onClick={confirm}>{t("confirm")}</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

export default CancelOrderButton;
