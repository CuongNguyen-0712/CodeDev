import { LogoMark } from "@/components/ui/logo";

/** The logo in a soft circle, with a spinning ring while work is in progress. Shared by the sign-out and session-check screens. */
export function StatusMark({ size = "lg", spinning = true }) {
    const large = size === "lg";
    return (
        <span aria-hidden="true" className={`relative grid shrink-0 place-items-center rounded-full bg-primary-soft/40 ${large ? "size-16" : "size-8"}`}>
            <LogoMark size={large ? 36 : 18} />
            {spinning && <span className="absolute inset-0 rounded-full border-2 border-primary/15 border-t-primary motion-safe:animate-spin" />}
        </span>
    );
}
