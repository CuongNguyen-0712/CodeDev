"use client";

import { cloneElement, useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/shadcn/tooltip";

const NATIVELY_FOCUSABLE = ["button", "a", "input"];

// Tooltip that keyboard users can reach: a child that is not natively focusable gets tabIndex 0.
// `when` is checked at open time, so a caller can keep the hint closed while its visible word shows.
export default function Hint({ content, children, side = "top", when }) {
    const [open, setOpen] = useState(false);
    const focusable = NATIVELY_FOCUSABLE.includes(children.type) || children.props.tabIndex != null;
    return (
        <Tooltip open={open} onOpenChange={(next) => setOpen(next && (!when || when()))}>
            <TooltipTrigger asChild>{focusable ? children : cloneElement(children, { tabIndex: 0 })}</TooltipTrigger>
            <TooltipContent side={side} sideOffset={6}>{content}</TooltipContent>
        </Tooltip>
    );
}
