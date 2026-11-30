import { signIn } from 'next-auth/react';

import { apiClient } from '@/clients/api.client';
import { localizeTarget } from '@/lib/authNavigation';

export const authClient = {
    login: async (data) => {
        const { username, password } = data;
        const response = await signIn('credentials', {
            username,
            password,
            redirect: false,
        });

        return response;
    },

    // OAuth always leaves the page (to the provider, then back to callbackUrl), so next-auth
    // resolves with nothing: report that as "redirecting" rather than as a failure.
    loginWithProvider: async (provider, callbackUrl = '/home') => {
        const response = await signIn(provider, { callbackUrl: localizeTarget(callbackUrl) });

        return response ?? { ok: true, redirecting: true };
    },

    // Pending GitHub / Google link waiting for a password sign-in (/auth/link).
    getPendingLink: async () => {
        return await apiClient.get('/auth/link');
    },

    cancelPendingLink: async () => {
        return await apiClient.delete('/auth/link');
    },

    // Resend the confirmation link of the pending claim (/auth/link).
    emailPendingLink: async () => {
        return await apiClient.post('/auth/link/email');
    },

    // `password`: the new password a claim of an unverified account requires (plan 11.1).
    confirmLink: async (token, password) => {
        return await apiClient.post('/auth/link/confirm', { token, ...(password && { password }) });
    },

    // Settings > Sign-in methods > Connect: remember who is connecting, then leave for the provider.
    connectProvider: async (provider) => {
        await apiClient.post('/auth/link/start', { provider });
        const response = await signIn(provider, { callbackUrl: localizeTarget('/settings') });
        return response ?? { ok: true, redirecting: true };
    },

    verifyEmail: async (token) => {
        return await apiClient.post('/auth/verify-email', { token });
    },

    resendVerification: async () => {
        return await apiClient.post('/auth/verify-email/resend');
    },

    // The expected session id prevents a delayed revocation from clearing a new login.
    // `reason`: why the client ends the session (stored server-side as revoke_reason logout:<reason>).
    clearEndedSession: async (sessionId, reason) => {
        if (!sessionId) return;
        try { await authClient.logout(sessionId, reason); }
        catch (error) {
            if (error.response?.data?.code === "SESSION_CHANGED") return "changed";
        }
    },

    logout: async (sessionId, reason) => {
        const headers = {
            ...(sessionId && { 'X-Session-Id': sessionId }),
            ...(reason && { 'X-Logout-Reason': reason }),
        };
        return await apiClient.post('/auth/logout', {}, { headers });
    }
};