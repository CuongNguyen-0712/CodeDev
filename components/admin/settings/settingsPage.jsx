'use client';

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { SETTINGS_SECTIONS, settingsSectionsFor } from "@/lib/adminPermissions";
import { useAdmin } from "@/components/admin/adminContext";
import { QUERY_TIMES, retryTransient } from "@/lib/queryTimes";
import PageHeader from "@/components/admin/shell/pageHeader";
import { formatNumber } from "@/components/admin/ui/format";
import { TableSkeleton } from "@/components/admin/ui/adminSkeleton";
import Panel from "@/components/admin/ui/panel";
import { Badge } from "@/components/shadcn/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import SearchInput from "@/components/ui/searchInput";
import { cn } from "@/lib/utils";
import TimeZoneSettings from "@/components/admin/settings/timeZoneSettings";

import { LuCheck } from "react-icons/lu";

const ENV_HINT = "Changes are made through environment variables and a redeploy.";

/** A settings panel: title, description, content, and a footer hint (the environment hint unless told otherwise). */
function SettingsPanel({ title, description, footer = ENV_HINT, children }) {
    return (
        <Panel title={title} description={description} footer={footer && <p className="text-muted-foreground">{footer}</p>}>
            <div className="space-y-4">{children}</div>
        </Panel>
    );
}

function Rows({ rows }) {
    return (
        <dl className="-mx-4 divide-y divide-border border-y border-border">
            {rows.map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-sm">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="text-right tabular-nums">{value}</dd>
                </div>
            ))}
        </dl>
    );
}

function Matrix({ roles }) {
    const [query, setQuery] = useState("");
    const granted = new Set(roles.grants);
    const needle = query.trim().toLowerCase();
    const shown = needle
        ? roles.permissions.filter((permission) => [permission.code, permission.description, permission.resource].some((text) => text?.toLowerCase().includes(needle)))
        : roles.permissions;
    const byResource = shown.reduce((groups, permission) => {
        (groups[permission.resource] ||= []).push(permission);
        return groups;
    }, {});
    return (
        <>
        {/* Dozens of permissions: a filter finds one without scrolling the whole matrix. */}
        <div className="flex flex-wrap items-center gap-3">
            <SearchInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onClear={() => setQuery("")}
                label="Filter permissions"
                placeholder="Filter by permission, resource or description"
                className="max-w-sm"
            />
            <p className="text-sm text-muted-foreground" aria-live="polite">
                {needle ? `${shown.length} of ${roles.permissions.length} permissions` : `${roles.permissions.length} permissions`}
            </p>
        </div>
        {shown.length === 0 && <p className="text-sm text-muted-foreground">No permission matches “{query.trim()}”.</p>}
        {/* A phone has no room for one column per role: each permission lists the roles holding it. */}
        <div className="-mx-4 divide-y divide-border border-t border-border @2xl:hidden">
            {Object.entries(byResource).map(([resource, permissions]) => (
                <section key={resource} aria-label={resource}>
                    <h3 className="bg-muted/50 px-4 py-1.5 text-sm font-medium capitalize">{resource}</h3>
                    <ul className="divide-y divide-border">
                        {permissions.map((permission) => {
                            const holders = roles.roles.filter((role) => granted.has(`${role.code}:${permission.code}`));
                            return (
                                <li key={permission.code} className="space-y-1.5 px-4 py-2.5">
                                    <p className="font-mono text-xs">{permission.code}</p>
                                    {permission.description && <p className="text-xs text-muted-foreground">{permission.description}</p>}
                                    <p className="flex flex-wrap gap-1">
                                        {holders.length
                                            ? holders.map((role) => <Badge key={role.code} variant="primary">{role.name}</Badge>)
                                            : <span className="text-xs text-muted-foreground">No role holds it</span>}
                                    </p>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            ))}
        </div>
        <div role="region" aria-label="Permissions by role" className="-mx-4 border-t border-border @max-2xl:hidden">
            <Table variant="admin" stickyHead>
                <caption className="sr-only">Permissions held by each role</caption>
                <TableHeader>
                    <TableRow>
                        <TableHead scope="col" className="left-0 px-4">Permission</TableHead>
                        {roles.roles.map((role) => <TableHead key={role.code} scope="col" className="px-3 text-center">{role.name}</TableHead>)}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {Object.entries(byResource).map(([resource, permissions]) => [
                        <TableRow key={`h-${resource}`}><TableCell colSpan={roles.roles.length + 1} role="rowheader" className="bg-muted/50 px-4 py-1.5 text-sm font-medium capitalize">{resource}</TableCell></TableRow>,
                        ...permissions.map((permission) => (
                            <TableRow key={permission.code}>
                                <TableCell role="rowheader" className="sticky left-0 bg-card px-4 py-2 text-left">
                                    <span className="font-mono text-xs">{permission.code}</span>
                                    {permission.description && <span className="block text-sm text-muted-foreground">{permission.description}</span>}
                                </TableCell>
                                {roles.roles.map((role) => {
                                    const has = granted.has(`${role.code}:${permission.code}`);
                                    return <TableCell key={role.code} className="px-3 py-2 text-center">{has
                                        ? <LuCheck role="img" aria-label="Granted" className="mx-auto size-4 text-primary-ink" />
                                        : <span className="text-muted-foreground" aria-label="Not granted">—</span>}</TableCell>;
                                })}
                            </TableRow>
                        )),
                    ])}
                </TableBody>
            </Table>
        </div>
        </>
    );
}

function SettingsSection({ section, data }) {
    if (section === "general") {
        const { general } = data;
        return (
            <SettingsPanel title="Environment" description="What this deployment is wired to, checked at start-up (lib/envCheck.mjs).">
                <Rows rows={[["Environment", general.environment], ["APP_ENV", general.appEnv], ["Admin area", general.adminEnabled ? "On" : "Off (ADMIN_ENABLED=0)"]]} />
                {general.errors.length > 0 && <ul className="space-y-1 text-sm text-destructive">{general.errors.map((message) => <li key={message}>{message}</li>)}</ul>}
                {general.warnings.length > 0 && <ul className="space-y-1 text-sm text-muted-foreground">{general.warnings.map((message) => <li key={message}>{message}</li>)}</ul>}
                {general.errors.length === 0 && general.warnings.length === 0 && <p className="text-sm text-muted-foreground">No configuration error or warning.</p>}
            </SettingsPanel>
        );
    }
    if (section === "roles") {
        return (
            <SettingsPanel
                title="Roles & permissions"
                description="Read-only. A new permission is granted to super admin automatically; other changes go through a migration so they can be reviewed."
                footer="Assign or remove a user's roles on their page under Users."
            >
                <Matrix roles={data.roles} />
            </SettingsPanel>
        );
    }
    if (section === "storage") return <SettingsPanel title="Storage" description="Object storage for challenge files and code snapshots."><p className="text-sm">{data.storage.summary}</p></SettingsPanel>;
    if (section === "mail") return <SettingsPanel title="Mail" description="Where verification and account emails are sent from."><p className="text-sm">{data.mail.summary}</p></SettingsPanel>;
    if (section === "limits") {
        const { limits } = data;
        return (
            <div className="space-y-4">
                <SettingsPanel title="Code execution" description="Size and time limits shared by the app and the sandbox (lib/challenges/limits.js)." footer="Changed in code.">
                    <Rows rows={[
                        ["Source code", `${formatNumber(limits.maxSourceBytes / 1024)} KB`],
                        ["All inputs of one job", `${formatNumber(limits.maxTotalInputBytes / 1024)} KB`],
                        ["One job", `${formatNumber(limits.maxJobSeconds)} s`],
                        ["Quiz retry cooldown", `${formatNumber(limits.quizCooldownSeconds)} s`],
                    ]} />
                </SettingsPanel>
                <SettingsPanel title="Rate limits" description="Requests per user (or IP for guests) in each window (lib/rateLimit.js)." footer="Changed in code.">
                    <Rows rows={limits.rateLimits.map((limit) => [limit.name, `${formatNumber(limit.limit)} per ${formatNumber(limit.windowSeconds)} s`])} />
                </SettingsPanel>
            </div>
        );
    }
    const { observability } = data;
    return (
        <SettingsPanel title="Observability" description="Dashboards and alerts live in Grafana (docs/admin-panel-plan.md 6).">
            <Rows rows={[
                ["Grafana", observability.grafanaUrl ? <a href={observability.grafanaUrl} target="_blank" rel="noreferrer" className="text-primary-ink hover:underline">{observability.grafanaUrl}</a> : "Not set (GRAFANA_URL)"],
                ["Background jobs", observability.inngest ? "Inngest" : "Inline (Inngest not configured)"],
            ]} />
        </SettingsPanel>
    );
}

export default function SettingsPage({ section }) {
    const { granted } = useAdmin();
    const sections = settingsSectionsFor(granted);
    const current = SETTINGS_SECTIONS.find((item) => item.key === section) || SETTINGS_SECTIONS[0];
    // The time zone is a browser preference: it needs no deployment settings (and their permission).
    const query = useQuery({ queryKey: [...adminKeys.all, "settings"], queryFn: () => adminClient.getSettings(), ...QUERY_TIMES.live, retry: retryTransient, enabled: current.key !== "timezone" });

    return (
        <>
            <PageHeader title="Settings" description={current.key === "timezone" ? "Your display preference for the admin screens." : "Read-only configuration of this deployment."} />
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @2xl:grid-cols-[12rem_minmax(0,1fr)] @2xl:gap-6">
                <nav aria-label="Settings sections">
                    <ul className="flex list-none gap-1 overflow-x-auto [scrollbar-width:none] @2xl:flex-col [&::-webkit-scrollbar]:hidden">
                        {sections.map((item) => (
                            <li key={item.key}>
                                <Link
                                    href={`/admin/settings/${item.key}`}
                                    aria-current={item.key === current.key ? "page" : undefined}
                                    className={cn(
                                        "block whitespace-nowrap rounded-md px-3 py-1.5 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                                        item.key === current.key ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    {item.label}
                                </Link>
                            </li>
                        ))}
                    </ul>
                </nav>
                <div className="min-w-0">
                    {current.key === "timezone" ? <TimeZoneSettings Card={SettingsPanel} /> : query.isPending ? <TableSkeleton rows={4} columns={2} label="Loading settings" /> : query.isError ? (
                        <p className="rounded-lg border border-border p-4 text-sm">Couldn&apos;t load the settings. <button type="button" className="font-medium text-primary-ink hover:underline" onClick={() => query.refetch()}>Retry</button></p>
                    ) : <SettingsSection section={current.key} data={query.data} />}
                </div>
            </div>
        </>
    );
}
