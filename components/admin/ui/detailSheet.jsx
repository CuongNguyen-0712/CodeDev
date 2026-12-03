'use client';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/shadcn/sheet";

/**
 * The admin side drawer: a fixed header, one scrolling body and an optional fixed footer.
 * The body is a container, so `@xl:` layouts inside respond to the drawer's width, not the page's.
 */
export default function DetailSheet({ open, onOpenChange, title, description, footer, children }) {
    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="w-full gap-0 p-0 sm:max-w-xl">
                <SheetHeader className="border-b px-5 py-4 pr-12">
                    <SheetTitle className="text-base break-words">{title}</SheetTitle>
                    {description && <SheetDescription className="break-words">{description}</SheetDescription>}
                </SheetHeader>
                <div className="@container min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">{children}</div>
                {footer && <SheetFooter className="mt-0 border-t px-5 py-3">{footer}</SheetFooter>}
            </SheetContent>
        </Sheet>
    );
}
