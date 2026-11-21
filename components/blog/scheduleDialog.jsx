"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { enUS, vi } from "react-day-picker/locale";

import { Button } from "@/components/shadcn/button";
import { Calendar } from "@/components/shadcn/calendar";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/shadcn/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import { Spinner } from "@/components/shadcn/spinner";
import { SCHEDULE_MAX_MS, SCHEDULE_MIN_MS, scheduleProblem } from "@/lib/blog/schedule.mjs";

import { LuClock } from "react-icons/lu";

const MINUTE = 60 * 1000;
const FIVE = 5 * MINUTE;
const pad = (n) => String(n).padStart(2, "0");
// The value is a local "YYYY-MM-DDTHH:mm": shifting by the zone offset makes toISOString print local time.
const toLocalInput = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * MINUTE).toISOString().slice(0, 16);
const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const startOfDay = (ms) => {
    const date = new Date(ms);
    date.setHours(0, 0, 0, 0);
    return date;
};
const at = (days, hour) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    date.setHours(hour, 0, 0, 0);
    return toLocalInput(+date);
};
const HOURS = Array.from({ length: 24 }, (_, hour) => pad(hour));
const MINUTES = Array.from({ length: 12 }, (_, step) => pad(step * 5));

// A time of day as one Select; a minute the schedule already holds (not on the 5-minute grid) is kept as an option.
function TimeSelect({ value, options, label, onChange }) {
    const list = value && !options.includes(value) ? [...options, value].sort() : options;
    return (
        <Select value={value || undefined} onValueChange={onChange}>
            <SelectTrigger size="sm" className="w-[4.5rem] tabular-nums" aria-label={label}>
                <SelectValue placeholder="--" />
            </SelectTrigger>
            <SelectContent className="max-h-64">
                {list.map((item) => <SelectItem key={item} value={item} className="tabular-nums">{item}</SelectItem>)}
            </SelectContent>
        </Select>
    );
}

// Mounted only while the dialog is open, so "now" is the moment it opened.
function ScheduleForm({ initial, needsReview, busy, onConfirm, onCancel }) {
    const t = useTranslations("blog.editor");
    const tMine = useTranslations("blog.mine");
    const locale = useLocale();
    const [now] = useState(() => Date.now());
    const [value, setValue] = useState(() => (initial && !scheduleProblem(initial, new Date(now)) ? toLocalInput(+new Date(initial)) : ""));
    const [error, setError] = useState(null);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    const min = toLocalInput(Math.ceil((now + SCHEDULE_MIN_MS) / MINUTE) * MINUTE);
    const hour = value.slice(11, 13);
    const minute = value.slice(14, 16);

    // The server's own bounds (5 minutes to 1 year), checked against the clock at the time of the check.
    const check = (local) => {
        const problem = local ? scheduleProblem(new Date(local), new Date()) : null;
        return problem ? t(problem === "late" ? "scheduleTooLate" : "scheduleTooSoon") : null;
    };
    const change = (local) => {
        setValue(local);
        setError(check(local));
    };
    // A picked day keeps the chosen time; with none yet, the earliest allowed time on that day, else 09:00.
    const pickDay = (day) => {
        if (!day) return;
        const time = value ? value.slice(11) : dayKey(day) === min.slice(0, 10) ? min.slice(11) : "09:00";
        change(`${dayKey(day)}T${time}`);
    };
    const setTime = (nextHour, nextMinute) => {
        const day = value ? value.slice(0, 10) : min.slice(0, 10);
        change(`${day}T${nextHour ?? (hour || "09")}:${nextMinute ?? (minute || "00")}`);
    };
    const confirm = () => {
        const problem = check(value);
        setError(problem);
        if (!problem && value) onConfirm(new Date(value).toISOString());
    };

    const presets = [
        ["inOneHour", toLocalInput(Math.ceil((now + 60 * MINUTE) / FIVE) * FIVE)],
        ["tomorrow", at(1, 9)],
        ["nextWeek", at(7, 9)],
    ];
    const when = value && new Date(value).toLocaleString(locale, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

    return (
        <>
            <DialogHeader>
                <DialogTitle>{t("scheduleTitle")}</DialogTitle>
                <DialogDescription>{t("scheduleBody")}</DialogDescription>
            </DialogHeader>
            <Field data-invalid={error ? true : undefined}>
                <FieldLabel id="post-schedule-label">{t("scheduleAt")}</FieldLabel>
                <div role="group" aria-labelledby="post-schedule-label" aria-describedby={error ? "post-schedule-help post-schedule-error" : "post-schedule-help"} className="flex flex-col gap-3">
                    <div className="flex flex-wrap gap-1.5">
                        {presets.map(([key, preset]) => (
                            <Button key={key} type="button" size="sm" variant={value === preset ? "soft" : "outline"} aria-pressed={value === preset} className="h-8 rounded-full px-3 text-xs" onClick={() => change(preset)}>
                                {t(`schedulePresets.${key}`)}
                            </Button>
                        ))}
                    </div>
                    <div className="flex flex-col items-center gap-3 rounded-lg border bg-muted/40 p-3">
                        <Calendar
                            mode="single"
                            selected={value ? startOfDay(+new Date(value)) : undefined}
                            defaultMonth={value ? new Date(value) : new Date(min)}
                            onSelect={pickDay}
                            disabled={[{ before: startOfDay(+new Date(min)) }, { after: new Date(now + SCHEDULE_MAX_MS) }]}
                            showOutsideDays={false}
                            weekStartsOn={1}
                            locale={locale === "vi" ? vi : enUS}
                        />
                        <div className="flex w-full items-center justify-center gap-2 border-t pt-3">
                            <LuClock aria-hidden="true" className="size-4 text-muted-foreground" />
                            <TimeSelect value={hour} options={HOURS} label={t("scheduleHour")} onChange={(next) => setTime(next, null)} />
                            <span aria-hidden="true" className="text-muted-foreground">:</span>
                            <TimeSelect value={minute} options={MINUTES} label={t("scheduleMinute")} onChange={(next) => setTime(null, next)} />
                        </div>
                    </div>
                </div>
                <p aria-live="polite" className={value ? "text-sm font-medium text-primary-ink" : "text-sm text-muted-foreground"}>
                    {value ? t("scheduleSummary", { when }) : t("schedulePick")}
                </p>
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
            <DialogContent className="max-h-[92dvh] overflow-y-auto">
                <ScheduleForm initial={initial} needsReview={needsReview} busy={busy} onConfirm={onConfirm} onCancel={() => onOpenChange(false)} />
            </DialogContent>
        </Dialog>
    );
}
