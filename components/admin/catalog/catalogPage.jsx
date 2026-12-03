'use client';

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { useApp } from "@/contexts/appContext";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import { useAdmin } from "@/components/admin/adminContext";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import PageHeader from "@/components/admin/shell/pageHeader";
import LoadMore, { useClientPage } from "@/components/admin/ui/loadMore";
import Panel from "@/components/admin/ui/panel";
import Toolbar from "@/components/admin/ui/toolbar";
import Finding, { plural } from "@/components/admin/ui/finding";
import ListErrorLine from "@/components/admin/ui/listErrorLine";
import ListSkeleton, { EmptyLine } from "@/components/admin/ui/listSkeleton";
import TabBar from "@/components/admin/ui/tabBar";
import ListSearch, { matches } from "@/components/admin/ui/listSearch";
import { useUrlFilters } from "@/components/admin/ui/useUrlFilters";
import { formatNumber } from "@/components/admin/ui/format";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Field, FieldLabel } from "@/components/shadcn/field";
import { Input } from "@/components/shadcn/input";
import { Textarea } from "@/components/shadcn/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import RowAction from "@/components/admin/ui/rowAction";

import { LuEye, LuEyeOff, LuPencil, LuTrash2 } from "react-icons/lu";

const KINDS = [
    { key: "category", label: "Categories", singular: "category" },
    { key: "language", label: "Languages", singular: "language" },
    { key: "skill", label: "Skills", singular: "skill" },
    { key: "career_role", label: "Career roles", singular: "career role" },
    { key: "industry", label: "Industries", singular: "industry" },
    { key: "learning_goal", label: "Learning goals", singular: "learning goal" },
];

/** Catalog reference data (docs/admin-panel-plan.md 03): add, rename, deactivate, delete when unused. */
export default function CatalogPage() {
    const { can } = useAdmin();
    const { showAlert } = useApp();
    const queryClient = useQueryClient();
    const [{ kind, q }, update] = useUrlFilters({ kind: KINDS.map((item) => item.key), q: 100 }, { kind: "category" });
    const [dialog, setDialog] = useState(null);
    const [form, setForm] = useState({ name: "", code: "", nameVi: "", descriptionVi: "" });
    const meta = KINDS.find((item) => item.key === kind);
    const editable = can("catalog.update");

    const query = useQuery({ queryKey: [...adminKeys.all, "catalog", kind], queryFn: () => adminClient.getCatalog(kind), ...QUERY_TIMES.live, retry: retryTransient });
    const write = useMutation({
        mutationFn: ({ action, ...input }) => (action === "create" ? adminClient.createCatalogItem(input)
            : action === "delete" ? adminClient.deleteCatalogItem(input) : adminClient.updateCatalogItem(input)),
        onSettled: () => queryClient.invalidateQueries({ queryKey: adminKeys.all }),
    });

    const open = (next) => {
        const vi = next.item?.translations?.vi;
        setForm({ name: next.item?.name || "", code: "", nameVi: vi?.name || "", descriptionVi: vi?.description || "" });
        setDialog(next);
    };
    const run = (input, message) => write.mutate(input, {
        onSuccess: () => showAlert(200, message),
        onError: (error) => showAlert(error?.status || 500, error?.message || "The change was not saved"),
    });
    const coded = query.data?.coded;
    const unused = query.data ? query.data.items.filter((item) => item.courses === 0).length : null;
    const all = query.data?.items;
    // Memoised: useClientPage starts over when the filtered list changes identity.
    const items = useMemo(() => (all || []).filter((item) => matches(q, item.name, item.code)), [all, q]);
    const page = useClientPage(items);

    return (
        <>
            <PageHeader
                title="Catalog"
                description={unused == null ? "Reference lists used by courses, filters and onboarding."
                    : unused ? <Finding tone="attention">{`${plural(unused, meta.singular, meta.label.toLowerCase())} not used by any course and can be deleted.`}</Finding>
                    : <Finding tone="good">{`Every one of the ${plural(query.data.items.length, meta.singular, meta.label.toLowerCase())} is used by a course.`}</Finding>}
                actions={editable && <Button onClick={() => open({ action: "create" })}>Add {meta.singular}</Button>}
            />
            <TabBar tabs={KINDS} value={kind} onChange={(key) => update({ kind: key, q: "" })} label="Catalog lists" />
            {query.data?.items.length > 0 && (
                <Toolbar search={<ListSearch className="" value={q} onChange={(value) => update({ q: value })} label={`Search ${meta.label.toLowerCase()}`} shown={items.length} total={query.data.items.length} noun={meta.label.toLowerCase()} delay={300} />} />
            )}

            <Panel bare label={meta.label} busy={query.isPending}>
                {query.isPending ? (
                    <ul className="divide-y divide-border"><ListSkeleton height="h-7" /></ul>
                ) : query.isError ? (
                    <ListErrorLine noun="list" onRetry={() => query.refetch()} />
                ) : query.data.items.length === 0 ? (
                    <EmptyLine>Nothing in this list yet.</EmptyLine>
                ) : items.length === 0 ? (
                    <EmptyLine>No {meta.singular} matches “{q.trim()}”.</EmptyLine>
                ) : (
                    <Table variant="admin" stickyHead>
                        <TableHeader>
                            <TableRow>
                                <TableHead scope="col" className="px-4">Name</TableHead>
                                {coded && <TableHead scope="col" className="px-4 @max-2xl:hidden">Code</TableHead>}
                                {coded && <TableHead scope="col" className="px-4 @max-2xl:hidden">State</TableHead>}
                                <TableHead scope="col" className="px-4 text-right">Courses</TableHead>
                                {editable && <TableHead scope="col" className="px-4"><span className="sr-only">Actions</span></TableHead>}
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {page.visible.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell className="max-w-0 truncate px-3 @xl:px-4">{item.name}</TableCell>
                                    {coded && <TableCell className="px-4 font-mono text-xs @max-2xl:hidden">{item.code}</TableCell>}
                                    {coded && <TableCell className="px-4 text-muted-foreground @max-2xl:hidden">{item.is_active ? "Active" : "Inactive"}</TableCell>}
                                    <TableCell className="px-4 text-right tabular-nums">{item.courses === 0 ? <Badge variant="warning">Unused</Badge> : formatNumber(item.courses)}</TableCell>
                                    {editable && (
                                        <TableCell className="px-4 text-right">
                                            <RowAction icon={LuPencil} label="Rename" target={item.name} onClick={() => open({ action: "rename", item })} />
                                            {coded && <RowAction icon={item.is_active ? LuEyeOff : LuEye} label={item.is_active ? "Deactivate" : "Activate"} target={item.name} tone={item.is_active ? "warning" : "primary"} onClick={() => open({ action: item.is_active ? "deactivate" : "activate", item })} />}
                                            {item.courses === 0 && <RowAction icon={LuTrash2} label="Delete" target={item.name} tone="danger" onClick={() => open({ action: "delete", item })} />}
                                        </TableCell>
                                    )}
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </Panel>
            {items.length > 0 && <LoadMore shown={page.shown} total={page.total} hasMore={page.hasMore} onMore={page.more} />}

            <ConfirmDialog
                open={Boolean(dialog)}
                onOpenChange={(value) => !value && setDialog(null)}
                title={!dialog ? "" : dialog.action === "create" ? `Add ${meta.singular}`
                    : dialog.action === "rename" ? `Rename ${dialog.item.name}`
                        : `${dialog.action.charAt(0).toUpperCase()}${dialog.action.slice(1)} ${dialog.item.name}?`}
                description={dialog?.action === "delete" ? "No course uses it. This cannot be undone."
                    : dialog?.action === "deactivate" ? "Hidden from new choices; courses that use it keep it." : "Changes appear in filters within a few minutes."}
                confirmLabel={dialog?.action === "create" ? "Add" : dialog?.action === "rename" ? "Save" : dialog?.action ? dialog.action.charAt(0).toUpperCase() + dialog.action.slice(1) : ""}
                destructive={dialog?.action === "delete"}
                reasonLabel="Reason"
                validate={() => {
                    if (["create", "rename"].includes(dialog?.action) && !form.name.trim()) return "Enter a name.";
                    if (dialog?.action === "create" && coded && !/^[a-z0-9_]{2,60}$/.test(form.code.trim())) return "The code uses lower-case letters, digits and _ (2-60).";
                    return null;
                }}
                onConfirm={(reason) => {
                    const { action, item } = dialog;
                    if (action === "create") run({ action, kind, name: form.name.trim(), code: coded ? form.code.trim() : undefined, reason }, "Added");
                    else if (action === "rename") {
                        const translations = kind === "category" ? { vi: { name: form.nameVi.trim(), description: form.descriptionVi.trim() } } : undefined;
                        run({ action, kind, id: item.id, name: form.name.trim(), translations, reason }, "Renamed");
                    }
                    else if (action === "delete") run({ action, kind, id: item.id, reason }, "Deleted");
                    else run({ action, kind, id: item.id, isActive: action === "activate", reason }, action === "activate" ? "Activated" : "Deactivated");
                }}
            >
                {["create", "rename"].includes(dialog?.action) && (
                    <div className="grid gap-4 @md:grid-cols-2">
                        <Field>
                            <FieldLabel htmlFor="catalog-name">Name</FieldLabel>
                            <Input id="catalog-name" value={form.name} maxLength={120} onChange={(event) => setForm({ ...form, name: event.target.value })} />
                        </Field>
                        {dialog?.action === "create" && coded && (
                            <Field>
                                <FieldLabel htmlFor="catalog-code">Code</FieldLabel>
                                <Input id="catalog-code" value={form.code} maxLength={60} onChange={(event) => setForm({ ...form, code: event.target.value })} className="font-mono" />
                            </Field>
                        )}
                        {dialog?.action === "rename" && kind === "category" && (
                            <>
                                <Field>
                                    <FieldLabel htmlFor="catalog-name-vi">Name (Vietnamese)</FieldLabel>
                                    <Input id="catalog-name-vi" value={form.nameVi} maxLength={120} onChange={(event) => setForm({ ...form, nameVi: event.target.value })} />
                                </Field>
                                <Field className="@md:col-span-2">
                                    <FieldLabel htmlFor="catalog-description-vi">Description (Vietnamese)</FieldLabel>
                                    <Textarea id="catalog-description-vi" value={form.descriptionVi} maxLength={1000} onChange={(event) => setForm({ ...form, descriptionVi: event.target.value })} className="h-24 resize-none field-sizing-fixed" />
                                </Field>
                            </>
                        )}
                    </div>
                )}
            </ConfirmDialog>
        </>
    );
}
