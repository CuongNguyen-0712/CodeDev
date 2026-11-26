'use client';

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { useApp } from "@/contexts/appContext";
import { useAdmin } from "@/components/admin/adminContext";
import { adminQueries } from "@/queries/premium.query";
import {
    useAdminPublish, useAdminRemoveOffer, useAdminSetOffer, useAdminUpdateCourse,
} from "@/mutations/premium.mutation";

import { ConfirmDialog } from "@/components/admin/confirmDialog";
import { ErrorReload } from "@/components/ui/error";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Checkbox } from "@/components/shadcn/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { Input } from "@/components/shadcn/input";
import { Label } from "@/components/shadcn/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import RowAction from "@/components/admin/ui/rowAction";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import ListSearch, { matches } from "@/components/admin/ui/listSearch";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";

import { LuPencil } from "react-icons/lu";

const STATUS_VARIANT = { published: "success", draft: "muted", unpublished: "warning", archived: "destructive" };
const STATUSES = Object.keys(STATUS_VARIANT);
const ACCESS_MODELS = ["free", "premium"];
const LEVELS = ["beginner", "intermediate", "advanced", "expert", "master"];
const MINOR_DIGITS = { VND: 0, JPY: 0, KRW: 0 };

export function formatMoney(amountMinor, currency) {
    const digits = MINOR_DIGITS[currency] ?? 2;
    try {
        return new Intl.NumberFormat(undefined, { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits })
            .format(amountMinor / 10 ** digits);
    } catch {
        return `${amountMinor} ${currency}`;
    }
}

function PriceSummary({ offers = [] }) {
    if (!offers.length) return <span className="text-muted-foreground">-</span>;
    return (
        <div className="flex flex-col gap-0.5 text-sm">
            {offers.map((offer) => (
                <span key={offer.priceType} className="tabular-nums">
                    {offer.priceType === "money" ? formatMoney(offer.amount, offer.currency) : `${offer.amount.toLocaleString()} pts`}
                </span>
            ))}
        </div>
    );
}

export default function CourseAdmin() {
    const { can } = useAdmin();
    const { data, isPending, isError, refetch } = useQuery(adminQueries.courses());
    const [editingId, setEditingId] = useState(null);
    const [{ q, status, access }, update] = useUrlFilters({ q: 100, status: STATUSES, access: ACCESS_MODELS });

    const courses = data?.courses || [];
    const shown = courses.filter((course) => (!status || course.publishStatus === status) && (!access || course.accessModel === access)
        && matches(q, course.title, course.id, course.publishStatus, course.accessModel));
    const editing = courses.find((course) => course.id === editingId) || null;

    if (isPending) {
        return <TableSkeleton rows={8} columns={6} label="Loading courses" />;
    }
    if (isError) return <ErrorReload refetch={refetch} />;

    return (
        <>
            {courses.length > 0 && (
                <ListSearch value={q} onChange={(value) => update({ q: value })} label="Search courses by title, slug or status" shown={shown.length} total={courses.length} noun="courses" delay={300}>
                    <Select value={status || "any"} onValueChange={(value) => update({ status: value === "any" ? "" : value })}>
                        <SelectTrigger className="w-40" aria-label="Filter by status"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="any">Any status</SelectItem>
                            {STATUSES.map((value) => <SelectItem key={value} value={value} className="capitalize">{value}</SelectItem>)}
                        </SelectContent>
                    </Select>
                    <Select value={access || "any"} onValueChange={(value) => update({ access: value === "any" ? "" : value })}>
                        <SelectTrigger className="w-40" aria-label="Filter by access model"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="any">Any access</SelectItem>
                            {ACCESS_MODELS.map((value) => <SelectItem key={value} value={value} className="capitalize">{value}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </ListSearch>
            )}
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>Course</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="@max-2xl:hidden">Access</TableHead>
                        <TableHead className="@max-2xl:hidden">Prices</TableHead>
                        <TableHead className="text-right @max-2xl:hidden">Learners</TableHead>
                        <TableHead><span className="sr-only">Actions</span></TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {shown.length === 0 && (
                        <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">{!courses.length ? "No courses yet." : q.trim() ? `No course matches “${q.trim()}”.` : "No course matches these filters."}</TableCell></TableRow>
                    )}
                    {shown.map((course) => (
                        <TableRow key={course.id}>
                            <TableCell className="max-w-40 @2xl:max-w-72">
                                <Link href={`/admin/courses/${encodeURIComponent(course.id)}`} className="block truncate font-medium hover:underline">{course.title}</Link>
                                <p className="truncate font-mono text-xs text-muted-foreground">{course.id}</p>
                            </TableCell>
                            <TableCell><Badge variant={STATUS_VARIANT[course.publishStatus] || "muted"}>{course.publishStatus}</Badge></TableCell>
                            <TableCell className="@max-2xl:hidden"><Badge variant={course.accessModel === "premium" ? "primary" : "info"}>{course.accessModel}</Badge></TableCell>
                            <TableCell className="@max-2xl:hidden"><PriceSummary offers={course.offers} /></TableCell>
                            <TableCell className="text-right tabular-nums @max-2xl:hidden">{course.students}</TableCell>
                            <TableCell className="text-right">
                                <RowAction icon={LuPencil} label="Manage" target={course.title} tone="primary" onClick={() => setEditingId(course.id)} />
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>

            <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditingId(null)}>
                {editing && (
                    <CourseEditor
                        key={`${editing.id}:${editing.updatedAt}`}
                        course={editing}
                        courses={courses}
                        taxonomy={data.taxonomy}
                        can={can}
                    />
                )}
            </Dialog>
        </>
    );
}

function CheckboxList({ legend, items, selected, onChange, disabled }) {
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

function SimpleSelect({ id, label, value, options, onChange, disabled }) {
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

export function CourseEditor({ course, courses, taxonomy, can }) {
    const { showAlert } = useApp();
    const update = useAdminUpdateCourse();
    const publish = useAdminPublish();
    const setOffer = useAdminSetOffer();
    const removeOffer = useAdminRemoveOffer();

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
    const [status, setStatus] = useState(course.publishStatus);
    const moneyOffer = course.offers.find((o) => o.priceType === "money");
    const pointsOffer = course.offers.find((o) => o.priceType === "points");
    const [money, setMoney] = useState(moneyOffer ? String(moneyOffer.amount) : "");
    const [currency, setCurrency] = useState(moneyOffer?.currency || "VND");
    const [points, setPoints] = useState(pointsOffer ? String(pointsOffer.amount) : "");
    // { title, description, confirmLabel, destructive?, run(reason), cancel? } while a change waits for a confirmation and its reason.
    const [pendingConfirm, setPendingConfirm] = useState(null);

    const otherCourses = useMemo(() => courses.filter((c) => c.id !== course.id && c.publishStatus !== "archived"), [courses, course.id]);
    const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));
    const fail = (error) => showAlert(error?.status || 500, error?.message || "Request failed");
    const done = (message) => showAlert(200, message);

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
            { onSuccess: () => done("Course metadata saved"), onError: fail }
        );
    };

    const applyStatus = () => {
        if (status === course.publishStatus) return;
        const run = (reason) => publish.mutate({ courseId: course.id, status, reason }, {
            onSuccess: () => done(`Course is now ${status}`),
            onError: (error) => { setStatus(course.publishStatus); fail(error); },
        });
        // Cancelling puts the select back, so it never shows a status the course does not have.
        const cancel = () => setStatus(course.publishStatus);
        setPendingConfirm(status === "archived"
            ? { title: "Archive this course?", description: "Learners lose access to archived courses.", confirmLabel: "Archive", run, cancel }
            : { title: `Change status to ${status}?`, description: `${course.title} goes from ${course.publishStatus} to ${status}.`, confirmLabel: "Change status", destructive: status !== "published", run, cancel });
    };

    const savePrice = (priceType) => {
        const amount = Number.parseInt(priceType === "money" ? money : points, 10);
        if (!Number.isInteger(amount) || amount <= 0) {
            showAlert(400, "Enter a positive whole number");
            return;
        }
        setPendingConfirm({
            title: `Set the ${priceType} price?`,
            description: `${course.title} will cost ${amount.toLocaleString()} ${priceType === "money" ? currency : "points"}.`,
            confirmLabel: "Save price",
            destructive: false,
            run: (reason) => setOffer.mutate(
                { courseId: course.id, priceType, amount, reason, ...(priceType === "money" ? { currency } : {}) },
                { onSuccess: () => done("Price saved"), onError: fail }
            ),
        });
    };

    const dropPrice = (priceType) => {
        setPendingConfirm({
            title: `Remove the ${priceType} price?`,
            description: "Learners will no longer be able to buy the course this way.",
            confirmLabel: "Remove price",
            run: (reason) => removeOffer.mutate({ courseId: course.id, priceType, reason }, { onSuccess: () => done("Price removed"), onError: fail }),
        });
    };

    const busy = update.isPending || publish.isPending || setOffer.isPending || removeOffer.isPending;
    const canEdit = can("course.update");

    return (
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
                <DialogTitle>{course.title}</DialogTitle>
                <DialogDescription>Metadata drives recommendations and catalog filters. Prices are always read by the server.</DialogDescription>
            </DialogHeader>

            {can("course.publish") && (
                <section className="space-y-2 rounded-lg border border-border p-4" aria-labelledby="publish-heading">
                    <h3 id="publish-heading" className="text-sm font-semibold">Publishing</h3>
                    <div className="flex flex-wrap items-end gap-3">
                        <div className="w-48">
                            <SimpleSelect
                                id="publish-status"
                                label="Status"
                                value={status}
                                onChange={setStatus}
                                disabled={busy}
                                options={["draft", "published", "unpublished", "archived"].map((v) => ({ value: v, label: v }))}
                            />
                        </div>
                        <Button onClick={applyStatus} disabled={busy || status === course.publishStatus}>Apply</Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Unpublished: hidden from the catalog, existing owners keep access. Archived: nobody can open it.
                    </p>
                </section>
            )}

            {can("course.price") && (
                <section className="space-y-3 rounded-lg border border-border p-4" aria-labelledby="price-heading">
                    <h3 id="price-heading" className="text-sm font-semibold">Prices</h3>
                    {course.accessModel !== "premium" ? (
                        <p className="text-sm text-muted-foreground">Free course: switch the access model to premium to set prices.</p>
                    ) : (
                        <>
                            <div className="flex flex-wrap items-end gap-3">
                                <div className="space-y-1.5">
                                    <Label htmlFor="price-money">Money price (minor units)</Label>
                                    <Input id="price-money" inputMode="numeric" value={money} onChange={(e) => setMoney(e.target.value.replace(/\D/g, ""))} className="w-40" />
                                </div>
                                <div className="w-28">
                                    <SimpleSelect id="price-currency" label="Currency" value={currency} onChange={setCurrency} disabled={busy}
                                        options={["VND", "USD"].map((v) => ({ value: v, label: v }))} />
                                </div>
                                <Button onClick={() => savePrice("money")} disabled={busy || !money}>Save</Button>
                                {moneyOffer && <Button variant="outline" onClick={() => dropPrice("money")} disabled={busy}>Remove</Button>}
                                {money && <span className="text-sm text-muted-foreground">= {formatMoney(Number(money), currency)}</span>}
                            </div>
                            <div className="flex flex-wrap items-end gap-3">
                                <div className="space-y-1.5">
                                    <Label htmlFor="price-points">Points price</Label>
                                    <Input id="price-points" inputMode="numeric" value={points} onChange={(e) => setPoints(e.target.value.replace(/\D/g, ""))} className="w-40" />
                                </div>
                                <Button onClick={() => savePrice("points")} disabled={busy || !points}>Save</Button>
                                {pointsOffer && <Button variant="outline" onClick={() => dropPrice("points")} disabled={busy}>Remove</Button>}
                            </div>
                        </>
                    )}
                </section>
            )}

            <section className="space-y-4 rounded-lg border border-border p-4" aria-labelledby="meta-heading">
                <h3 id="meta-heading" className="text-sm font-semibold">Metadata</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <SimpleSelect id="meta-access" label="Access model" value={form.accessModel} disabled={!canEdit || busy}
                        onChange={(v) => set({ accessModel: v })} options={[{ value: "free", label: "Free" }, { value: "premium", label: "Premium" }]} />
                    <SimpleSelect id="meta-type" label="Course type" value={form.courseType} disabled={!canEdit || busy}
                        onChange={(v) => set({ courseType: v })} options={["course", "project", "workshop"].map((v) => ({ value: v, label: v }))} />
                    <SimpleSelect id="meta-level" label="Difficulty" value={form.level} disabled={!canEdit || busy}
                        onChange={(v) => set({ level: v })} options={LEVELS.map((v) => ({ value: v, label: v }))} />
                </div>

                <CheckboxList legend="Target roles" items={taxonomy.roles} selected={form.roleCodes} disabled={!canEdit || busy}
                    onChange={(roleCodes) => set({ roleCodes })} />
                <CheckboxList legend="Industries (none = any industry)" items={taxonomy.industries} selected={form.industryCodes} disabled={!canEdit || busy}
                    onChange={(industryCodes) => set({ industryCodes })} />
                <CheckboxList legend="Learning goals" items={taxonomy.goals} selected={form.goalCodes} disabled={!canEdit || busy}
                    onChange={(goalCodes) => set({ goalCodes })} />
                <CheckboxList legend="Prerequisites" items={otherCourses.map((c) => ({ code: c.id, name: c.title }))} selected={form.prerequisiteIds}
                    disabled={!canEdit || busy} onChange={(prerequisiteIds) => set({ prerequisiteIds })} />

                <fieldset className="space-y-2" disabled={!canEdit || busy}>
                    <legend className="text-sm font-medium">Skills taught (0 = not taught, 5 = core)</legend>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {taxonomy.skills.map((skill) => (
                            <div key={skill.code} className="flex items-center justify-between gap-2 text-sm">
                                <span id={`skill-${skill.code}`}>{skill.name}</span>
                                <Select
                                    value={String(form.skillWeights[skill.code] || "0")}
                                    onValueChange={(value) => set({ skillWeights: { ...form.skillWeights, [skill.code]: value } })}
                                    disabled={!canEdit || busy}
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
            </section>

            <DialogFooter>
                {canEdit && <Button onClick={saveMetadata} disabled={busy}>{update.isPending ? "Saving..." : "Save metadata"}</Button>}
            </DialogFooter>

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
        </DialogContent>
    );
}
