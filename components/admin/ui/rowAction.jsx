import { useRef } from "react";

import Hint from "@/components/admin/ui/hint";
import { Button } from "@/components/shadcn/button";
import { cn } from "@/lib/utils";

const TONES = {
    neutral: "text-foreground hover:bg-muted",
    primary: "text-primary-ink hover:bg-primary-soft hover:text-primary-ink",
    warning: "text-warning hover:bg-warning-soft hover:text-warning",
    danger: "text-destructive hover:bg-destructive-soft hover:text-destructive",
};

/**
 * An action on a table row or list item: icon and word, coloured by what it does. When the content
 * column is under 672px (a phone, or a tablet beside the sidebar) only the icon shows (a 36px target)
 * and the word stays for screen readers, so rows fit without scrolling sideways. `target` names the row
 * ("Rename Angular") so a list of identical buttons is told apart by a screen reader. The hint opens
 * only while the word is hidden (its sr-only box is 1px wide).
 */
export default function RowAction({ icon: Icon, label, target, tone = "neutral", className, ...props }) {
    const labelRef = useRef(null);
    return (
        <Hint content={target ? `${label} ${target}` : label} when={() => labelRef.current?.offsetWidth <= 1}>
            <Button variant="ghost" size="sm" aria-label={target ? `${label} ${target}` : undefined} className={cn("@max-2xl:size-9 @max-2xl:px-0", TONES[tone], className)} {...props}>
                <Icon aria-hidden="true" />
                <span ref={labelRef} className="@max-2xl:sr-only">{label}</span>
            </Button>
        </Hint>
    );
}
