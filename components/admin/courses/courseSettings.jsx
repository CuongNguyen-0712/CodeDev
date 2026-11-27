'use client';

import { useMemo, useState } from "react";

import { useApp } from "@/contexts/appContext";
import { useAdminPublish, useAdminUpdateCourse } from "@/mutations/premium.mutation";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import DangerZone from "@/components/admin/ui/dangerZone";
import { Button } from "@/components/shadcn/button";
import { Checkbox } from "@/components/shadcn/checkbox";
import { Label } from "@/components/shadcn/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";

const LEVELS = ["beginner", "intermediate", "advanced", "expert", "master"];

export function CheckboxList({ legend, items, selected, onChange, disabled }) {
    return (
        <fieldset className="space-y-2" disabled={disabled}>
            <legend className="text-sm font-medium">{legend}</legend>
            <div className="grid grid-cols-1 gap-2 @xl:grid-cols-2">
                {items.map((item) => {
                    const id = `${legend}-${item.code}`;
                    return (
                        <label key={item.code} htmlFor={id} className="flex items-center gap-2 text-sm">
                            <Checkbox
                                id={id}
                                checked={selected.includes(item.code)}
                                onCheckedChange={(checked) => onChange(checked
                                    ? [...selected, item.code]
                                    : selected.filter((code) => code !== item.code))}
                            />
                            {item.name}
                        </label>
                    );
                })}
            </div>
        </fieldset>
    );
}

export function SimpleSelect({ id, label, value, options, onChange, disabled }) {
    return (
        <div className="space-y-1.5">
            <Label htmlFor={id}>{label}</Label>
            <Select value={value || undefined} onValueChange={onChange} disabled={disabled}>
                <SelectTrigger id={id} className="w-full"><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>
                    {options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}

/**
 * Publishing changes with a reason. `course` is { id, title, publishStatus }. `request(next)` opens the confirmation;
 * `dialog` is the ConfirmDialog to render. Cancelling or a refusal puts `status` (the select value) back.
 */
export function useCourseStatus(course, { afterChange } = {}) {
    const { showAlert } = useApp();
    const publish = useAdminPublish();
    // The pick belongs to the status it was made against, so a saved change resets it without remounting (focus stays put).
    const [pick, setPick] = useState({ from: course.publishStatus, value: course.publishStatus });
    const status = pick.from === course.publishStatus ? pick.value : course.publishStatus;
    const setStatus = (value) => setPick({ from: course.publishStatus, value });
    const [pendingConfirm, setPendingConfirm] = useState(null);

    const request = (next) => {
        if (next === course.publishStatus) return;
        const run = (reason) => publish.mutate({ courseId: course.id, status: next, reason }, {
            onSuccess: () => {
                showAlert(200, `Course is now ${next}`);
                afterChange?.();
            },
            onError: (error) => { setStatus(course.publishStatus); showAlert(error?.status || 500, error?.message || "Request failed"); },
        });
        // Cancelling puts the select back, so it never shows a status the course does not have.
        const cancel = () => setStatus(course.publishStatus);
        setPendingConfirm(next === "archived"
            ? { title: "Archive this course?", description: "Learners lose access to archived courses.", confirmLabel: "Archive", run, cancel }
            : { title: `Change status to ${next}?`, description: `${course.title} goes from ${course.publishStatus} to ${next}.`, confirmLabel: "Change status", destructive: next !== "published", run, cancel });
    };

    const dialog = (
        <ConfirmDialog
            open={Boolean(pendingConfirm)}
            onOpenChange={(open) => { if (!open) setPendingConfirm(null); }}
            onCancel={() => pendingConfirm?.cancel?.()}
            title={pendingConfirm?.title}
            description={pendingConfirm?.description}
            confirmLabel={pendingConfirm?.confirmLabel}
            destructive={pendingConfirm?.destructive ?? true}
            reasonLabel="Reason"
            onConfirm={(reason) => pendingConfirm?.run(reason)}
        />
    );
    return { status, setStatus, request, dialog, busy: publish.isPending };
}

/** Publishing a draft (or republishing); changes that hide the course live in CourseDanger. */
export function CoursePublishing({ course }) {
    const { status, setStatus, request, dialog, busy } = useCourseStatus(course);
    const options = [...new Set(["draft", "published", course.publishStatus])];
    return (
        <section className="space-y-2 rounded-lg border border-border bg-card p-4" aria-labelledby="publish-heading">
            <h2 id="publish-heading" className="text-sm font-semibold">Publishing</h2>
            <div className="flex flex-wrap items-end gap-3">
                <div className="w-48">
                    <SimpleSelect id="publish-status" label="Status" value={status} onChange={setStatus} disabled={busy}
                        options={options.map((v) => ({ value: v, label: v }))} />
                </div>
                <Button onClick={() => request(status)} disabled={busy || status === course.publishStatus}>Apply</Button>
            </div>
            <p className="text-xs text-muted-foreground">Unpublish or archive from the danger zone below.</p>
            {dialog}
        </section>
    );
}

function focusPageTitle() {
    const title = document.querySelector("main h1");
    if (!title) return;
    title.tabIndex = -1;
    title.focus();
}

/** Unpublish and archive: the changes that take the course away from learners. */
export function CourseDanger({ course }) {
    // The button that was used goes away with the old status, so focus the page title rather than drop to <body>.
    const { request, dialog, busy } = useCourseStatus(course, { afterChange: focusPageTitle });
    const actions = [
        course.publishStatus === "published" && { key: "unpublished", title: "Unpublish course", text: "Hidden from the catalog. Existing owners keep access.", label: "Unpublish" },
        course.publishStatus !== "archived" && { key: "archived", title: "Archive course", text: "Nobody can open an archived course.", label: "Archive" },
    ].filter(Boolean);
    if (!actions.length) return null;
    return (
        <DangerZone>
            {actions.map((action) => (
                <div key={action.key}>
                    <div className="space-y-1 p-5">
                        <h2 className="text-sm font-semibold">{action.title}</h2>
                        <p className="text-sm text-muted-foreground">{action.text}</p>
                    </div>
                    <div className="flex justify-end border-t border-destructive/30 bg-destructive-soft/40 px-5 py-3">
                        <Button variant="destructive" size="sm" disabled={busy} onClick={() => request(action.key)}>{action.label}</Button>
                    </div>
                </div>
            ))}
            {dialog}
        </DangerZone>
    );
}

/** The metadata form; `taxonomy` and `courses` come from the admin courses query. */
export function CourseSettings({ course, courses, taxonomy, can }) {
    const { showAlert } = useApp();
    const update = useAdminUpdateCourse();
    const [form, setForm] = useState(() => ({
        accessModel: course.accessModel,
        courseType: course.courseType,
        level: course.level,
        roleCodes: course.roleCodes || [],
        industryCodes: course.industryCodes || [],
        goalCodes: course.goalCodes || [],
        prerequisiteIds: course.prerequisiteIds || [],
        skillWeights: Object.fromEntries((course.skills || []).map((s) => [s.code, String(s.weight)])),
    }));
    const otherCourses = useMemo(() => courses.filter((c) => c.id !== course.id && c.publishStatus !== "archived"), [courses, course.id]);
    const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));

    const saveMetadata = () => {
        const skills = Object.entries(form.skillWeights)
            .filter(([, weight]) => Number(weight) > 0)
            .map(([code, weight]) => ({ code, weight: Number(weight) }));
        update.mutate(
            {
                courseId: course.id,
                accessModel: form.accessModel,
                courseType: form.courseType,
                level: form.level,
                roleCodes: form.roleCodes,
                industryCodes: form.industryCodes,
                goalCodes: form.goalCodes,
                prerequisiteIds: form.prerequisiteIds,
                skills,
            },
            {
                onSuccess: () => showAlert(200, "Course metadata saved"),
                onError: (error) => showAlert(error?.status || 500, error?.message || "Request failed"),
            }
        );
    };

    const canEdit = can("course.update");
    const disabled = !canEdit || update.isPending;

    return (
        <div className="space-y-4">
            {can("course.publish") && <CoursePublishing course={course} />}
            <section className="space-y-4 rounded-lg border border-border bg-card p-4" aria-labelledby="meta-heading">
                <div>
                    <h2 id="meta-heading" className="text-sm font-semibold">Metadata</h2>
                    <p className="text-xs text-muted-foreground">Metadata drives recommendations and catalog filters.</p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <SimpleSelect id="meta-access" label="Access model" value={form.accessModel} disabled={disabled}
                        onChange={(v) => set({ accessModel: v })} options={[{ value: "free", label: "Free" }, { value: "premium", label: "Premium" }]} />
                    <SimpleSelect id="meta-type" label="Course type" value={form.courseType} disabled={disabled}
                        onChange={(v) => set({ courseType: v })} options={["course", "project", "workshop"].map((v) => ({ value: v, label: v }))} />
                    <SimpleSelect id="meta-level" label="Difficulty" value={form.level} disabled={disabled}
                        onChange={(v) => set({ level: v })} options={LEVELS.map((v) => ({ value: v, label: v }))} />
                </div>

                <CheckboxList legend="Target roles" items={taxonomy.roles} selected={form.roleCodes} disabled={disabled}
                    onChange={(roleCodes) => set({ roleCodes })} />
                <CheckboxList legend="Industries (none = any industry)" items={taxonomy.industries} selected={form.industryCodes} disabled={disabled}
                    onChange={(industryCodes) => set({ industryCodes })} />
                <CheckboxList legend="Learning goals" items={taxonomy.goals} selected={form.goalCodes} disabled={disabled}
                    onChange={(goalCodes) => set({ goalCodes })} />
                <CheckboxList legend="Prerequisites" items={otherCourses.map((c) => ({ code: c.id, name: c.title }))} selected={form.prerequisiteIds}
                    disabled={disabled} onChange={(prerequisiteIds) => set({ prerequisiteIds })} />

                <fieldset className="space-y-2" disabled={disabled}>
                    <legend className="text-sm font-medium">Skills taught (0 = not taught, 5 = core)</legend>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {taxonomy.skills.map((skill) => (
                            <div key={skill.code} className="flex items-center justify-between gap-2 text-sm">
                                <span id={`skill-${skill.code}`}>{skill.name}</span>
                                <Select
                                    value={String(form.skillWeights[skill.code] || "0")}
                                    onValueChange={(value) => set({ skillWeights: { ...form.skillWeights, [skill.code]: value } })}
                                    disabled={disabled}
                                >
                                    <SelectTrigger size="sm" className="w-16" aria-labelledby={`skill-${skill.code}`}><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        {[0, 1, 2, 3, 4, 5].map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                            </div>
                        ))}
                    </div>
                </fieldset>
                {canEdit && <div className="flex justify-end"><Button onClick={saveMetadata} disabled={update.isPending}>{update.isPending ? "Saving..." : "Save metadata"}</Button></div>}
            </section>
        </div>
    );
}
