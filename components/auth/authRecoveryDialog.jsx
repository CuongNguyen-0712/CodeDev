"use client";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { recoveryState, retryRecovery, subscribeRecovery } from "@/lib/authRecovery";

export function AuthRecoveryDialog() {
    const state = useSyncExternalStore(subscribeRecovery, recoveryState, () => null);
    const dialog = useRef(null);
    const t = useTranslations("shell.authRecovery");
    useLayoutEffect(() => {
        if (state && !dialog.current.open) dialog.current.showModal();
        if (!state && dialog.current.open) dialog.current.close();
    }, [state]);
    useEffect(() => {
        window.addEventListener("online", retryRecovery);
        return () => window.removeEventListener("online", retryRecovery);
    }, []);
    return (
        <dialog ref={dialog} aria-label={t("checking")} onCancel={(event) => event.preventDefault()}
            className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-background text-foreground backdrop:bg-background">
            {state && <div className="flex h-full flex-col items-center justify-center gap-4">
                <p role="status">{t(state)}</p>
                {state !== "checking" && <button className="underline" onClick={retryRecovery}>{t("retry")}</button>}
            </div>}
        </dialog>
    );
}
