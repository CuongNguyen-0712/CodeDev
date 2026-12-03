"use client";
import { useContext, useId, useLayoutEffect, useSyncExternalStore } from "react";
import { LuRotateCw } from "react-icons/lu";
import { StatusMark } from "@/components/auth/statusMark";
import { Button } from "@/components/shadcn/button";
import { SessionContext } from "next-auth/react";
import { useTranslations } from "next-intl";
import { measureLogout, logoutState, subscribeLogout, retryLogout } from "@/lib/logoutState";

export const useLogoutState = () => useSyncExternalStore(subscribeLogout, logoutState, () => null);

const guest = { data: null, status: "unauthenticated", update: async () => null };

// Keep public content mounted while its account-specific controls switch to guest state.
export function LogoutViewer({ children }) {
    const session = useContext(SessionContext);
    const logout = useLogoutState();
    return <SessionContext.Provider value={logout ? guest : session}>{children}</SessionContext.Provider>;
}

export function LogoutStatus({ centered = false } = {}) {
    const state = useLogoutState();
    const descriptionId = useId();
    const t = useTranslations("shell");
    useLayoutEffect(() => {
        if (state?.phase === "pending") measureLogout("ui");
    }, [state]);
    if (!state) return null;
    const failed = state.phase === "unconfirmed";
    const label = t(failed ? "authRecovery.logout" : "navbar.menu.signingOut");
    return (
        <div className={centered ? "grid min-h-0 w-full flex-1 place-items-center p-6" : "inline-flex items-center"}>
            <div className={centered ? "flex flex-col items-center gap-4 text-center" : "inline-flex items-center"}>
                {(centered || !failed) && (
                    <StatusMark size={centered ? "lg" : "sm"} spinning={!failed} />
                )}
                <span id={descriptionId} role="status" className={centered && failed ? "text-sm font-medium text-foreground" : "sr-only"}>{label}</span>
                {failed && (
                    <Button type="button" variant={centered ? "default" : "outline"} size={centered ? "default" : "sm"}
                        aria-describedby={descriptionId} onClick={retryLogout}>
                        <LuRotateCw aria-hidden="true" />{t(centered ? "authRecovery.retry" : "authRecovery.retrySignOut")}
                    </Button>
                )}
            </div>
        </div>
    );
}
