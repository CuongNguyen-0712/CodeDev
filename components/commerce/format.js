import { errorCode } from "@/clients/premium.client";
import { userMessage } from "@/lib/userMessage";
import en from "@/messages/en/commerce.json";

// Display helpers shared by the commerce components. Callers pass the active locale (see
// useCommerceFormat); the default stays fixed so server and browser render the same text.
const LOCALE = "en-US";
const ZERO_DECIMAL_CURRENCIES = new Set(["VND", "JPY", "KRW"]);

/** Money is stored in minor units; VND/JPY/KRW have no decimals. */
export function formatMoney(amountMinor, currency = "VND", locale = LOCALE) {
    const amount = Number(amountMinor);
    if (!Number.isFinite(amount)) return "";
    const code = String(currency || "VND").toUpperCase();
    const exp = ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : 2;
    try {
        return new Intl.NumberFormat(locale, {
            style: "currency",
            currency: code,
            minimumFractionDigits: exp,
            maximumFractionDigits: exp,
        }).format(amount / 10 ** exp);
    } catch {
        return `${(amount / 10 ** exp).toLocaleString(locale)} ${code}`;
    }
}

export function formatPoints(points) {
    const value = Number(points);
    return `${(Number.isFinite(value) ? value : 0).toLocaleString(LOCALE)} pts`;
}

export function formatDate(value, { time = false, locale = LOCALE } = {}) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
        ...(time ? { hour: "2-digit", minute: "2-digit" } : {}),
    });
}

export function humanize(value) {
    if (!value) return "";
    const text = String(value).replace(/[_-]+/g, " ").trim();
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Offers of a course details response or a list item, in one shape. */
export function offersOf(course) {
    if (!course) return { money: null, points: null };
    if (course.offers) {
        const money = course.offers.money && Number.isFinite(Number(course.offers.money.amountMinor))
            ? course.offers.money
            : null;
        const pointsAmount = course.offers.points ? Number(course.offers.points.amount) : NaN;
        return { money, points: Number.isFinite(pointsAmount) && pointsAmount > 0 ? pointsAmount : null };
    }
    const money = course.money_price && Number.isFinite(Number(course.money_price.amountMinor))
        ? course.money_price
        : null;
    const points = Number(course.points_price);
    return { money, points: Number.isFinite(points) && points > 0 ? points : null };
}

export function isPremium(course) {
    return course?.access_model === "premium";
}

// Status is always shown with a text label (commerce.status.<key>); the tint only reinforces it.
export const ORDER_STATUS = {
    pending: { variant: "warning" },
    completed: { variant: "success" },
    failed: { variant: "destructive" },
    cancelled: { variant: "muted" },
    expired: { variant: "muted" },
    refunded: { variant: "info" },
};

export const ORDER_METHODS = ["points", "gateway"];

const ERROR_CODES = [
    "INSUFFICIENT_POINTS", "ALREADY_OWNED", "COURSE_UNAVAILABLE", "OFFER_UNAVAILABLE",
    "IDEMPOTENCY_CONFLICT", "PAYMENTS_DISABLED", "PROVIDER_UNAVAILABLE", "COURSE_ACCESS_REQUIRED",
];

// Callers outside this folder pass no translator and keep getting the English text.
const english = (key) => en.errors[key];

/**
 * User-facing message for a failed commerce call, chosen by the server's error code.
 * `t` is the commerce translator (useCommerceFormat().errorMessage binds it).
 */
export function commerceErrorMessage(error, fallback, t) {
    const text = t ? (key) => t(`errors.${key}`) : english;
    const code = errorCode(error);
    if (code && ERROR_CODES.includes(code)) return text(code);
    if (error?.status === 429) return text("tooManyRequests");
    return userMessage(error, fallback ?? text("generic"));
}

/** Only same-origin paths or http(s) provider URLs are followed. */
export function isSafeCheckoutUrl(url) {
    if (typeof url !== "string" || !url) return false;
    if (url.startsWith("/")) return !url.startsWith("//");
    try {
        const parsed = new URL(url);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
        return false;
    }
}
