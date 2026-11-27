'use client';

import { useState } from "react";

import { useApp } from "@/contexts/appContext";
import { useAdminRemoveOffer, useAdminSetOffer } from "@/mutations/premium.mutation";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import { formatMoney } from "@/components/admin/courseAdmin";
import { SimpleSelect } from "@/components/admin/courses/courseSettings";
import { formatNumber } from "@/components/admin/ui/format";
import { Button } from "@/components/shadcn/button";
import { Input } from "@/components/shadcn/input";
import { Label } from "@/components/shadcn/label";

/** Money and points offers of a premium course; every save or removal asks for a reason. */
export default function CoursePricing({ course }) {
    const { showAlert } = useApp();
    const setOffer = useAdminSetOffer();
    const removeOffer = useAdminRemoveOffer();
    const moneyOffer = course.offers.find((o) => o.priceType === "money");
    const pointsOffer = course.offers.find((o) => o.priceType === "points");
    const [money, setMoney] = useState(moneyOffer ? String(moneyOffer.amount) : "");
    const [currency, setCurrency] = useState(moneyOffer?.currency || "VND");
    const [points, setPoints] = useState(pointsOffer ? String(pointsOffer.amount) : "");
    // { title, description, confirmLabel, run(reason) } while a change waits for a confirmation and its reason.
    const [pendingConfirm, setPendingConfirm] = useState(null);

    const fail = (error) => showAlert(error?.status || 500, error?.message || "Request failed");
    const done = (message) => showAlert(200, message);
    const busy = setOffer.isPending || removeOffer.isPending;

    const savePrice = (priceType) => {
        const amount = Number.parseInt(priceType === "money" ? money : points, 10);
        if (!Number.isInteger(amount) || amount <= 0) {
            showAlert(400, "Enter a positive whole number");
            return;
        }
        setPendingConfirm({
            title: `Set the ${priceType} price?`,
            description: `${course.title} will cost ${formatNumber(amount)} ${priceType === "money" ? currency : "points"}.`,
            confirmLabel: "Save price",
            destructive: false,
            run: (reason) => setOffer.mutate(
                { courseId: course.id, priceType, amount, reason, ...(priceType === "money" ? { currency } : {}) },
                { onSuccess: () => done("Price saved"), onError: fail }
            ),
        });
    };

    const dropPrice = (priceType) => {
        setPendingConfirm({
            title: `Remove the ${priceType} price?`,
            description: "Learners will no longer be able to buy the course this way.",
            confirmLabel: "Remove price",
            run: (reason) => removeOffer.mutate({ courseId: course.id, priceType, reason }, { onSuccess: () => done("Price removed"), onError: fail }),
        });
    };

    return (
        <section className="space-y-3 rounded-lg border border-border bg-card p-4" aria-labelledby="price-heading">
            <h2 id="price-heading" className="text-sm font-semibold">Prices</h2>
            {course.accessModel !== "premium" ? (
                <p className="text-sm text-muted-foreground">Free course: switch the access model to premium in Settings to set prices.</p>
            ) : (
                <>
                    <div className="flex flex-wrap items-end gap-3">
                        <div className="space-y-1.5">
                            <Label htmlFor="price-money">Money price (minor units)</Label>
                            <Input id="price-money" inputMode="numeric" value={money} onChange={(e) => setMoney(e.target.value.replace(/\D/g, ""))} className="w-40" />
                        </div>
                        <div className="w-28">
                            <SimpleSelect id="price-currency" label="Currency" value={currency} onChange={setCurrency} disabled={busy}
                                options={["VND", "USD"].map((v) => ({ value: v, label: v }))} />
                        </div>
                        <Button onClick={() => savePrice("money")} disabled={busy || !money}>Save</Button>
                        {moneyOffer && <Button variant="outline" onClick={() => dropPrice("money")} disabled={busy}>Remove</Button>}
                        {money && <span className="text-sm text-muted-foreground">= {formatMoney(Number(money), currency)}</span>}
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                        <div className="space-y-1.5">
                            <Label htmlFor="price-points">Points price</Label>
                            <Input id="price-points" inputMode="numeric" value={points} onChange={(e) => setPoints(e.target.value.replace(/\D/g, ""))} className="w-40" />
                        </div>
                        <Button onClick={() => savePrice("points")} disabled={busy || !points}>Save</Button>
                        {pointsOffer && <Button variant="outline" onClick={() => dropPrice("points")} disabled={busy}>Remove</Button>}
                    </div>
                </>
            )}
            <ConfirmDialog
                open={Boolean(pendingConfirm)}
                onOpenChange={(open) => { if (!open) setPendingConfirm(null); }}
                title={pendingConfirm?.title}
                description={pendingConfirm?.description}
                confirmLabel={pendingConfirm?.confirmLabel}
                destructive={pendingConfirm?.destructive ?? true}
                reasonLabel="Reason"
                onConfirm={(reason) => pendingConfirm?.run(reason)}
            />
        </section>
    );
}
