'use client'

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { loadStripe } from "@stripe/stripe-js/pure"; // not the main entry: that one injects Stripe.js as an import side effect
import { CardCvcElement, CardExpiryElement, CardNumberElement, Elements, useElements, useStripe } from "@stripe/react-stripe-js";

import { errorCode } from "@/clients/premium.client";
import { courseKeys } from "@/keys/course.keys";
import { newIdempotencyKey, useCheckout } from "@/mutations/premium.mutation";
import { useTheme } from "@/contexts/themeContext";

import { Button } from "@/components/shadcn/button";

import { LuInfo, LuLoaderCircle, LuLock } from "react-icons/lu";

import { useCommerceFormat } from "../useCommerceFormat";

// One load per key and page view; a failed load is forgotten so remounting the panel can try again.
const loads = new Map();
function getStripe() {
    const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    if (!key) return null;
    if (!loads.has(key)) {
        loads.set(key, loadStripe(key).catch((err) => {
            loads.delete(key);
            throw err;
        }));
    }
    return loads.get(key);
}

const FIELDS = [
    { name: 'number', label: 'cardNumber', Element: CardNumberElement },
    { name: 'expiry', label: 'cardExpiry', Element: CardExpiryElement },
    { name: 'cvc', label: 'cardCvc', Element: CardCvcElement },
];

// Stripe's iframes cannot read CSS variables: hand them the resolved colours of the active theme.
function resolveTokens() {
    const css = getComputedStyle(document.documentElement);
    const get = (name) => css.getPropertyValue(name).trim();
    const tokens = {
        text: get('--foreground'), muted: get('--muted-foreground'), danger: get('--destructive'), primary: get('--primary'),
        background: get('--card'), border: get('--input'), radius: get('--radius'), font: get('--font-body'),
    };
    return Object.fromEntries(Object.entries(tokens).filter(([, v]) => v));
}

function stripeStyling(tokens) {
    const { text, muted, danger, primary, background, border, radius, font } = tokens;
    const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v));
    return {
        appearance: {
            variables: defined({ colorPrimary: primary, colorBackground: background, colorText: text, colorTextSecondary: muted, colorDanger: danger, borderRadius: radius, fontFamily: font }),
            rules: { '.Input': defined({ border: border && `1px solid ${border}` }) },
        },
        // The split card fields take `style` rather than `appearance`.
        style: {
            base: defined({ color: text, fontFamily: font, fontSize: '16px', '::placeholder': muted && { color: muted } }),
            invalid: defined({ color: danger }),
        },
    };
}

function CardForm({ courseId, money, onProblem, style }) {
    const router = useRouter();
    const t = useTranslations("commerce.checkout");
    const tp = useTranslations("commerce.purchase");
    const { money: formatMoney } = useCommerceFormat();
    const stripe = useStripe();
    const elements = useElements();
    const checkout = useCheckout();
    const queryClient = useQueryClient();

    const [complete, setComplete] = useState({ number: false, expiry: false, cvc: false });
    const [pending, setPending] = useState(false);
    const idempotencyKey = useRef(null); // kept across card errors so a retry reuses the PaymentIntent
    const busy = useRef(false); // a double click lands before the pending state renders

    const pay = async () => {
        if (busy.current || !stripe || !elements) return;
        busy.current = true;
        setPending(true);
        idempotencyKey.current ??= newIdempotencyKey();
        let leaving = false; // after a push the button stays pending until the page changes
        const open = (orderId) => { leaving = true; router.push(`/orders/${orderId}`); };
        try {
            const res = await checkout.mutateAsync({ courseId, idempotencyKey: idempotencyKey.current, method: 'card' });
            onProblem(null);
            if (res.kind === 'order' || res.kind === 'redirect') return open(res.orderId);
            if (Number(res.amountMinor) !== Number(money.amountMinor) || res.currency !== money.currency) {
                idempotencyKey.current = null; // the offer changed: the next attempt is a new intent at the new price
                queryClient.invalidateQueries({ queryKey: courseKeys.details(courseId) });
                return onProblem({ code: 'OFFER_UNAVAILABLE', title: tp("priceChangedTitle"), message: t("priceChangedMessage") });
            }
            const { error, paymentIntent } = await stripe.confirmCardPayment(res.clientSecret, {
                payment_method: { card: elements.getElement(CardNumberElement) },
            });
            if (['succeeded', 'processing'].includes(paymentIntent?.status)) return open(res.orderId);
            // Never log `error`: it can carry card metadata.
            onProblem({ code: 'CARD_DECLINED', title: t("cardFailedTitle"), message: error?.message || t("cardFailedMessage") }, pay);
        } catch (err) {
            const code = errorCode(err);
            if (['IDEMPOTENCY_CONFLICT', 'PROVIDER_UNAVAILABLE', 'ORDER_CHANGED'].includes(code)) idempotencyKey.current = null;
            if (code === 'ORDER_CHANGED') queryClient.invalidateQueries({ queryKey: courseKeys.details(courseId) }); // the shown price is stale
            onProblem(err, pay);
        } finally {
            if (!leaving) {
                busy.current = false;
                setPending(false);
            }
        }
    };

    const amount = formatMoney(money.amountMinor, money.currency);
    return (
        <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
                {FIELDS.map(({ name, label, Element }, i) => (
                    <div key={name} className={i === 0 ? "flex flex-col gap-1.5 sm:col-span-2" : "flex flex-col gap-1.5"}>
                        <label htmlFor={`card-${name}`} className="text-sm font-medium">{t(label)}</label>
                        <div className="rounded-md border border-input bg-transparent px-3 py-2.5 focus-within:ring-2 focus-within:ring-ring">
                            <Element
                                id={`card-${name}`}
                                options={{ style, ...(name === 'number' && { showIcon: true }) }}
                                onChange={(e) => setComplete((c) => ({ ...c, [name]: e.complete }))}
                            />
                        </div>
                    </div>
                ))}
            </div>
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <LuLock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{t("cardNote")}</span>
            </p>
            <Button type="button" onClick={pay} disabled={pending || !stripe || !Object.values(complete).every(Boolean)} aria-busy={pending} className="w-full">
                {pending && <LuLoaderCircle className="animate-spin" aria-hidden="true" />}
                {pending ? t("paying") : t("payAmount", { amount })}
            </Button>
        </div>
    );
}

/**
 * Card number, expiry and CVC live only in Stripe's iframes. Stripe.js loads when this panel mounts; the order and
 * PaymentIntent are created only by the pay button. `onProblem(error, retry)` reports a failure; `onProblem(null)` clears it.
 */
export function CardPanel({ courseId, money, onProblem }) {
    const t = useTranslations("commerce.checkout");
    const locale = useLocale();
    const { theme } = useTheme();
    const [stripe, setStripe] = useState(() => ({ promise: null, failed: !getStripe() }));
    const [tokens, setTokens] = useState({});

    useEffect(() => {
        const promise = getStripe();
        if (!promise) return;
        let live = true;
        promise.then(() => live && setStripe({ promise, failed: false }), () => live && setStripe({ promise: null, failed: true }));
        return () => { live = false; };
    }, []);

    // Read after commit: the theme class is on <html> by then, and the DOM is the only source of the resolved values.
    useEffect(() => setTokens(resolveTokens()), [theme]); // eslint-disable-line react-hooks/set-state-in-effect
    const styling = useMemo(() => stripeStyling(tokens), [tokens]);

    if (stripe.failed) {
        return (
            <p role="note" className="flex items-start gap-2 text-sm text-muted-foreground">
                <LuInfo className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{t("cardUnavailable")}</span>
            </p>
        );
    }
    if (!stripe.promise) return <LuLoaderCircle role="status" aria-label={t("loadingCheckout")} className="size-5 animate-spin text-muted-foreground" />;

    return (
        <Elements stripe={stripe.promise} options={{ locale, appearance: styling.appearance }}>
            <CardForm courseId={courseId} money={money} onProblem={onProblem} style={styling.style} />
        </Elements>
    );
}

export default CardPanel;
