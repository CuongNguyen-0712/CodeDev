import { useState } from "react"
import { useTranslations } from "next-intl"

import { useQueryClient } from "@tanstack/react-query"
import { loginReturnPath } from "@/lib/verifyLock"
import { enterSignedIn } from "@/lib/authNavigation"
import { useSignUp } from "@/mutations/user.mutation"
import { SignUpSchema, SignUpStep1Schema, SignUpStep2Schema } from "@/lib/definition"
import { validate } from "@/lib/validate"
import { translateIssue } from "@/lib/localization/translateIssue"
import { useApp } from "@/contexts/appContext"
import { authClient } from "@/clients/auth.client"
import { cn, maskEmail } from "@/lib/utils"

import AuthAlert from "./authAlert"
import { InputGroup } from "../ui/input"

import { Button } from "@/components/shadcn/button"
import { FieldGroup } from "@/components/shadcn/field"
import { Spinner } from "@/components/shadcn/spinner"

import {
    LuArrowLeft,
    LuArrowRight,
    LuAtSign,
    LuCheck,
    LuKeyRound,
    LuLock,
    LuUser,
    LuUserPlus,
} from "react-icons/lu"
import { SiGithub, SiGoogle } from "react-icons/si"

const STEPS = ["stepDetails", "stepAccount"]
const PROVIDER_LABEL = { github: "GitHub", google: "Google" }

export default function Signup({ active, changeForm, onSignedUp }) {
    const t = useTranslations("auth")
    const tRoot = useTranslations()
    const tc = useTranslations("common")
    // Field issues are zod arrays (validation.* keys) or one plain string set after a server reply.
    const issues = (value) => Array.isArray(value) ? value.map((message) => translateIssue(tRoot, message)) : value
    const [step, setStep] = useState(0)

    const { showAlert: alert } = useApp()
    // After sign-in: full page load to the requested page (guest caches and prefetched redirects dropped).
    const queryClient = useQueryClient()

    const signUpMutation = useSignUp()

    const defaultState = {
        surname: '',
        name: '',
        email: '',
        username: '',
        password: '',
        re_password: '',
    }
    const [formData, setFormData] = useState(defaultState)

    const [validation, setValidation] = useState({})
    const [isPending, setIsPending] = useState(null)
    const [serverError, setServerError] = useState(null)

    const isBusy = signUpMutation.isPending || !!isPending

    const validateStep1 = () => {
        const { errors } = validate(SignUpStep1Schema, {
            surname: formData.surname,
            name: formData.name,
            email: formData.email,
        })

        if (errors && Object.keys(errors).length > 0) {
            setValidation(prev => ({ ...prev, ...errors }))
            return false
        }

        return true
    }

    const handleNextStep = () => {
        if (!validateStep1()) return
        setServerError(null)
        setStep(1)
    }

    const handlePrevStep = () => {
        setServerError(null)
        setStep(0)
    }

    const handleSubmit = (e) => {
        e.preventDefault()

        if (isBusy) return

        const { success, errors } = validate(SignUpSchema, formData)

        if (!success) {
            setValidation(errors)

            // If step 1 fields have errors, auto switch back to step 0
            if (errors?.surname || errors?.name || errors?.email) {
                setStep(0)
            }
            return
        }

        setValidation({})
        setServerError(null)

        signUpMutation.mutate(formData, {
            onSuccess: (response) => {
                alert(201, response?.data?.verificationSent
                    ? t("signup.created", { email: maskEmail(formData.email) })
                    : t("signup.createdNoMail"))
                onSignedUp?.(formData.username)
                setFormData(defaultState)
                setStep(0)
                changeForm()
            },

            onError: (error) => {
                const status = error.status || error.response?.status || 500
                const rawMessage = String(error.message || error.response?.data?.message || error.response?.data?.error || "")

                // Smart error mapping: if email is already registered
                if (rawMessage.toLowerCase().includes("email") || status === 409) {
                    setStep(0)
                    setValidation(prev => ({ ...prev, email: t("signup.emailTaken") }))
                    setServerError({
                        message: t("signup.emailExists"),
                        actionLabel: t("signup.signInInstead"),
                        onAction: changeForm,
                    })
                    return
                }

                // If username is taken
                if (rawMessage.toLowerCase().includes("username")) {
                    setStep(1)
                    setValidation(prev => ({ ...prev, username: t("signup.usernameTaken") }))
                    setServerError(t("signup.usernameTakenAlert"))
                    return
                }

                // General error formatting
                if (status === 429) {
                    setServerError(t("signup.tooMany"))
                    return
                }

                setServerError(rawMessage || t("signup.failed"))
            }
        })
    }

    const handleValidation = (e) => {
        const { name, value } = e.target
        if (!value && !formData[name]) return

        const nextUpdate = {
            ...formData,
            [name]: value
        }

        // Validate against appropriate step schema
        const schema = step === 0 ? SignUpStep1Schema : SignUpStep2Schema
        const { errors } = validate(schema, nextUpdate)

        setValidation((prev) => {
            const { [name]: removed, ...rest } = prev || {}
            return errors?.[name] ? { ...prev, [name]: errors[name] } : rest
        })
    }

    const handleChange = (e) => {
        const { name, value, type, checked } = e.target
        setFormData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }))

        if (validation?.[name]) {
            setValidation((prev) => {
                const { [name]: removed, ...rest } = prev || {}
                return rest
            })
        }
        if (serverError) {
            setServerError(null)
        }
    }

    const handleClearInput = (name) => {
        setFormData((prev) => ({ ...prev, [name]: '' }))
        setValidation((prev) => {
            const { [name]: removed, ...rest } = prev || {}
            return rest
        })
        if (serverError) {
            setServerError(null)
        }
    }

    const handleCallback = async (value) => {
        setIsPending(value)
        setServerError(null)

        try {
            const response = await authClient.loginWithProvider(value, loginReturnPath(window.location))

            // The browser is already on its way to the provider.
            if (response?.redirecting) return

            if (!response?.ok) {
                setServerError(response?.error || t("providerSignInFailed", { provider: PROVIDER_LABEL[value] }))
                return
            }

            alert(200, t("signedInRedirecting"))
            enterSignedIn(queryClient, loginReturnPath(window.location))
        } catch (error) {
            setServerError(error?.message || t("providerSignInFailed", { provider: PROVIDER_LABEL[value] }))
        } finally {
            setIsPending(null)
        }
    }

    const isStep1Complete = formData.surname && formData.name && formData.email && !validation.surname && !validation.name && !validation.email

    // Both forms stay mounted inside the tabs so their state and pending
    // mutations survive a tab switch; only the active one renders fields,
    // which keeps the shared input ids (username, password) unique.
    if (!active) return null

    return (
        <form
            className="flex flex-col gap-6"
            onSubmit={handleSubmit}
            noValidate
            aria-label={t("signup.formLabel")}
        >
            <ol className="grid list-none grid-cols-2 gap-3" aria-label={t("signup.progressLabel")}>
                {STEPS.map((label, index) => {
                    const isCurrent = step === index
                    const isDone = step > index

                    return (
                        <li key={label}>
                            <button
                                type="button"
                                className="group flex min-h-8 w-full flex-col gap-2 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-progress"
                                aria-current={isCurrent ? "step" : undefined}
                                disabled={isBusy}
                                onClick={() => {
                                    if (index === 0) setStep(0)
                                    else if (validateStep1()) setStep(1)
                                }}
                            >
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "h-1 w-full rounded-full transition-colors",
                                        isCurrent || isDone ? "bg-primary" : "bg-muted group-hover:bg-border"
                                    )}
                                />
                                <span className="flex items-center gap-1.5 text-xs">
                                    {isDone ? (
                                        <LuCheck className="size-3.5 text-primary-ink" aria-hidden="true" />
                                    ) : (
                                        <span className={cn("tabular", isCurrent ? "text-foreground" : "text-muted-foreground")}>
                                            {index + 1}.
                                        </span>
                                    )}
                                    <span className={cn("font-medium", isCurrent ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}>
                                        {t(`signup.${label}`)}
                                    </span>
                                    {isDone && <span className="sr-only">{t("signup.completed")}</span>}
                                </span>
                            </button>
                        </li>
                    )
                })}
            </ol>

            {step === 0 ? (
                <FieldGroup className="gap-2.5">
                    <div className="grid gap-3 sm:grid-cols-2">
                        <InputGroup
                            name="surname"
                            label={t("surnameLabel")}
                            type="text"
                            value={formData.surname}
                            onChange={handleChange}
                            onBlur={handleValidation}
                            error={issues(validation?.surname)}
                            reset={(name) => handleClearInput(name)}
                            disabled={isBusy}
                            autoComplete="family-name"
                        />
                        <InputGroup
                            name="name"
                            label={t("givenNameLabel")}
                            type="text"
                            value={formData.name}
                            onChange={handleChange}
                            onBlur={handleValidation}
                            error={issues(validation?.name)}
                            reset={(name) => handleClearInput(name)}
                            disabled={isBusy}
                            autoComplete="given-name"
                        />
                    </div>
                    <InputGroup
                        name="email"
                        label={t("emailLabel")}
                        type="email"
                        value={formData.email}
                        onChange={handleChange}
                        onBlur={handleValidation}
                        error={issues(validation?.email)}
                        icon={<LuAtSign />}
                        reset={(name) => handleClearInput(name)}
                        disabled={isBusy}
                        autoComplete="email"
                        inputMode="email"
                    />
                </FieldGroup>
            ) : (
                <FieldGroup className="gap-2.5">
                    <InputGroup
                        name="username"
                        label={t("usernameLabel")}
                        type="text"
                        value={formData.username}
                        onChange={handleChange}
                        onBlur={handleValidation}
                        error={issues(validation?.username)}
                        icon={<LuUser />}
                        reset={(name) => handleClearInput(name)}
                        disabled={isBusy}
                        autoComplete="username"
                    />
                    <InputGroup
                        name="password"
                        label={t("passwordLabel")}
                        type="password"
                        value={formData.password}
                        onChange={handleChange}
                        onBlur={handleValidation}
                        error={issues(validation?.password)}
                        icon={<LuKeyRound />}
                        reset={(name) => handleClearInput(name)}
                        disabled={isBusy}
                        isPassword={true}
                        autoComplete="new-password"
                        description={t("signup.passwordHint")}
                    />
                    <InputGroup
                        name="re_password"
                        label={t("confirmPasswordLabel")}
                        type="password"
                        value={formData.re_password}
                        onChange={handleChange}
                        onBlur={handleValidation}
                        error={issues(validation?.re_password)}
                        icon={<LuLock />}
                        reset={(name) => handleClearInput(name)}
                        disabled={isBusy}
                        isPassword={true}
                        autoComplete="new-password"
                    />
                </FieldGroup>
            )}

            <div className="flex flex-col gap-3">
                <AuthAlert error={serverError} onDismiss={() => setServerError(null)} />

                {step === 0 ? (
                    <Button
                        type="button"
                        size="lg"
                        className="w-full"
                        onClick={handleNextStep}
                        disabled={isBusy}
                    >
                        {tc("continue")}
                        <LuArrowRight />
                    </Button>
                ) : (
                    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
                        <Button
                            type="button"
                            size="lg"
                            variant="outline"
                            onClick={handlePrevStep}
                            disabled={isBusy}
                        >
                            <LuArrowLeft />
                            {tc("back")}
                        </Button>
                        <Button type="submit" size="lg" disabled={isBusy}>
                            {signUpMutation.isPending ? <Spinner /> : <LuUserPlus />}
                            {signUpMutation.isPending ? t("signup.submitting") : t("createAccount")}
                        </Button>
                    </div>
                )}
            </div>

            <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" aria-hidden="true" />
                <span>{t("signup.orSignUp")}</span>
                <span className="h-px flex-1 bg-border" aria-hidden="true" />
            </div>

            <div className="grid grid-cols-2 gap-2">
                <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleCallback('github')}
                    disabled={isBusy}
                    aria-label={t("signup.signUpWith", { provider: "GitHub" })}
                >
                    {isPending === 'github' ? <Spinner /> : <SiGithub aria-hidden="true" />}
                    {/* i18n-ignore: brand */}GitHub
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleCallback('google')}
                    disabled={isBusy}
                    aria-label={t("signup.signUpWith", { provider: "Google" })}
                >
                    {isPending === 'google' ? <Spinner /> : <SiGoogle aria-hidden="true" />}
                    {/* i18n-ignore: brand */}Google
                </Button>
            </div>

            <p className="text-center text-sm text-muted-foreground">
                {t("signup.haveAccount")}{" "}
                <Button type="button" variant="link" className="h-auto p-0" onClick={changeForm}>
                    {t("signIn")}
                </Button>
            </p>
        </form>
    )
}
