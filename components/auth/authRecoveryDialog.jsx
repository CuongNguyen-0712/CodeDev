"use client";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { LuRotateCw } from "react-icons/lu";
import { recoveryState, retryRecovery, subscribeRecovery } from "@/lib/authRecovery";
import { StatusMark } from "@/components/auth/statusMark";
import { Button } from "@/components/shadcn/button";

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
            {state && <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
                <StatusMark size="lg" spinning={state === "checking"} />
                <p role="status" className="text-sm font-medium text-pretty">{t(state)}</p>
                {state !== "checking" && (
                    <Button type="button" onClick={retryRecovery}>
                        <LuRotateCw aria-hidden="true" />{t("retry")}
                    </Button>
                )}
            </div>}
        </dialog>
    );
}
