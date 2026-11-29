import { useMutation, useQueryClient } from "@tanstack/react-query";

import { completeOnboardingAction, saveOnboardingStepAction, skipOnboardingAction, updatePreferencesAction } from "@/actions/onboarding.actions";
import { adminClient, commerceClient } from "@/clients/premium.client";

import { callAction } from "@/lib/actionResult";

import { adminKeys } from "@/keys/admin.keys";
import { commerceKeys } from "@/keys/commerce.keys";
import { courseKeys } from "@/keys/course.keys";
import { onboardingKeys } from "@/keys/onboarding.keys";
import { userKeys } from "@/keys/user.keys";

/**
 * Everything that shows ownership, balance or "what to learn next". Invalidated after a purchase,
 * a redemption (success or a business error: the server state may differ from the screen) and
 * when an order changes status.
 */
export function ownershipChangeKeys(courseId) {
    return [
        commerceKeys.all,                 // wallet, entitlements, orders, order
        onboardingKeys.recommendationsAll(),
        userKeys.me(),                    // navbar points
        userKeys.overview(),
        userKeys.courseProgress(),
        courseKeys.all,                   // course lists and details (owned / enrolled state)
        ...(courseId ? [courseKeys.details(courseId)] : []),
    ];
}

export function invalidateOwnership(queryClient, courseId) {
    return Promise.all(ownershipChangeKeys(courseId).map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/** One key per user intent (one dialog / one click sequence): retries replay instead of charging twice. */
export function newIdempotencyKey() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export const useRedeemCourse = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ courseId, idempotencyKey }) => commerceClient.redeem({ courseId, idempotencyKey }),
        onSettled: (_data, _error, variables) => invalidateOwnership(queryClient, variables?.courseId),
    });
};

export const useCheckout = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ courseId, idempotencyKey, method }) => commerceClient.checkout({ courseId, idempotencyKey, method }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: commerceKeys.orders() }),
    });
};

/** The buyer abandons a pending gateway order; the answer is the order as it now stands (cancelled, or completed if already paid). */
export const useCancelOrder = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (orderId) => commerceClient.cancelOrder(orderId),
        onSettled: () => invalidateOwnership(queryClient),
    });
};

/** Asks the provider where a gateway order stands; the page writes the answer into the order cache. */
export const useSyncOrder = () => useMutation({ mutationFn: (orderId) => commerceClient.syncOrder(orderId) });

export const useMockPayment = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ orderId, outcome }) => commerceClient.completeMockPayment({ orderId, outcome }),
        onSettled: () => invalidateOwnership(queryClient),
    });
};

function useOnboardingWrite(mutationFn) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn,
        onSuccess: (state) => {
            if (state) queryClient.setQueryData(onboardingKeys.status(), state);
        },
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: onboardingKeys.status() });
            queryClient.invalidateQueries({ queryKey: onboardingKeys.recommendationsAll() });
        },
    });
}

export const useSaveOnboardingStep = () => useOnboardingWrite((input) => callAction(() => saveOnboardingStepAction(input)));
export const useCompleteOnboarding = () => useOnboardingWrite(() => callAction(() => completeOnboardingAction()));
export const useSkipOnboarding = () => useOnboardingWrite(() => callAction(() => skipOnboardingAction()));
export const useUpdatePreferences = () => useOnboardingWrite((input) => callAction(() => updatePreferencesAction(input)));

function useAdminWrite(mutationFn) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn,
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: adminKeys.all });
            queryClient.invalidateQueries({ queryKey: courseKeys.all });
        },
    });
}

export const useAdminUpdateCourse = () => useAdminWrite((input) => adminClient.updateCourse(input));
export const useAdminPublish = () => useAdminWrite((input) => adminClient.setPublishStatus(input));
export const useAdminSetOffer = () => useAdminWrite((input) => adminClient.setOffer(input));
export const useAdminRemoveOffer = () => useAdminWrite((input) => adminClient.removeOffer(input));
export const useAdminAdjustPoints = () => useAdminWrite((input) => adminClient.adjustPoints(input));
export const useAdminAdjustExperience = () => useAdminWrite((input) => adminClient.adjustExperience(input));
export const useAdminGrant = () => useAdminWrite((input) => adminClient.grantEntitlement(input));
export const useAdminRevoke = () => useAdminWrite((input) => adminClient.revokeEntitlement(input));
export const useAdminRefund = () => useAdminWrite((input) => adminClient.refundOrder(input));
export const useAdminSetUserStatus = () => useAdminWrite((input) => adminClient.setUserStatus(input));
export const useAdminChangeUserRole = () => useAdminWrite(({ add, ...input }) => (add ? adminClient.addUserRole(input) : adminClient.removeUserRole(input)));
export const useAdminRevokeUserSessions = () => useAdminWrite((input) => adminClient.revokeUserSessions(input));
export const useAdminCancelRun = () => useAdminWrite((input) => adminClient.cancelRun(input));
export const useAdminExpireRuns = () => useAdminWrite((input) => adminClient.expireRuns(input));
export const useAdminUpdateChallenge = () => useAdminWrite((input) => adminClient.updateChallenge(input));
export const useAdminSetRatingHidden = () => useAdminWrite((input) => adminClient.setRatingHidden(input));
export const useAdminSetCommentHidden = () => useAdminWrite((input) => adminClient.setCommentHidden(input));
export const useAdminSetBlogCommentHidden = () => useAdminWrite((input) => adminClient.setBlogCommentHidden(input));
export const useAdminBlogAction = () => useAdminWrite((input) => adminClient.actOnBlog(input));
export const useAdminChatReportAction = () => useAdminWrite((input) => adminClient.actOnChatReport(input));
export const useAdminSetFeedbackHandled = () => useAdminWrite((input) => adminClient.setFeedbackHandled(input));
export const useAdminCreateAnnouncement = () => useAdminWrite((input) => adminClient.createAnnouncement(input));
export const useAdminUpdateAnnouncement = () => useAdminWrite((input) => adminClient.updateAnnouncement(input));
export const useAdminBulkBlog = () => useAdminWrite((input) => adminClient.bulkBlog(input));
export const useAdminBulkChatReports = () => useAdminWrite((input) => adminClient.bulkChatReports(input));
export const useAdminBulkCancelRuns = () => useAdminWrite((input) => adminClient.bulkCancelRuns(input));
