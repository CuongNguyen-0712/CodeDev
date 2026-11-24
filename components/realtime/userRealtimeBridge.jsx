"use client";

import { currentPagePath, safeNextPath } from "@/lib/verifyLock";
import { useCallback, useEffect, useMemo } from "react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { authClient } from "@/clients/auth.client";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";

import { usePusherChannel } from "@/hooks/usePusherChannel";
import { channels, events } from "@/lib/realtime";
import { isSigningOut, markSigningOut } from "@/lib/authSignal";
import { LANDING_PATH, leaveSignedOut } from "@/lib/authNavigation";
import { SESSION_ERROR } from "@/constants/auth";
import { announceRewards } from "@/components/ui/level";
import { notify } from "@/components/ui/alert";

import { userKeys } from "@/keys/user.keys";
import { courseKeys } from "@/keys/course.keys";
import { roadmapKeys } from "@/keys/roadmap.keys";
import { chatKeys } from "@/keys/chat.keys";
import { friendKeys } from "@/keys/friend.keys";
import { teamKeys } from "@/keys/team.keys";
import { messageToast } from "@/lib/chat/messageToast";
import { previewLabel } from "@/lib/chat/previewLabel";
import { createChatHandlers } from "@/lib/chat/realtimeHandlers";
import { applyFriendChange } from "@/lib/social/friendCache";
import { createTeamHandler } from "@/lib/team/realtimeHandler";
import UserAvatar from "@/components/chat/userAvatar";
import TeamAvatar from "@/components/chat/teamAvatar";

/**
 * Listens on the signed-in user's private channel and keeps every open tab / device in sync:
 * - session-revoked: this device was signed out elsewhere -> sign out now
 * - progress-updated / challenge-submitted / profile-updated -> refetch the affected queries
 * - chat-message -> the chat caches, plus a new-message toast outside /messages
 * Renders nothing.
 */
export function UserRealtimeBridge() {
    const t = useTranslations("shell.realtime");
    const tChat = useTranslations("chat");
    const { data: session, status } = useSession();
    const queryClient = useQueryClient();
    const pathname = usePathname();
    const router = useRouter();

    const userId = status === "authenticated" && !session?.error ? session?.user?.id : null;
    const sessionId = session?.user?.sessionId;

    // A fresh sign-in in this tab (no reload since the last sign out) re-arms the listener.
    useEffect(() => {
        if (userId && sessionId) markSigningOut(false);
    }, [userId, sessionId]);

    const refreshUserData = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: userKeys.all });
        queryClient.invalidateQueries({ queryKey: chatKeys.all });
        queryClient.invalidateQueries({ queryKey: friendKeys.all });
        queryClient.invalidateQueries({ queryKey: teamKeys.all });
    }, [queryClient]);

    const chatHandlers = useMemo(() => createChatHandlers(queryClient, userId), [queryClient, userId]);
    const teamHandler = useMemo(() => createTeamHandler(queryClient, userId), [queryClient, userId]);

    // Only what learning progress feeds (not sessions, sign-in methods, privacy). An in-flight
    // refetch, e.g. from the tab that made the change, is reused instead of restarted.
    const refreshProgress = useCallback((courseId = null) => {
        const keys = [
            userKeys.me(),
            userKeys.overview(),
            userKeys.courseProgress(),
            userKeys.experience(),
            userKeys.ranks(),
            [...userKeys.all, 'ranking'],
            courseId ? userKeys.learningProgress(courseId) : [...userKeys.all, 'learningProgress'],
        ];
        for (const queryKey of keys) queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false });
    }, [queryClient]);

    usePusherChannel(
        userId ? channels.user(userId) : null,
        {
            [events.SESSION_REVOKED]: async ({ sessionIds = [], reason } = {}) => {
                if (isSigningOut()) return;

                if (!sessionIds.map(String).includes(String(sessionId))) {
                    // Another device was signed out: refresh the device list.
                    queryClient.invalidateQueries({ queryKey: userKeys.sessions() });
                    return;
                }

                markSigningOut();

                // A logout of this session (from another tab or device) lands on the landing page.
                const target = reason === "logout"
                    ? LANDING_PATH
                    : `/auth/error?error=${SESSION_ERROR.REVOKED}&next=${encodeURIComponent(safeNextPath(currentPagePath()))}`;
                const result = await authClient.clearEndedSession(sessionId);
                if (result === "changed") return window.location.reload();
                leaveSignedOut(queryClient, { target, sessionId, userId });
            },

            [events.PROGRESS_UPDATED]: ({ courseId } = {}) => {
                refreshProgress(courseId);
                // Roadmap pages show the learner's course progress.
                queryClient.invalidateQueries({ queryKey: [...roadmapKeys.all, 'details'] });
                if (courseId) {
                    queryClient.invalidateQueries({ queryKey: courseKeys.details(courseId) });
                }
            },

            [events.CHALLENGE_SUBMITTED]: ({ challengeId, passed, ...rewards } = {}) => {
                // Not the open challenge workspace: refetching it could reset the editor.
                refreshProgress();
                const earned = (Number(rewards.awardedPoints) || 0) + (Number(rewards.awardedExp) || 0);
                if (passed && earned > 0 && document.visibilityState !== "visible") {
                    // Surfaced when the user returns to a background tab. Rewards are given once
                    // per challenge, so the challenge id identifies the event: a redelivery
                    // updates the same toast instead of stacking another one.
                    announceRewards(rewards, {
                        title: t("challengePassed"),
                        id: challengeId ? `challenge-passed:${challengeId}` : undefined,
                    });
                }
            },

            [events.PROFILE_UPDATED]: () => {
                queryClient.invalidateQueries({ queryKey: userKeys.me() });
                queryClient.invalidateQueries({ queryKey: userKeys.avatars() });
            },

            [events.NOTIFICATION_CREATED]: () => {
                // Bell count and both inbox lists; the payload is only { id, kind }.
                queryClient.invalidateQueries({ queryKey: userKeys.notifications() }, { cancelRefetch: false });
            },

            // chat-message, chat-message-updated, chat-reaction, chat-read, chat-typing, chat-conversation-updated
            [events.CHAT_MESSAGE]: (payload) => {
                // Outside /messages and in a visible tab only; a later message of the same conversation replaces the toast.
                const toast = messageToast({ pathname, visible: document.visibilityState === "visible", meId: userId, payload, requestTitle: tChat("toast.request") });
                if (toast) {
                    const avatar = payload.toRequest ? undefined : (
                        payload.conversationKind === "team" ? (
                            <TeamAvatar className="size-8" />
                        ) : (
                            <UserAvatar
                                name={toast.title}
                                image={payload.message?.sender?.image ?? payload.senderImage}
                                className="size-8"
                            />
                        )
                    );
                    notify(0, toast.title, {
                        description: toast.description ? previewLabel(toast.description, tChat) : undefined,
                        id: toast.id,
                        icon: avatar,
                        callback: () => router.push(toast.href),
                        actionLabel: t("open"),
                    });
                }
                return chatHandlers["chat-message"](payload);
            },
            [events.CHAT_MESSAGE_UPDATED]: chatHandlers["chat-message-updated"],
            [events.CHAT_REACTION]: chatHandlers["chat-reaction"],
            [events.CHAT_READ]: chatHandlers["chat-read"],
            [events.CHAT_TYPING]: chatHandlers["chat-typing"],
            [events.CHAT_CONVERSATION_UPDATED]: chatHandlers["chat-conversation-updated"],

            // { user, friendship, previous } from my side: patch friends, invitations, counts and people search.
            [events.FRIEND_UPDATED]: (change) => applyFriendChange(queryClient, change),

            // { teamId, change }: invalidate teams, counts and the inbox; an ended team's chat leaves the inbox at once.
            [events.TEAM_UPDATED]: teamHandler,
        },
        { onReconnect: refreshUserData }
    );

    // Admin announcements to many learners: one public ping, then each tab refetches its own inbox
    // after a random 0-20 s, so thousands of open tabs do not hit the API in the same second.
    usePusherChannel(userId ? channels.broadcast() : null, {
        [events.ANNOUNCEMENT]: () => {
            setTimeout(() => {
                queryClient.invalidateQueries({ queryKey: userKeys.notifications() }, { cancelRefetch: false });
            }, Math.random() * 20_000);
        },
    });

    return null;
}

export default UserRealtimeBridge;
