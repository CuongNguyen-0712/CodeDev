'use client';

import Link from "next/link";

import { Button } from "@/components/shadcn/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/shadcn/popover";

import { LuCircleHelp } from "react-icons/lu";

const SECTIONS = [
    { title: "Sidebar badges", text: "The number is work waiting for you: blog posts to review, open chat reports, unhandled feedback, runs queued or running, and failed jobs in the dead-letter list. You only see the badges for screens you can open." },
    { title: "Reasons", text: "Changes to money, points, access or public content ask for a reason of at least 10 characters. It is saved in the audit log." },
    { title: "Two-factor step-up", text: "A sensitive action may ask you to confirm again with your two-factor code. Enter it and the action continues." },
];

const Key = ({ children }) => <kbd className="rounded border border-border bg-muted px-1 font-sans text-[11px] text-muted-foreground">{children}</kbd>;

/** "?" button in the top bar: shortcuts, what the badges and reasons mean, and the Admin guide link. */
export default function HelpMenu() {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button type="button" variant="ghost" size="icon" aria-label="Help" className="size-8 shrink-0 text-muted-foreground">
                    <LuCircleHelp aria-hidden="true" className="size-4" />
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 space-y-3 text-sm">
                <section aria-labelledby="help-shortcuts">
                    <h2 id="help-shortcuts" className="mb-1 font-semibold">Keyboard shortcuts</h2>
                    <ul className="space-y-1 text-muted-foreground">
                        <li className="flex items-center justify-between gap-2"><span>Command palette</span><Key>Ctrl/⌘ K</Key></li>
                        <li className="flex items-center justify-between gap-2"><span>Toggle the sidebar</span><Key>Ctrl/⌘ B</Key></li>
                    </ul>
                </section>
                {SECTIONS.map((section) => (
                    <section key={section.title}>
                        <h2 className="mb-1 font-semibold">{section.title}</h2>
                        <p className="text-muted-foreground">{section.text}</p>
                    </section>
                ))}
                <Link href="/admin/help" className="inline-block font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">Admin guide</Link>
            </PopoverContent>
        </Popover>
    );
}
