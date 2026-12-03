import { z } from "zod";

// local@domain.tld with any TLD (.com, .edu.vn, ...), at most 254 characters (RFC 5321). Domain
// labels exclude "." so the pattern cannot backtrack: the old `[^\s@]+\.[^\s@]+` was quadratic
// (a 1 MB signup email froze the event loop). `<` and `>` are refused so `x<attacker@evil.com>` cannot pass.
export const EMAIL_PATTERN = /^(?=.{3,254}$)[^\s@<>]+@[^\s@.<>]+(?:\.[^\s@.<>]+)+$/;

// bcrypt reads only the first 72 bytes of a password: refuse longer ones where a password is set (sign-up, account link); sign-in accepts them, see passwordSchema.
export const PASSWORD_MAX_BYTES = 72;
export const passwordTooLong = (password) => new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES;

// Messages are `validation.*` dictionary keys: forms show them through translateIssue(), and the
// signup API returns them as-is for the client to translate.
// identity.users.username is varchar(255).
const usernameField = z.string().trim().min(1, "validation.usernameRequired").max(255, "validation.usernameMax");

// Erased accounts become `deleted_<random>` with an email on the reserved .invalid TLD (RFC 2606, accountPurgeDb.anonymizeUser):
// a new account or email change may take neither, so nobody can squat a tombstone name.
export const isReservedUsername = (value) => /^deleted_/i.test(String(value ?? "").trim());
export const isReservedEmail = (value) => /@(?:[^@]*\.)?invalid$/i.test(String(value ?? "").trim());
const newUsernameField = usernameField.refine((value) => !isReservedUsername(value), "validation.usernameReserved");

// `capped`: the 72-byte limit applies where a password is set. Sign-in skips it: accounts created
// before the cap may have a longer password, and bcrypt still checks its first 72 bytes.
const passwordSchema = ({ capped }) => z.string().superRefine((val, ctx) => {
    if (!val || val.trim().length === 0) {
        ctx.addIssue({
            message: "validation.passwordRequired", // i18n-ignore: validation key
        });
        return;
    }

    if (val.length < 8) {
        ctx.addIssue({
            message: "validation.passwordMin", // i18n-ignore: validation key
        });
    }

    if (capped && passwordTooLong(val)) {
        ctx.addIssue({
            message: "validation.passwordMax", // i18n-ignore: validation key
        });
    }
});

const passwordField = passwordSchema({ capped: true });

export const SignInSchema = z.object({
    username: usernameField,
    password: passwordSchema({ capped: false }),
});

export const SignUpStep1Schema = z.object({
    surname: z.string().trim().min(1, "validation.surnameRequired"),
    name: z.string().trim().min(1, "validation.nameRequired"),

    email: z.string().superRefine((val, ctx) => {
        if (!val || val.trim().length === 0) {
            ctx.addIssue({
                message: "validation.emailRequired", // i18n-ignore: validation key
            });
            return;
        }

        if (!EMAIL_PATTERN.test(val.trim())) {
            ctx.addIssue({
                message: "validation.emailInvalid", // i18n-ignore: validation key
            });
            return;
        }

        if (isReservedEmail(val)) {
            ctx.addIssue({
                message: "validation.emailReserved", // i18n-ignore: validation key
            });
        }
    }),
});

export const SignUpStep2Schema = z.object({
    username: newUsernameField,

    password: passwordField,

    re_password: z.string()
}).superRefine((data, ctx) => {
    if (!data.re_password || data.re_password.trim().length === 0) {
        ctx.addIssue({
            path: ["re_password"],
            message: "validation.confirmPasswordRequired", // i18n-ignore: validation key
        });
        return;
    }

    if (data.re_password !== data.password) {
        ctx.addIssue({
            path: ["re_password"],
            message: "validation.confirmPasswordMismatch", // i18n-ignore: validation key
        });
    }
});

export const SignUpSchema = z.object({
    surname: z.string().trim().min(1, "validation.surnameRequired"),
    name: z.string().trim().min(1, "validation.nameRequired"),

    email: z.string().superRefine((val, ctx) => {
        if (!val || val.trim().length === 0) {
            ctx.addIssue({
                message: "validation.emailRequired", // i18n-ignore: validation key
            });
            return;
        }

        if (!EMAIL_PATTERN.test(val.trim())) {
            ctx.addIssue({
                message: "validation.emailInvalid", // i18n-ignore: validation key
            });
            return;
        }

        if (isReservedEmail(val)) {
            ctx.addIssue({
                message: "validation.emailReserved", // i18n-ignore: validation key
            });
        }
    }),

    username: newUsernameField,

    password: passwordField,

    re_password: z.string()
}).superRefine((data, ctx) => {
    if (!data.re_password || data.re_password.trim().length === 0) {
        ctx.addIssue({
            path: ["re_password"],
            message: "validation.confirmPasswordRequired", // i18n-ignore: validation key
        });
        return;
    }

    if (data.re_password !== data.password) {
        ctx.addIssue({
            path: ["re_password"],
            message: "validation.confirmPasswordMismatch", // i18n-ignore: validation key
        });
    }
});

export const CreateTeamSchema = z.object({
    name: z
        .string()
        .trim()
        .min(1, "validation.nameRequired"),

    size: z
        .string()
        .trim()
}).superRefine((data, ctx) => {
    const value = data.size;

    if (value === 0 || !value) {
        ctx.addIssue({
            path: ["size"],
            message: "validation.teamSizeRequired", // i18n-ignore: validation key
        });
        return;
    }

    if (!/^\d+$/.test(value)) {
        ctx.addIssue({
            path: ["size"],
            message: "validation.teamSizeNumeric" // i18n-ignore: validation key
        });
        return;
    }

    const number = Number(value);

    if (number < 2 || number > 5) {
        ctx.addIssue({
            path: ["size"],
            message: "validation.teamSizeRange" // i18n-ignore: validation key
        });
    }
});
export const UpdateInfoSchema = z.object({
    surname: z.string().trim().min(1, "validation.surnameRequired"),
    name: z.string().trim().min(1, "validation.nameRequired"),

    email: z.string().superRefine((val, ctx) => {
        if (!val || val.trim().length === 0) {
            ctx.addIssue({
                message: "validation.emailRequired", // i18n-ignore: validation key
            });
            return;
        }

        if (!EMAIL_PATTERN.test(val.trim())) {
            ctx.addIssue({
                message: "validation.emailInvalid", // i18n-ignore: validation key
            });
            return;
        }

        if (isReservedEmail(val)) {
            ctx.addIssue({
                message: "validation.emailReserved", // i18n-ignore: validation key
            });
        }
    }),

    phone: z.string().superRefine((val, ctx) => {
        if (!val || val.trim().length === 0) {
            ctx.addIssue({
                message: "validation.phoneRequired", // i18n-ignore: validation key
            });
            return;
        }

        if (val.length !== 10) {
            ctx.addIssue({
                message: "validation.phoneLength", // i18n-ignore: validation key
            });
            return;
        }

        if (!val.match(/^\d+$/)) {
            ctx.addIssue({
                message: "validation.phoneNumeric", // i18n-ignore: validation key
            });
            return;
        }
    }),
});

export const FeedbackSchema = z.object({
    title: z.string().trim().min(1, "validation.titleRequired"),
    feedback: z.string().trim().min(1, "validation.feedbackRequired"),
});