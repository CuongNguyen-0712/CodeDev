'use client';

import { Checkbox } from "@/components/shadcn/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "@/components/shadcn/field";
import { RadioGroup, RadioGroupItem } from "@/components/shadcn/radio-group";
import { cn } from "@/lib/utils";

// Experience levels come from the catalog (a fixed enum); the wording is in `onboarding.experience`.
// `t` is useTranslations("onboarding"); without it (callers not translated yet) a level reads as its code.
export function levelLabel(level, t) {
    if (!level) return "";
    if (t?.has(`experience.${level}.label`)) return t(`experience.${level}.label`);
    const text = String(level).replace(/_/g, " ");
    return text.charAt(0).toUpperCase() + text.slice(1);
}

export function levelHint(level, t) {
    return t?.has(`experience.${level}.hint`) ? t(`experience.${level}.hint`) : null;
}

/** Same members regardless of order. */
export function sameSet(a = [], b = []) {
    if (a.length !== b.length) return false;
    const set = new Set(a);
    return b.every((value) => set.has(value));
}

export function toggleValue(list, value, checked) {
    if (checked) return list.includes(value) ? list : [...list, value];
    return list.filter((item) => item !== value);
}

/**
 * Single choice rendered as selectable cards. `options` = [{ value, label, description? }].
 * The surrounding <fieldset>/<legend> names the group.
 */
export function ChoiceRadioGroup({ idPrefix, options, value, onChange, disabled, invalid, describedBy, label, columns = 2, dense = false }) {
    return (
        <RadioGroup
            aria-label={label}
            value={value ?? ""}
            onValueChange={onChange}
            disabled={disabled}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className={cn("grid auto-rows-fr gap-2", dense ? "grid-cols-2 lg:grid-cols-3" : cn(columns === 2 && "sm:grid-cols-2", columns === 3 && "sm:grid-cols-2 lg:grid-cols-3"))}
        >
            {options.map((option) => {
                const id = `${idPrefix}-${option.value}`;
                return (
                    <FieldLabel key={option.value} htmlFor={id} className="w-full cursor-pointer">
                        <Field orientation="horizontal" className={dense ? "gap-2.5 p-2.5!" : "gap-3 p-3!"}>
                            <RadioGroupItem
                                value={option.value}
                                id={id}
                                aria-labelledby={`${id}-title`}
                                aria-describedby={option.description ? `${id}-desc` : undefined}
                            />
                            <FieldContent className="min-w-0 gap-1">
                                <FieldTitle id={`${id}-title`} className="block w-auto hyphens-auto [overflow-wrap:anywhere]">{option.label}</FieldTitle>
                                {option.description && (
                                    <FieldDescription id={`${id}-desc`} className="text-xs">{option.description}</FieldDescription>
                                )}
                            </FieldContent>
                        </Field>
                    </FieldLabel>
                );
            })}
        </RadioGroup>
    );
}

/** Multiple choice rendered as selectable cards with checkboxes. */
export function ChoiceCheckboxGroup({ idPrefix, options, values, onChange, disabled, invalid, describedBy, columns = 2, dense = false }) {
    return (
        <div
            data-slot="checkbox-group"
            aria-describedby={describedBy}
            className={cn("grid auto-rows-fr gap-2", dense ? "grid-cols-2 lg:grid-cols-3" : cn(columns === 2 && "sm:grid-cols-2", columns === 3 && "sm:grid-cols-2 lg:grid-cols-3"))}
        >
            {options.map((option) => {
                const id = `${idPrefix}-${option.value}`;
                const checked = values.includes(option.value);
                return (
                    <FieldLabel key={option.value} htmlFor={id} className="w-full cursor-pointer">
                        <Field orientation="horizontal" className={dense ? "gap-2.5 p-2.5!" : "gap-3 p-3!"}>
                            <Checkbox
                                id={id}
                                checked={checked}
                                disabled={disabled}
                                aria-invalid={invalid || undefined}
                                aria-labelledby={`${id}-title`}
                                aria-describedby={option.description ? `${id}-desc` : undefined}
                                onCheckedChange={(next) => onChange(toggleValue(values, option.value, next === true))}
                            />
                            <FieldContent className="min-w-0 gap-1">
                                <FieldTitle id={`${id}-title`} className="block w-auto hyphens-auto [overflow-wrap:anywhere]">{option.label}</FieldTitle>
                                {option.description && (
                                    <FieldDescription id={`${id}-desc`} className="text-xs">{option.description}</FieldDescription>
                                )}
                            </FieldContent>
                        </Field>
                    </FieldLabel>
                );
            })}
        </div>
    );
}
