'use client'

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { LuCircleAlert, LuX } from "react-icons/lu";

import { useIsMobile } from "@/hooks/use-mobile";
import { notify } from "@/components/ui/alert";
import { Button } from "@/components/shadcn/button";

// The next step for a problem code: open what is owned, reload a changed price, see the open order, or retry.
export function actionFor(code, handlers, t) {
    if (code === 'ALREADY_OWNED') return { label: t('openCourse'), onClick: handlers.openLearning };
    if (code === 'OFFER_UNAVAILABLE' || code === 'COURSE_UNAVAILABLE' || code === 'ORDER_CHANGED') return { label: t('refreshPrice'), onClick: handlers.refresh };
    if (code === 'IDEMPOTENCY_CONFLICT') return { label: t('viewOrders'), onClick: handlers.viewOrders };
    if (code === 'RATE_LIMITED') return null;
    return { label: t('tryAgain'), onClick: handlers.retry };
}

/**
 * A purchase or enrolment that failed. Below md it is a toast (no layout shift on a phone); from md it is an alert
 * in its own full-width row that stays until the learner acts on it or dismisses it.
 * `problemKey` identifies one occurrence: change it (a new error object, a timestamp) to show the toast again
 * for a problem that stays mounted and fails again with the same text.
 */
export function PurchaseProblem({ problem, action, problemKey, onDismiss }) {
    const t = useTranslations("commerce.purchase");
    const mobile = useIsMobile();
    const { code, title, message } = problem;

    // One toast per occurrence, not per render (`action` is a new object every render). The cleanup removes
    // the toast when the problem clears or the viewport leaves mobile, so none lingers beside the alert.
    useEffect(() => {
        if (!mobile) return;
        notify(500, title, { description: message, id: "purchase-problem", callback: action?.onClick, actionLabel: action?.label });
        return () => toast.dismiss("purchase-problem");
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mobile, problemKey, code, title, message]);

    if (mobile) return null;

    return (
        <div role="alert" className="order-1 flex basis-full items-start gap-3 rounded-lg border border-destructive bg-destructive-soft px-3.5 py-3">
            <LuCircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{title}</p>
                {message && <p className="mt-0.5 text-sm text-muted-foreground">{message}</p>}
                {action && (
                    <Button type="button" size="sm" onClick={action.onClick} className="mt-2.5 bg-destructive-solid text-white hover:bg-destructive-solid/90">
                        {action.label}
                    </Button>
                )}
            </div>
            {onDismiss && (
                <Button type="button" variant="ghost" size="icon-sm" className="-mt-1 -mr-1.5 text-muted-foreground" onClick={onDismiss} aria-label={t("dismiss")}>
                    <LuX />
                </Button>
            )}
        </div>
    );
}
