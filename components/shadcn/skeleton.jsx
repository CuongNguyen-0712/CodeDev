import { cn } from "@/lib/utils"

// muted-foreground/20 reads against every surface (about 2:1); bg-accent sat at 1.1:1.
// The band is a pseudo-element moved with translate (no repaint), parked off the left edge, so
// reduced motion leaves a still, plain block.
function Skeleton({
  className,
  ...props
}) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        "relative overflow-hidden rounded-md bg-muted-foreground/20 after:pointer-events-none after:absolute after:inset-0 after:-translate-x-full after:animate-shimmer after:bg-linear-to-r after:from-transparent after:via-background/60 after:to-transparent dark:after:via-foreground/10",
        className
      )}
      {...props}
    />
  )
}

export { Skeleton }
