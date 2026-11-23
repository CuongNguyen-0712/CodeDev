import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { cleanupSession, leaveSignedOut, LANDING_PATH } from "@/lib/authNavigation";
import { logoutState, startLogout, measureLogout } from "@/lib/logoutState";

import { authClient } from "@/clients/auth.client";

import { announceLoggedOut, interruptRefresh } from "@/lib/authRefresh";

export function useLogin() {
    return useMutation({
        mutationFn: async (data) => {
            const res = await authClient.login(data);
            return res ? { ok: Boolean(res.ok), status: res.status, error: res.error, url: res.url } : null;
        },
    });
}

// A confirmed logout response already expires both HttpOnly cookies.
export function useLogOut(target = LANDING_PATH) {
    const queryClient = useQueryClient();
    const { data: session } = useSession();
    const sessionId = session?.user?.sessionId;
    return useMutation({
        networkMode: "always",
        mutationFn: () => startLogout(sessionId, async operation => {
            if (!sessionId) {
                window.location.reload();
                return;
            }
            interruptRefresh(sessionId);
            void queryClient.cancelQueries({ predicate: ({ queryKey: [group, view] }) =>
                !((group === "course" && ["list", "filters"].includes(view)) ||
                    (["blog", "roadmap"].includes(group) && view === "list"))
            });
            const revoke = async () => {
                if (logoutState() !== operation) return;
                const result = await authClient.logout(sessionId);
                if (result?.success !== true) throw new Error("Unconfirmed logout");
            };
            try {
                if (navigator.locks?.request) await navigator.locks.request("cd-auth-refresh", revoke);
                else await revoke();
            } catch (error) {
                if (error.response?.data?.code === "SESSION_CHANGED") {
                    window.location.reload();
                    return;
                }
                throw error;
            }
            if (logoutState() !== operation) return;
            measureLogout("confirmed");
            announceLoggedOut(sessionId);
            const identity = { sessionId, userId: session?.user?.id };
            if (typeof target === "function") {
                await cleanupSession(queryClient, identity);
                if (logoutState() === operation) {
                    try { await target(); }
                    catch { leaveSignedOut(queryClient, { ...identity, target: "/auth" }); }
                }
            } else {
                leaveSignedOut(queryClient, { ...identity, target });
            }
        }),
    });
}
