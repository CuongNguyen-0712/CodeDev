'use client';

import { useEffect, useId, useMemo, useState } from "react";

import { AUTO_TIME_ZONE, deviceTimeZone, offsetLabel, timeZoneOptions } from "@/lib/timeZone";
import { useAdminTimeZoneStore } from "@/stores/adminTimeZoneStore";
import { useApp } from "@/contexts/appContext";
import { Button } from "@/components/shadcn/button";
import ZonePicker from "@/components/admin/ui/zonePicker";
import { RadioGroup, RadioGroupItem } from "@/components/shadcn/radio-group";

const nowIn = (zone) => new Date().toLocaleString("en-GB", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: zone });

/** The current time in `zone`, refreshed every 30 seconds. */
function useNow(zone) {
    const [tick, setTick] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setTick((count) => count + 1), 30_000);
        return () => clearInterval(timer);
    }, []);
    // tick only forces a new reading; the time itself comes from the clock.
    return useMemo(() => (tick >= 0 && zone ? nowIn(zone) : ""), [zone, tick]);
}

/**
 * The zone admin screens show dates in and count days by (Overview "today", the activity chart): the
 * device's own zone by default, or one picked from the IANA list. Kept in this browser only.
 */
function TimeZoneForm({ Card }) {
    const id = useId();
    const { showAlert } = useApp();
    const choice = useAdminTimeZoneStore((s) => s.choice);
    const zone = useAdminTimeZoneStore((s) => s.zone);
    const setChoice = useAdminTimeZoneStore((s) => s.setChoice);
    // Mounted only in the browser once the store is ready (see the default export), so these read the device.
    const [device] = useState(deviceTimeZone);
    const [zones] = useState(timeZoneOptions);
    const [mode, setMode] = useState(choice === AUTO_TIME_ZONE ? "auto" : "custom");
    const [draft, setDraft] = useState(choice === AUTO_TIME_ZONE ? "" : choice);
    const inUse = useNow(zone);
    const preview = useNow(mode === "auto" ? device : draft);

    const save = () => {
        if (mode === "auto") {
            setChoice(AUTO_TIME_ZONE);
            showAlert(200, `Following this device: ${deviceTimeZone()}`);
            return;
        }
        if (!draft) return;
        setChoice(draft);
        showAlert(200, `Time zone set to ${draft}`);
    };
    const unchanged = mode === "auto" ? choice === AUTO_TIME_ZONE : draft === choice;

    return (
        <Card
            title="Time zone"
            description="Dates and times on the admin screens, and where a day starts for “today” and the Overview activity chart."
            footer="Saved in this browser only. Other admins and devices keep their own choice."
        >
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-lg border border-border bg-muted/40 px-4 py-3">
                <div>
                    <p className="text-xs text-muted-foreground">In use now</p>
                    <p className="text-lg font-semibold">{zone}</p>
                </div>
                <div className="text-right">
                    <p className="text-lg font-semibold tabular-nums">{inUse}</p>
                    <p className="text-xs text-muted-foreground">{offsetLabel(zone)}</p>
                </div>
            </div>
            <RadioGroup value={mode} onValueChange={setMode} className="gap-3" aria-label="Time zone source">
                <label className="flex items-start gap-2 text-sm">
                    <RadioGroupItem value="auto" className="mt-0.5" />
                    <span>
                        Use this device&apos;s time zone
                        <span className="block text-xs text-muted-foreground">{device} ({offsetLabel(device)}), follows the device when it changes</span>
                    </span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                    <RadioGroupItem value="custom" className="mt-0.5" />
                    <span>Choose a time zone</span>
                </label>
            </RadioGroup>
            {mode === "custom" && (
                <div className="grid max-w-md gap-1.5 pl-6">
                    <label htmlFor={`${id}-zone`} className="sr-only">Time zone</label>
                    <ZonePicker id={`${id}-zone`} zones={zones} value={draft} onChange={setDraft} aria-describedby={`${id}-hint`} />
                    <p id={`${id}-hint`} className="text-xs text-muted-foreground" aria-live="polite">
                        {draft ? `${offsetLabel(draft)} · now ${preview}` : `${zones.length} zones. Search by city, region or GMT offset.`}
                    </p>
                </div>
            )}
            <div>
                <Button size="sm" onClick={save} disabled={unchanged || (mode === "custom" && !draft)}>Save</Button>
            </div>
        </Card>
    );
}

/** Waits for the admin shell to read the saved choice, so the server never renders a device's zone. */
export default function TimeZoneSettings({ Card }) {
    const ready = useAdminTimeZoneStore((s) => s.ready);
    return ready ? <TimeZoneForm Card={Card} /> : <Card title="Time zone" footer={null}><p className="text-sm text-muted-foreground">Reading this browser&apos;s setting…</p></Card>;
}
