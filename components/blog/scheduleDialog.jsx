"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/shadcn/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/shadcn/field";
import { Input } from "@/components/shadcn/input";
import { Spinner } from "@/components/shadcn/spinner";
import { SCHEDULE_MAX_MS, SCHEDULE_MIN_MS, scheduleProblem } from "@/lib/blog/schedule.mjs";

const MINUTE = 60 * 1000;
// datetime-local takes local "YYYY-MM-DDTHH:mm": shifting by the zone offset makes toISOString print local time.
const toLocalInput = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * MINUTE).toISOString().slice(0, 16);

// Mounted only while the dialog is open, so "now" is the moment it opened.
function ScheduleForm({ initial, needsReview, busy, onConfirm, onCancel }) {
    const t = useTranslations("blog.editor");
    const tMine = useTranslations("blog.mine");
    const [now] = useState(() => Date.now());
    const [value, setValue] = useState(() => (initial && !scheduleProblem(initial, new Date(now)) ? toLocalInput(+new Date(initial)) : ""));
    const [error, setError] = useState(null);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    // The server's own bounds (5 minutes to 1 year), checked against the clock at the time of the check.
    const check = (local) => {
        const problem = local ? scheduleProblem(new Date(local), new Date()) : null;
        return problem ? t(problem === "late" ? "scheduleTooLate" : "scheduleTooSoon") : null;
    };
    const confirm = () => {
        const problem = check(value);
        setError(problem);
        if (!problem && value) onConfirm(new Date(value).toISOString());
    };

    return (
        <>
            <DialogHeader>
                <DialogTitle>{t("scheduleTitle")}</DialogTitle>
                <DialogDescription>{t("scheduleBody")}</DialogDescription>
            </DialogHeader>
            <Field data-invalid={error ? true : undefined}>
                <FieldLabel htmlFor="post-schedule-at">{t("scheduleAt")}</FieldLabel>
                <Input
                    id="post-schedule-at"
                    type="datetime-local"
                    value={value}
                    min={toLocalInput(Math.ceil((now + SCHEDULE_MIN_MS) / MINUTE) * MINUTE)}
                    max={toLocalInput(now + SCHEDULE_MAX_MS)}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "post-schedule-help post-schedule-error" : "post-schedule-help"}
                    onChange={(event) => { setValue(event.target.value); setError(check(event.target.value)); }}
                />
                <FieldDescription id="post-schedule-help">{t("timeZone", { zone })}</FieldDescription>
                {error && <FieldError id="post-schedule-error">{error}</FieldError>}
            </Field>
            {needsReview && <p className="text-sm text-muted-foreground">{t("scheduleReview")}</p>}
            <DialogFooter>
                <Button type="button" variant="outline" onClick={onCancel}>{tMine("cancel")}</Button>
                <Button type="button" disabled={busy || !value || !!error} onClick={confirm}>
                    {busy && <Spinner />}
                    {t("scheduleConfirm")}
                </Button>
            </DialogFooter>
        </>
    );
}

// Picks a publish time. `initial`: the current schedule, offered again on "Change time". `needsReview`: the author is not trusted yet.
export default function ScheduleDialog({ open, onOpenChange, initial = null, needsReview = false, busy = false, onConfirm }) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <ScheduleForm initial={initial} needsReview={needsReview} busy={busy} onConfirm={onConfirm} onCancel={() => onOpenChange(false)} />
            </DialogContent>
        </Dialog>
    );
}
