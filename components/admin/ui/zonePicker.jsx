'use client';

import { useEffect, useMemo, useRef, useState } from "react";

import { isTimeZone, offsetLabel } from "@/lib/timeZone";
import { cn } from "@/lib/utils";
import { Button } from "@/components/shadcn/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/shadcn/popover";
import SearchInput from "@/components/ui/searchInput";

import { LuCheck, LuChevronsUpDown } from "react-icons/lu";

const label = (zone) => zone.split("/").slice(1).join(" / ").replace(/_/g, " ") || zone;
const region = (zone) => (zone.includes("/") ? zone.split("/")[0] : "Other");

// Intl lists the old spelling of a few zones; people know the new one (Asia/Ho_Chi_Minh, not Asia/Saigon).
const PREFERRED = { "Asia/Saigon": "Asia/Ho_Chi_Minh", "Asia/Calcutta": "Asia/Kolkata", "Asia/Rangoon": "Asia/Yangon", "Europe/Kiev": "Europe/Kyiv", "Asia/Katmandu": "Asia/Kathmandu" };
const preferred = (zone) => (PREFERRED[zone] && isTimeZone(PREFERRED[zone]) ? PREFERRED[zone] : zone);
// Words people search by that are not in the IANA name.
const KEYWORDS = { "Asia/Ho_Chi_Minh": "vietnam hanoi saigon", "Asia/Kolkata": "india mumbai delhi calcutta", "Asia/Tokyo": "japan", "Asia/Seoul": "korea", "Asia/Shanghai": "china beijing", "Europe/London": "uk britain", "America/New_York": "usa eastern", "America/Los_Angeles": "usa pacific" };

/** Words typed so far must all appear in the zone name ("ho chi" finds Asia/Ho_Chi_Minh; "gmt+7" finds by offset). */
const matches = (entry, query) => query.split(/\s+/).filter(Boolean).every((word) => entry.search.includes(word));

/**
 * A searchable time zone list: grouped by region, each zone with its UTC offset. Arrow keys move,
 * Enter picks, Escape closes. `zones` are IANA names; `value` is the picked one (or "").
 */
export default function ZonePicker({ id, zones, value, onChange, "aria-describedby": describedBy }) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [active, setActive] = useState(0);
    const list = useRef(null);

    const entries = useMemo(() => [...new Set(zones.map(preferred))].map((zone) => {
        const offset = offsetLabel(zone);
        return { zone, offset, region: region(zone), name: label(zone), search: `${zone} ${label(zone)} ${offset} ${KEYWORDS[zone] || ""}`.toLowerCase().replace(/_/g, " ") };
    }), [zones]);
    const shown = useMemo(() => entries.filter((entry) => matches(entry, query.trim().toLowerCase())), [entries, query]);
    const selected = entries.find((entry) => entry.zone === preferred(value));

    const groups = useMemo(() => {
        const out = [];
        shown.forEach((entry, index) => {
            if (out.at(-1)?.region !== entry.region) out.push({ region: entry.region, items: [] });
            out.at(-1).items.push({ entry, index });
        });
        return out;
    }, [shown]);

    useEffect(() => {
        list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
    }, [active, open]);

    const pick = (entry) => {
        onChange(entry.zone);
        setOpen(false);
        setQuery("");
    };
    const onKeyDown = (event) => {
        if (event.key === "ArrowDown") { event.preventDefault(); setActive((index) => Math.min(index + 1, shown.length - 1)); }
        else if (event.key === "ArrowUp") { event.preventDefault(); setActive((index) => Math.max(index - 1, 0)); }
        else if (event.key === "Enter") { event.preventDefault(); if (shown[active]) pick(shown[active]); }
    };

    return (
        <Popover open={open} onOpenChange={(next) => {
            setOpen(next);
            if (!next) setQuery("");
            // The picked zone is the first highlight, and scrolled to, when the list opens.
            else setActive(Math.max(0, entries.findIndex((entry) => entry.zone === preferred(value))));
        }}>
            <PopoverTrigger asChild>
                <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open} aria-describedby={describedBy} className="w-full justify-between font-normal">
                    <span className="min-w-0 truncate">
                        {selected ? <>{selected.zone} <span className="text-muted-foreground">· {selected.offset}</span></> : <span className="text-muted-foreground">Choose a time zone</span>}
                    </span>
                    <LuChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-72 p-0">
                <div className="border-b p-2">
                    <SearchInput
                        value={query}
                        onChange={(event) => { setQuery(event.target.value); setActive(0); }}
                        onClear={() => { setQuery(""); setActive(0); }}
                        onKeyDown={onKeyDown}
                        label="Search time zones"
                        placeholder="City, region or GMT+7"
                        autoFocus
                    />
                </div>
                <div ref={list} role="listbox" aria-label="Time zones" className="max-h-72 overflow-y-auto overscroll-contain py-1">
                    {shown.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No time zone matches “{query.trim()}”.</p>}
                    {groups.map((group) => (
                        <div key={group.region}>
                            <p role="presentation" className="sticky top-0 z-10 bg-popover px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">{group.region}</p>
                            {group.items.map(({ entry, index }) => (
                                <div
                                    key={entry.zone}
                                    role="option"
                                    aria-selected={entry.zone === preferred(value)}
                                    data-index={index}
                                    onClick={() => pick(entry)}
                                    onMouseMove={() => active !== index && setActive(index)}
                                    className={cn("flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm", index === active && "bg-accent text-accent-foreground")}
                                >
                                    <LuCheck aria-hidden="true" className={cn("size-4 shrink-0 text-primary-ink", entry.zone !== preferred(value) && "invisible")} />
                                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{entry.offset}</span>
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
                <p className="border-t px-3 py-2 text-xs text-muted-foreground" aria-live="polite">{shown.length} of {entries.length} zones</p>
            </PopoverContent>
        </Popover>
    );
}
