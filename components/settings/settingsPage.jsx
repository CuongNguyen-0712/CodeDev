'use client';

import SignInLink from "@/components/auth/signInLink";
import { useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useApp } from "@/contexts/appContext";
import { userQueries } from "@/queries/user.query";
import { userKeys } from "@/keys/user.keys";
import { validate } from "@/lib/validate";
import { translateIssue } from "@/lib/localization/translateIssue";
import { UpdateInfoSchema } from "@/lib/definition";
import { uploadAvatarAction } from "@/actions/upload.actions";

const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
import { updateUserProfileAction } from "@/actions/user.actions";
import { callWithAuthRetry } from "@/lib/actionResult";
import { authClient } from "@/clients/auth.client";

import { ErrorReload } from "@/components/ui/error";
import SessionsSection from "@/components/settings/sessionsSection";
import SignInMethodsSection from "@/components/settings/signInMethodsSection";
import PreferencesSection from "@/components/settings/preferencesSection";
import PrivacySection from "@/components/settings/privacySection";
import BlockedPeopleSection from "@/components/settings/blockedPeopleSection";
import WebPushSection from "@/components/settings/webPushSection";
import DeleteAccountSection from "@/components/settings/deleteAccountSection";
import AvatarCropDialog from "@/components/settings/avatarCropDialog";
import AvatarHistory from "@/components/settings/avatarHistory";
import { InputGroup, TextAreaGroup } from "@/components/ui/input";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/shadcn/avatar";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/shadcn/empty";
import { FieldGroup } from "@/components/shadcn/field";
import { Skeleton } from "@/components/shadcn/skeleton";

import {
    LuAtSign,
    LuCircleAlert,
    LuCircleCheck,
    LuCrop,
    LuImageUp,
    LuLock,
    LuLoaderCircle,
    LuMail,
    LuPhone,
    LuSave,
    LuUser,
    LuX,
    LuChevronRight,
    LuCoins,
    LuReceipt,
} from "react-icons/lu";

const PERSONAL_FIELDS = ['surname', 'name', 'nickname', 'phone', 'bio'];
const ACCOUNT_FIELDS = ['email'];

function initials(name = '') {
    const parts = String(name).trim().split(/[\s._-]+/).filter(Boolean);
    return (parts[0]?.[0] || 'U').concat(parts[1]?.[0] || '').toUpperCase();
}

function pick(data, fields) {
    return fields.reduce((acc, key) => {
        acc[key] = data?.[key] ?? '';
        return acc;
    }, {});
}

// Only fields the user actually changed are validated and sent, so an empty
// optional value stored on the account never blocks saving another field.
function diff(values, data, fields) {
    return fields.reduce((acc, key) => {
        if ((values[key] ?? '') !== (data?.[key] ?? '')) {
            acc[key] = values[key];
        }
        return acc;
    }, {});
}

function fieldErrors(values, changed, t) {
    const { errors } = validate(UpdateInfoSchema, values);
    return Object.keys(changed).reduce((acc, key) => {
        if (errors?.[key]) acc[key] = errors[key].map((message) => translateIssue(t, message));
        return acc;
    }, {});
}

function SettingsSection({ id, title, description, children }) {
    return (
        <section
            id={id}
            aria-labelledby={`${id}-heading`}
            className="grid scroll-mt-6 gap-4 border-t pt-6 first:border-t-0 first:pt-0 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] md:gap-8"
        >
            <div className="space-y-1">
                <h2 id={`${id}-heading`} className="text-base font-semibold text-foreground">{title}</h2>
                <p className="text-sm text-muted-foreground">{description}</p>
            </div>
            <div className="min-w-0 rounded-lg border bg-card">{children}</div>
        </section>
    );
}

function SectionFooter({ hint, pending, disabled, label, pendingLabel, onReset, canReset }) {
    const t = useTranslations("settings.common");

    return (
        <div className="flex flex-col-reverse gap-3 border-t bg-muted/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">{hint}</p>
            <div className="flex justify-end gap-2">
                {canReset && (
                    <Button type="button" variant="ghost" size="sm" onClick={onReset} disabled={pending}>
                        {t("discard")}
                    </Button>
                )}
                <Button type="submit" size="sm" disabled={disabled || pending}>
                    {pending ? <LuLoaderCircle className="animate-spin" /> : <LuSave />}
                    {pending ? pendingLabel : label}
                </Button>
            </div>
        </div>
    );
}

function PhotoSection({ data, onSaved }) {
    const t = useTranslations("settings.photo");
    const { showAlert: alert } = useApp();
    const inputRef = useRef(null);

    const [source, setSource] = useState(null);
    const [cropOpen, setCropOpen] = useState(false);
    const [file, setFile] = useState(null);
    const [preview, setPreview] = useState(null);
    const [pending, setPending] = useState(false);
    const [avatarError, setAvatarError] = useState(null);

    useEffect(() => () => {
        if (preview) URL.revokeObjectURL(preview);
    }, [preview]);

    useEffect(() => () => {
        if (source) URL.revokeObjectURL(source.url);
    }, [source]);

    const displayName = [data?.surname, data?.name].filter(Boolean).join(' ') || data?.username || '';

    const clearSelection = () => {
        setSource(null);
        setCropOpen(false);
        setFile(null);
        setPreview(null);
        setAvatarError(null);
        if (inputRef.current) inputRef.current.value = '';
    };

    const handlePick = (e) => {
        const next = e.target.files?.[0];
        if (!next) {
            clearSelection();
            return;
        }
        // Quick feedback only: the server checks the real format and size again.
        setAvatarError(null);
        if (!AVATAR_TYPES.includes(next.type)) {
            setAvatarError(t("invalidType"));
            alert(400, t("invalidType"));
            e.target.value = '';
            return;
        }
        if (next.size > AVATAR_MAX_BYTES) {
            setAvatarError(t("tooLarge"));
            alert(413, t("tooLarge"));
            e.target.value = '';
            return;
        }
        // The picked file is only the source: the cropped square is what gets uploaded.
        setSource({ file: next, url: URL.createObjectURL(next) });
        setCropOpen(true);
    };

    const handleCropApply = (cropped) => {
        setFile(cropped);
        setPreview(URL.createObjectURL(cropped));
        setCropOpen(false);
    };

    // Cancelling the first crop drops the pick; cancelling a re-adjust keeps the earlier crop.
    const handleCropCancel = () => (file ? setCropOpen(false) : clearSelection());

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!file || pending) return;

        setPending(true);
        try {
            const formData = new FormData();
            formData.append('file', file);

            // One server step: upload, store the asset and set it as the profile image.
            const response = await callWithAuthRetry(() => uploadAvatarAction(formData));
            if (response.success) {
                alert(200, t("updated"));
                clearSelection();
                await onSaved();
            } else {
                alert(response.status || 500, response.message || t("updateFailed"));
            }
        } catch (err) {
            alert(err.response?.status || 500, err.response?.data?.message || t("updateFailed"));
        } finally {
            setPending(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} noValidate>
            <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
                <Avatar className="size-16 border">
                    <AvatarImage src={preview || data?.image || undefined} alt="" className="object-cover" />
                    <AvatarFallback className="bg-primary-soft text-base font-semibold text-primary-soft-foreground">
                        {initials(displayName)}
                    </AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-col gap-2">
                    <input
                        ref={inputRef}
                        id="avatar-file"
                        type="file"
                        accept={AVATAR_TYPES.join(',')}
                        className="sr-only"
                        onChange={handlePick}
                        disabled={pending}
                        tabIndex={-1}
                        aria-hidden="true"
                    />
                    <div className="flex flex-wrap gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => inputRef.current?.click()}
                            disabled={pending}
                        >
                            <LuImageUp />
                            {file ? t("chooseAnother") : t("chooseImage")}
                        </Button>
                        {file && (
                            <Button type="button" variant="outline" size="sm" onClick={() => setCropOpen(true)} disabled={pending}>
                                <LuCrop />
                                {t("adjust")}
                            </Button>
                        )}
                        {file && (
                            <Button type="button" variant="ghost" size="sm" onClick={clearSelection} disabled={pending}>
                                <LuX />
                                {t("removeSelection")}
                            </Button>
                        )}
                    </div>
                    <p className="truncate text-xs text-muted-foreground" aria-live="polite">
                        {source ? t("selected", { name: source.file.name }) : t("formats")}
                    </p>
                    {avatarError && (
                        <p role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
                            <LuCircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                            {avatarError}
                        </p>
                    )}
                </div>
            </div>
            <AvatarHistory />
            <SectionFooter
                hint={file ? t("previewHint") : t("chooseToSave")}
                pending={pending}
                disabled={!file}
                label={t("save")}
                pendingLabel={t("uploading")}
            />
            <AvatarCropDialog file={source?.file} src={source?.url} open={cropOpen} onApply={handleCropApply} onCancel={handleCropCancel} />
        </form>
    );
}

// Shared form logic for the sections that edit text fields on the account.
// `extra` is sent along with the changed fields (the current password for an email change);
// `validateExtra` returns field errors for it.
function useProfileForm({ data, fields, onSaved, successMessage, extra, validateExtra, onReset }) {
    const { showAlert: alert } = useApp();
    const tRoot = useTranslations();
    const t = useTranslations("settings.personal");

    const [draft, setDraft] = useState(null);
    const [errors, setErrors] = useState({});
    const [pending, setPending] = useState(false);

    const values = draft ?? pick(data, fields);
    const changed = diff(values, data, fields);
    const isDirty = Object.keys(changed).length > 0;
    const hasErrors = Object.keys(errors).length > 0;

    const handleChange = (e) => {
        const { name, value } = e.target;
        const next = { ...values, [name]: value };
        setDraft(next);

        const nextChanged = diff(next, data, fields);
        setErrors(fieldErrors({ ...pick(data, ['surname', 'name', 'email', 'phone']), ...next }, nextChanged, tRoot));
    };

    const reset = () => {
        setDraft(null);
        setErrors({});
        onReset?.();
    };

    const resetField = (name) => {
        handleChange({ target: { name, value: '' } });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!isDirty || pending) return;

        const nextErrors = { ...fieldErrors({ ...pick(data, ['surname', 'name', 'email', 'phone']), ...values }, changed, tRoot), ...validateExtra?.() };
        if (Object.keys(nextErrors).length > 0) {
            setErrors(nextErrors);
            alert(400, t("formErrors"));
            return;
        }

        setPending(true);
        try {
            const response = await callWithAuthRetry(() => updateUserProfileAction({ ...changed, ...extra }));
            if (response.success) {
                alert(200, successMessage);
                await onSaved();
                reset();
            } else if (response.code === 'EMAIL_IN_USE') {
                // Tied to the field it is about, and it stays until the email is changed.
                setErrors((prev) => ({ ...prev, email: response.message }));
            } else if (response.code === 'INVALID_CREDENTIALS') {
                setErrors((prev) => ({ ...prev, currentPassword: tRoot("settings.account.wrongPassword") }));
            } else {
                alert(response.status || 500, response.message || t("updateFailed"));
            }
        } catch (err) {
            alert(err?.status || 500, err?.message || t("updateFailed"));
        } finally {
            setPending(false);
        }
    };

    return { values, errors, setErrors, pending, isDirty, hasErrors, handleChange, handleSubmit, reset, resetField };
}

function PersonalSection({ data, onSaved }) {
    const t = useTranslations("settings.personal");
    const tCommon = useTranslations("settings.common");
    const form = useProfileForm({
        data,
        fields: PERSONAL_FIELDS,
        onSaved,
        successMessage: t("updated"),
    });

    return (
        <form onSubmit={form.handleSubmit} noValidate>
            <FieldGroup className="gap-2.5 p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                    <InputGroup
                        name="surname"
                        label={t("surname")}
                        value={form.values.surname}
                        onChange={form.handleChange}
                        error={form.errors.surname}
                        reset={form.resetField}
                        disabled={form.pending}
                        autoComplete="family-name"
                    />
                    <InputGroup
                        name="name"
                        label={t("name")}
                        value={form.values.name}
                        onChange={form.handleChange}
                        error={form.errors.name}
                        reset={form.resetField}
                        disabled={form.pending}
                        autoComplete="given-name"
                    />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                    <InputGroup
                        name="nickname"
                        label={t("nickname")}
                        value={form.values.nickname}
                        onChange={form.handleChange}
                        error={form.errors.nickname}
                        reset={form.resetField}
                        disabled={form.pending}
                        icon={<LuUser />}
                        autoComplete="nickname"
                        description={t("nicknameHint")}
                    />
                    <InputGroup
                        name="phone"
                        label={t("phone")}
                        type="tel"
                        inputMode="numeric"
                        value={form.values.phone}
                        onChange={form.handleChange}
                        error={form.errors.phone}
                        reset={form.resetField}
                        disabled={form.pending}
                        icon={<LuPhone />}
                        autoComplete="tel"
                        description={t("phoneHint")}
                    />
                </div>
                <TextAreaGroup
                    name="bio"
                    label={t("bio")}
                    rows={4}
                    placeholder={t("bioPlaceholder")}
                    value={form.values.bio}
                    onChange={form.handleChange}
                    error={form.errors.bio}
                    disabled={form.pending}
                />
            </FieldGroup>
            <SectionFooter
                hint={form.isDirty ? t("unsaved") : t("bioHint")}
                pending={form.pending}
                disabled={!form.isDirty || form.hasErrors}
                label={t("save")}
                pendingLabel={tCommon("saving")}
                canReset={form.isDirty}
                onReset={form.reset}
            />
        </form>
    );
}

function AccountSection({ data, onSaved }) {
    const t = useTranslations("settings.account");
    const { status } = useSession();
    // A new email needs the current password, or a recent sign-in when the account has none (audit L6).
    const { data: methods } = useQuery(userQueries.signInMethods(status));
    // Until the methods load (or if they fail) ask for the password: most accounts have one, and the server decides.
    const hasPassword = methods?.password ?? true;
    const [currentPassword, setCurrentPassword] = useState('');
    const form = useProfileForm({
        data,
        fields: ACCOUNT_FIELDS,
        onSaved,
        successMessage: t("updated"),
        extra: hasPassword ? { currentPassword } : {},
        validateExtra: () => (methods?.password && !currentPassword ? { currentPassword: t("passwordRequired") } : {}),
        onReset: () => setCurrentPassword(''),
    });

    const handlePasswordChange = (e) => {
        setCurrentPassword(e.target.value);
        if (form.errors.currentPassword) form.setErrors(({ currentPassword: _, ...rest }) => rest);
    };

    return (
        <form onSubmit={form.handleSubmit} noValidate>
            <FieldGroup className="gap-2.5 p-4">
                <InputGroup
                    name="username"
                    label={t("username")}
                    value={data?.username ?? ''}
                    onChange={() => {}}
                    icon={<LuAtSign />}
                    disabled
                    description={t("usernameHint")}
                />
                <InputGroup
                    name="email"
                    label={t("email")}
                    type="email"
                    value={form.values.email}
                    onChange={form.handleChange}
                    error={form.errors.email}
                    reset={form.resetField}
                    disabled={form.pending}
                    icon={<LuMail />}
                    autoComplete="email"
                />
                {form.isDirty && (hasPassword ? (
                    <InputGroup
                        name="currentPassword"
                        label={t("currentPassword")}
                        type="password"
                        value={currentPassword}
                        onChange={handlePasswordChange}
                        error={form.errors.currentPassword}
                        disabled={form.pending}
                        icon={<LuLock />}
                        isPassword={true}
                        autoComplete="current-password"
                        description={t("currentPasswordHint")}
                    />
                ) : (
                    <p className="text-sm text-muted-foreground">{t("recentSignIn")}</p>
                ))}
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span>{t("status")}</span>
                    {data?.email_verified ? (
                        <Badge variant="success"><LuCircleCheck aria-hidden="true" />{t("verified")}</Badge>
                    ) : (
                        <>
                            <Badge variant="warning"><LuCircleAlert aria-hidden="true" />{t("notVerified")}</Badge>
                            <ResendVerificationButton />
                        </>
                    )}
                </div>
            </FieldGroup>
            <SectionFooter
                hint={t("hint")}
                pending={form.pending}
                disabled={!form.isDirty || form.hasErrors}
                label={t("update")}
                pendingLabel={t("updating")}
                canReset={form.isDirty}
                onReset={form.reset}
            />
        </form>
    );
}

function ResendVerificationButton() {
    const t = useTranslations("settings.account");
    const { showAlert: alert } = useApp();
    const [state, setState] = useState("idle");

    const handleClick = async () => {
        setState("sending");
        try {
            await authClient.resendVerification();
            setState("sent");
            alert(200, t("resendSuccess"));
        } catch (error) {
            setState("idle");
            alert(500, error?.message || t("resendFailed"));
        }
    };

    return (
        <Button type="button" size="sm" variant="link" className="h-auto p-0" onClick={handleClick} disabled={state !== "idle"}>
            {state === "sent" ? t("resent") : state === "sending" ? t("resending") : t("resend")}
        </Button>
    );
}

function SettingsSkeleton() {
    const t = useTranslations("settings.page");
    return (
        <div className="flex flex-col gap-6" role="status" aria-busy="true" aria-label={t("loading")}>
            {[140, 320, 200].map((height, index) => (
                <div
                    key={height}
                    className={`grid gap-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] md:gap-8 ${index ? 'border-t pt-6' : ''}`}
                >
                    <div className="space-y-2">
                        <Skeleton className="h-5 w-32" />
                        <Skeleton className="h-4 w-48 max-w-full" />
                    </div>
                    <Skeleton className="w-full rounded-lg" style={{ height }} />
                </div>
            ))}
        </div>
    );
}

export function SettingsPageSkeleton() {
    const t = useTranslations("settings.page");
    const tTitle = useTranslations("settings");
    return (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 pt-6 pb-10 sm:px-6 lg:pt-10 [&>*]:![animation:none]" role="status" aria-busy="true" aria-label={t("loading")}>
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{tTitle("title")}</h1>
                    <p className="max-w-[60ch] text-sm text-muted-foreground">
                        {t("description")}
                    </p>
                </div>
                <div className="h-9 w-32 rounded-md border" />
            </header>

            <SettingsSkeleton />
        </div>
    );
}

export default function SettingsPage({ viewerId }) {
    const t = useTranslations("settings.page");
    const tTitle = useTranslations("settings");
    const tSections = useTranslations("settings.sections");
    const { status } = useSession();
    const isAuthed = !!viewerId || status === 'authenticated';
    const authStatus = isAuthed ? 'authenticated' : status;
    const queryClient = useQueryClient();

    const { data, isLoading, error, isError, refetch } = useQuery(userQueries.me(authStatus));

    const showLoading = (!isAuthed && status === 'loading') || (isAuthed && isLoading);

    const handleSaved = () => queryClient.invalidateQueries({ queryKey: userKeys.me() });
    const handlePhotoSaved = () => Promise.all([handleSaved(), queryClient.invalidateQueries({ queryKey: userKeys.avatars() })]);

    return (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 pt-6 pb-10 sm:px-6 lg:pt-10">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{tTitle("title")}</h1>
                    <p className="max-w-[60ch] text-sm text-muted-foreground">
                        {t("description")}
                    </p>
                </div>
                <Button asChild variant="outline" className="self-start sm:self-auto">
                    <Link href="/profile"><LuUser />{t("viewProfile")}</Link>
                </Button>
            </header>

            {showLoading ? (
                <SettingsSkeleton />
            ) : isError ? (
                <ErrorReload data={error} refetch={refetch} title={t("loadError")} />
            ) : !isAuthed ? (
                <Empty className="border border-dashed">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <LuUser aria-hidden="true" />
                        </EmptyMedia>
                        <EmptyTitle>
                            <h2 className="text-sm font-semibold">{t("signInTitle")}</h2>
                        </EmptyTitle>
                        <EmptyDescription>{t("signInDescription")}</EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                        <Button asChild size="sm">
                            <SignInLink>{t("signIn")}</SignInLink>
                        </Button>
                    </EmptyContent>
                </Empty>
            ) : (
                <div className="flex flex-col gap-6">
                    <SettingsSection
                        id="settings-photo"
                        title={tSections("photo.title")}
                        description={tSections("photo.description")}
                    >
                        <PhotoSection data={data} onSaved={handlePhotoSaved} />
                    </SettingsSection>

                    <SettingsSection
                        id="settings-personal"
                        title={tSections("personal.title")}
                        description={tSections("personal.description")}
                    >
                        {/* Keyed on the loaded record so drafts reset when fresh data arrives. */}
                        <PersonalSection key={data?.id || 'personal'} data={data} onSaved={handleSaved} />
                    </SettingsSection>

                    <SettingsSection
                        id="settings-account"
                        title={tSections("account.title")}
                        description={tSections("account.description")}
                    >
                        <AccountSection key={data?.id || 'account'} data={data} onSaved={handleSaved} />
                    </SettingsSection>

                    <SettingsSection
                        id="settings-preferences"
                        title={tSections("preferences.title")}
                        description={tSections("preferences.description")}
                    >
                        <PreferencesSection />
                    </SettingsSection>

                    <SettingsSection
                        id="settings-notifications"
                        title={tSections("notifications.title")}
                        description={tSections("notifications.description")}
                    >
                        <WebPushSection />
                    </SettingsSection>

                    <SettingsSection
                        id="settings-orders"
                        title={tSections("orders.title")}
                        description={tSections("orders.description")}
                    >
                        <ul className="divide-y">
                            {[
                                { key: "purchases", href: "/orders", Icon: LuReceipt },
                                { key: "points", href: "/orders?tab=points", Icon: LuCoins },
                            ].map(({ key, href, Icon }) => (
                                <li key={key}>
                                    <Link
                                        href={href}
                                        className="group flex items-center gap-3 px-4 py-3.5 outline-none transition-colors first:rounded-t-lg last:rounded-b-lg hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                                    >
                                        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-ink">
                                            <Icon className="size-4" aria-hidden="true" />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm font-medium text-foreground">{tSections(`orders.${key}.title`)}</span>
                                            <span className="block text-xs text-muted-foreground">{tSections(`orders.${key}.hint`)}</span>
                                        </span>
                                        <LuChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </SettingsSection>

                    <SettingsSection
                        id="settings-privacy"
                        title={tSections("privacy.title")}
                        description={tSections("privacy.description")}
                    >
                        <PrivacySection />
                    </SettingsSection>

                    <SettingsSection
                        id="settings-blocked"
                        title={tSections("blocked.title")}
                        description={tSections("blocked.description")}
                    >
                        <BlockedPeopleSection />
                    </SettingsSection>

                    <SettingsSection
                        id="settings-signin"
                        title={tSections("signIn.title")}
                        description={tSections("signIn.description")}
                    >
                        <SignInMethodsSection />
                    </SettingsSection>

                    <SettingsSection
                        id="settings-sessions"
                        title={tSections("sessions.title")}
                        description={tSections("sessions.description")}
                    >
                        <SessionsSection />
                    </SettingsSection>

                    <SettingsSection
                        id="settings-delete"
                        title={tSections("delete.title")}
                        description={tSections("delete.description")}
                    >
                        <DeleteAccountSection />
                    </SettingsSection>
                </div>
            )}
        </div>
    );
}
