'use client';

import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";

import { adminClient } from "@/clients/premium.client";
import { adminKeys } from "@/keys/admin.keys";
import { useApp } from "@/contexts/appContext";
import { retryTransient } from "@/lib/queryTimes";
import { useAdminCreateAnnouncement } from "@/mutations/premium.mutation";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import PageHeader from "@/components/admin/shell/pageHeader";
import { formatNumber } from "@/components/admin/ui/format";
import { DateField } from "@/components/admin/ui/dateField";
import { describeAudience } from "@/components/admin/announcements/announcementsPage";
import { NotificationItem } from "@/components/ui/notificationCenter";
import { Button } from "@/components/shadcn/button";
import { Checkbox } from "@/components/shadcn/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/shadcn/field";
import { Input } from "@/components/shadcn/input";
import { RadioGroup, RadioGroupItem } from "@/components/shadcn/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import { Textarea } from "@/components/shadcn/textarea";
import { adminQueries } from "@/queries/premium.query";
import { SEARCH_MIN } from "@/lib/adminSearch";

import { LuSend, LuX } from "react-icons/lu";

const AUDIENCES = [
    { value: "all", label: "Everyone" },
    { value: "role", label: "By role" },
    { value: "course", label: "Learners of a course" },
    { value: "users", label: "Specific users" },
];
const ROLES = [
    { code: "student", label: "Student" },
    { code: "user", label: "User" },
    { code: "instructor", label: "Instructor" },
    { code: "course_manager", label: "Course manager" },
    { code: "admin", label: "Admin" },
    { code: "super_admin", label: "Super admin" },
];
const USERNAME = /^[A-Za-z0-9_.-]{1,64}$/;
const MAX_USERS = 100;
const LINK = /^\/(?![/\\])[^\s\\]*$/;

// datetime-local wants local time.
const localInput = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

/** The audience the form describes, or null while it is incomplete. */
function buildAudience({ type, roles, courseId, users }) {
    if (type === "all") return { type };
    if (type === "role") return roles.length ? { type, roles } : null;
    if (type === "course") return courseId.trim() ? { type, courseId: courseId.trim() } : null;
    return users.length ? { type, userIds: users } : null;
}

/** Splits pasted text into usernames: what joins `users`, and what was skipped (invalid, duplicate or over the limit). */
function mergeUsers(users, raw) {
    const next = [...users];
    const invalid = [];
    const dupes = [];
    for (const name of new Set(raw.split(/[\s,]+/).filter(Boolean))) {
        if (!USERNAME.test(name) || next.length >= MAX_USERS) invalid.push(name);
        else if (next.includes(name)) dupes.push(name);
        else next.push(name);
    }
    const parts = [];
    if (invalid.length) parts.push(`Skipped: ${invalid.join(", ")} (not a valid username, or over ${MAX_USERS}).`);
    if (dupes.length) parts.push(`Already added: ${dupes.join(", ")}.`);
    return { users: next, skipped: invalid.length, notice: parts.join(" ") };
}

/**
 * Chips of usernames. Typing searches users (needs user.read); without that permission, or with no
 * match, Enter or a comma adds what was typed when it is a valid username.
 */
function UserPicker({ id, users, setUsers, text, setText, addUsers, notice }) {
    const [q, setQ] = useState("");
    const [active, setActive] = useState(-1);
    useEffect(() => {
        const timer = setTimeout(() => setQ(text.trim()), 250);
        return () => clearTimeout(timer);
    }, [text]);
    const found = useQuery(adminQueries.search(q, "user"));
    const items = ((text.trim().length >= SEARCH_MIN && found.data?.groups?.find((group) => group.type === "user")?.items) || [])
        .filter((item) => !users.includes(item.label));

    const add = (value) => {
        addUsers(value);
        setText("");
        setActive(-1);
    };
    const onKeyDown = (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            add(items[active]?.label ?? text);
        } else if (event.key === "ArrowDown" && items.length) {
            event.preventDefault();
            setActive((active + 1) % items.length);
        } else if (event.key === "ArrowUp" && items.length) {
            event.preventDefault();
            setActive((active - 1 + items.length) % items.length);
        } else if (event.key === "Escape") setActive(-1);
        else if (event.key === "Backspace" && !text && users.length) setUsers(users.slice(0, -1));
    };

    return (
        <div className="relative">
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-input px-2 py-1.5 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
                {users.map((name) => (
                    <span key={name} className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-xs">
                        {name}
                        <button type="button" aria-label={`Remove ${name}`} onClick={() => setUsers(users.filter((value) => value !== name))}><LuX aria-hidden="true" className="size-3" /></button>
                    </span>
                ))}
                <input
                    id={`${id}-users`}
                    role="combobox"
                    aria-expanded={items.length > 0}
                    aria-controls={`${id}-users-list`}
                    aria-activedescendant={active >= 0 ? `${id}-user-${active}` : undefined}
                    aria-autocomplete="list"
                    aria-describedby={`${id}-users-hint`}
                    value={text}
                    onChange={(event) => { const value = event.target.value; setActive(-1); if (/[\s,]/.test(value)) add(value); else setText(value); }}
                    onKeyDown={onKeyDown}
                    disabled={users.length >= MAX_USERS}
                    className="min-w-32 flex-1 bg-transparent font-mono text-sm outline-none"
                />
            </div>
            {items.length > 0 && (
                <ul id={`${id}-users-list`} role="listbox" aria-label="Matching users" className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-md border border-border bg-popover p-1 shadow-md">
                    {items.map((item, index) => (
                        <li key={item.id} id={`${id}-user-${index}`} role="option" aria-selected={index === active} onMouseDown={(event) => { event.preventDefault(); add(item.label); }} className="flex cursor-pointer justify-between gap-2 rounded px-2 py-1.5 text-sm aria-selected:bg-accent hover:bg-accent">
                            <span>{item.label}</span>
                            {item.detail && <span className="truncate text-xs text-muted-foreground">{item.detail}</span>}
                        </li>
                    ))}
                </ul>
            )}
            {notice && <p className="mt-1 text-xs text-warning" role="status">{notice}</p>}
        </div>
    );
}

/**
 * New announcement (announcement.send): title, message, in-site link, audience, now or later.
 * The preview is the learner's own inbox row; the count is asked of the server as the audience
 * changes. `?user=<id>` opens it as a direct message to that user (from the user page).
 */
export default function AnnouncementComposer() {
    const id = useId();
    const router = useRouter();
    const searchParams = useSearchParams();
    const tDelivery = useTranslations("common.announcementDelivery");
    const { showAlert } = useApp();
    const create = useAdminCreateAnnouncement();

    const presetUser = searchParams?.get("user") || "";
    const [title, setTitle] = useState("");
    const [body, setBody] = useState("");
    const [link, setLink] = useState("");
    const [type, setType] = useState(presetUser ? "users" : "all");
    const [roles, setRoles] = useState(["student"]);
    const [courseId, setCourseId] = useState("");
    const [users, setUsers] = useState(presetUser ? [presetUser] : []);
    const [userText, setUserText] = useState("");
    const [userNotice, setUserNotice] = useState("");
    const [when, setWhen] = useState("now");
    const [sendAt, setSendAt] = useState("");
    const [minSendAt] = useState(() => localInput(new Date(Date.now() + 5 * 60 * 1000)));
    const [errors, setErrors] = useState({});
    const [confirming, setConfirming] = useState(false);

    // The count follows the audience once typing pauses.
    const audience = buildAudience({ type, roles, courseId, users });
    const audienceKey = JSON.stringify(audience);
    const [checked, setChecked] = useState(audienceKey);
    useEffect(() => {
        const timer = setTimeout(() => setChecked(audienceKey), 400);
        return () => clearTimeout(timer);
    }, [audienceKey]);
    const checkedAudience = JSON.parse(checked);
    const courses = useQuery({ ...adminQueries.courses(), enabled: type === "course" || Boolean(courseId) }).data?.courses;
    const count = useQuery({
        queryKey: adminKeys.announcementAudience(checkedAudience),
        queryFn: () => adminClient.previewAnnouncement(checkedAudience),
        enabled: Boolean(checkedAudience),
        retry: retryTransient,
        staleTime: 15_000,
    });
    const recipients = count.data?.recipients;

    const addUsers = (raw) => {
        const merged = mergeUsers(users, raw);
        setUsers(merged.users);
        setUserNotice(merged.notice);
        return merged;
    };

    const validate = (current = audience) => {
        const next = {};
        if (title.trim().length < 3) next.title = "Give a title of at least 3 characters.";
        if (body.trim().length < 3) next.body = "Write the message.";
        if (link.trim() && !LINK.test(link.trim())) next.link = "Use a path on this site, like /course/abc.";
        if (!current) next.audience = type === "role" ? "Pick at least one role." : type === "course" ? "Pick a course." : "Enter at least one username.";
        if (when === "later" && (!sendAt || new Date(sendAt) <= new Date())) next.sendAt = "Pick a time in the future.";
        setErrors(next);
        return Object.keys(next).length === 0;
    };

    const submit = (event) => {
        event.preventDefault();
        let current = audience;
        // Text still in the picker is committed as chips; a skipped name blocks the send.
        if (type === "users" && userText.trim()) {
            const merged = addUsers(userText);
            setUserText("");
            if (merged.skipped) return;
            current = { type, userIds: merged.users };
        }
        if (validate(current)) setConfirming(true);
    };

    const send = () => create.mutate(
        {
            title: title.trim(),
            body: body.trim(),
            link: link.trim(),
            audience,
            sendAt: when === "later" ? new Date(sendAt).toISOString() : null,
        },
        {
            onSuccess: (row) => {
                if (row?.dispatchError) showAlert(503, tDelivery("saved"), undefined, { severity: "warning", description: tDelivery("unconfirmed") });
                else showAlert(200, { scheduled: "Announcement scheduled", sent: "Announcement sent", sending: "Sending announcement" }[row?.status] || "Announcement queued");
                router.push("/admin/announcements");
            },
            onError: (error) => showAlert(error?.status || 500, error?.message || "The announcement was not sent"),
        }
    );

    const toggleRole = (code, on) => setRoles((current) => (on ? [...new Set([...current, code])] : current.filter((value) => value !== code)));
    const fieldError = (key) => errors[key] && <FieldError id={`${id}-${key}-error`}>{errors[key]}</FieldError>;
    const countText = !audience ? "Complete the audience to see who receives it."
        : count.isFetching && recipients == null ? "Counting recipients…"
        : count.isError ? (count.error?.message || "Couldn't count the recipients.")
        : recipients != null ? `${formatNumber(recipients)} active learner${recipients === 1 ? "" : "s"} will receive it.` : "";

    return (
        <>
            <PageHeader
                title={presetUser ? "Message a user" : "New announcement"}
                description={recipients != null && audience ? `Reaches ${formatNumber(recipients)} active learner${recipients === 1 ? "" : "s"}` : "Pick who receives it"}
            />

            <form onSubmit={submit} noValidate className="grid gap-8 @4xl:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="space-y-6">
                    <Field data-invalid={Boolean(errors.title) || undefined}>
                        <FieldLabel htmlFor={`${id}-title`}>Title</FieldLabel>
                        <Input id={`${id}-title`} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} aria-invalid={Boolean(errors.title) || undefined} aria-describedby={errors.title ? `${id}-title-error` : undefined} />
                        {fieldError("title")}
                    </Field>

                    <Field data-invalid={Boolean(errors.body) || undefined}>
                        <FieldLabel htmlFor={`${id}-body`}>Message</FieldLabel>
                        <Textarea id={`${id}-body`} value={body} onChange={(event) => setBody(event.target.value)} maxLength={1000} className="h-28 resize-none field-sizing-fixed" aria-invalid={Boolean(errors.body) || undefined} aria-describedby={`${id}-body-hint`} />
                        {errors.body ? <FieldError id={`${id}-body-hint`}>{errors.body}</FieldError> : <FieldDescription id={`${id}-body-hint`}>Plain text. {formatNumber(1000 - body.length)} characters left.</FieldDescription>}
                    </Field>

                    <Field data-invalid={Boolean(errors.link) || undefined}>
                        <FieldLabel htmlFor={`${id}-link`}>Link <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel>
                        <Input id={`${id}-link`} value={link} onChange={(event) => setLink(event.target.value)} placeholder="/course/your-course" maxLength={500} aria-invalid={Boolean(errors.link) || undefined} aria-describedby={`${id}-link-hint`} />
                        {errors.link ? <FieldError id={`${id}-link-hint`}>{errors.link}</FieldError> : <FieldDescription id={`${id}-link-hint`}>A page on this site that opens when the learner clicks it.</FieldDescription>}
                    </Field>

                    <FieldSet data-invalid={Boolean(errors.audience) || undefined}>
                        <FieldLegend>Audience</FieldLegend>
                        <RadioGroup value={type} onValueChange={setType} className="gap-2" aria-describedby={errors.audience ? `${id}-audience-error` : undefined}>
                            {AUDIENCES.map((item) => (
                                <label key={item.value} className="flex items-center gap-2 text-sm">
                                    <RadioGroupItem value={item.value} />
                                    {item.label}
                                </label>
                            ))}
                        </RadioGroup>
                        {type === "role" && (
                            <div className="grid gap-2 @xl:grid-cols-2" role="group" aria-label="Roles">
                                {ROLES.map((role) => (
                                    <label key={role.code} className="flex items-center gap-2 text-sm">
                                        <Checkbox checked={roles.includes(role.code)} onCheckedChange={(on) => toggleRole(role.code, on === true)} />
                                        {role.label}
                                    </label>
                                ))}
                            </div>
                        )}
                        {type === "course" && (
                            <Field>
                                <FieldLabel htmlFor={`${id}-course`}>Course</FieldLabel>
                                <Select value={courseId} onValueChange={setCourseId}>
                                    <SelectTrigger id={`${id}-course`} className="w-full" aria-label="Course">
                                        <SelectValue placeholder="Pick a course" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {(courses || []).filter((course) => course.publishStatus !== "archived").map((course) => (
                                            <SelectItem key={course.id} value={course.id}>{course.title}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </Field>
                        )}
                        {type === "users" && (
                            <Field>
                                <FieldLabel htmlFor={`${id}-users`}>Users</FieldLabel>
                                <UserPicker id={id} users={users} setUsers={setUsers} text={userText} setText={setUserText} addUsers={addUsers} notice={userNotice} />
                                <FieldDescription id={`${id}-users-hint`}>Search by name or type or paste usernames and press Enter. Up to {MAX_USERS}.</FieldDescription>
                            </Field>
                        )}
                        {fieldError("audience")}
                        <p className="text-sm text-muted-foreground" aria-live="polite">{countText}</p>
                    </FieldSet>

                    <FieldSet data-invalid={Boolean(errors.sendAt) || undefined}>
                        <FieldLegend>When</FieldLegend>
                        <RadioGroup value={when} onValueChange={setWhen} className="gap-2">
                            <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="now" />Send now</label>
                            <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="later" />Schedule</label>
                        </RadioGroup>
                        {when === "later" && (
                            <Field>
                                <FieldLabel htmlFor={`${id}-send-at`}>Send at</FieldLabel>
                                <DateField id={`${id}-send-at`} withTime min={minSendAt} value={sendAt} onChange={setSendAt} placeholder="Pick a date and time" presets={[{ label: "In 1 hour", days: 1 / 24 }, { label: "Tomorrow", days: 1 }, { label: "In 7 days", days: 7 }]} invalid={Boolean(errors.sendAt)} describedBy={errors.sendAt ? `${id}-sendAt-error` : undefined} />
                            </Field>
                        )}
                        {fieldError("sendAt")}
                    </FieldSet>

                    <div className="flex flex-wrap gap-2">
                        <Button type="submit" disabled={create.isPending}>
                            <LuSend aria-hidden="true" />
                            {when === "later" ? "Schedule" : "Send"}
                        </Button>
                        <Button type="button" variant="outline" onClick={() => router.push("/admin/announcements")}>Cancel</Button>
                    </div>
                </div>

                <aside className="space-y-2 @4xl:sticky @4xl:top-6 @4xl:self-start" aria-label="Preview">
                    <h2 className="text-sm font-semibold">Preview</h2>
                    <div className="overflow-hidden rounded-lg border border-border bg-popover">
                        <NotificationItem
                            preview
                            compact
                            item={{ id: "preview", kind: "announcement", title: title.trim() || "Title", message: body.trim() || "Your message appears here.", read: false, createdAt: new Date().toISOString() }}
                        />
                    </div>
                    <p className="text-xs text-muted-foreground">As it appears in the notification bell.</p>
                </aside>
            </form>

            <ConfirmDialog
                open={confirming}
                onOpenChange={setConfirming}
                destructive={false}
                title={when === "later" ? "Schedule this announcement?" : "Send this announcement?"}
                description={`${describeAudience(audience, courses)}: ${recipients != null ? `${formatNumber(recipients)} learner${recipients === 1 ? "" : "s"}` : "the count is not known yet"}. It cannot be edited once sent, only retracted.`}
                confirmLabel={when === "later" ? "Schedule" : "Send"}
                confirmPhrase={type === "all" ? "everyone" : undefined}
                onConfirm={send}
            />
        </>
    );
}
