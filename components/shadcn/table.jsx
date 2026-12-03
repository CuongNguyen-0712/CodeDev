"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

function Table({
  variant = "default",
  stickyHead = false,
  className,
  containerClassName,
  ...props
}) {
  const admin = variant === "admin"
  return (
    <div
      data-slot="table-container"
      data-variant={admin ? "admin" : undefined}
      data-sticky={stickyHead ? "true" : undefined}
      // Focusable so keyboard users can scroll a table wider than the screen (WCAG 2.1.1).
      tabIndex={0}
      className={cn(
        "relative w-full overflow-x-auto rounded-[inherit] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        (admin || stickyHead) && "group/table",
        stickyHead && "md:max-h-[70dvh] md:overflow-y-auto",
        containerClassName
      )}
    >
      <table
        data-slot="table"
        // Admin tables collapse borders: no preflight here, so the browser's default border-spacing would show between tinted header cells.
        className={cn("w-full caption-bottom text-sm", admin && "border-collapse", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({
  className,
  ...props
}) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  )
}

function TableBody({
  className,
  ...props
}) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({
  className,
  ...props
}) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({
  className,
  ...props
}) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted group-data-[variant=admin]/table:hover:bg-accent group-data-[variant=admin]/table:has-aria-expanded:bg-accent",
        className
      )}
      {...props}
    />
  )
}

function TableHead({
  className,
  ...props
}) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px] group-data-[variant=admin]/table:bg-muted group-data-[variant=admin]/table:text-xs group-data-[variant=admin]/table:text-muted-foreground group-data-[sticky=true]/table:md:sticky group-data-[sticky=true]/table:md:top-0 group-data-[sticky=true]/table:md:z-10 group-data-[sticky=true]/table:md:shadow-[inset_0_-1px_0_var(--border)]",
        className
      )}
      {...props}
    />
  )
}

function TableCell({
  className,
  ...props
}) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
