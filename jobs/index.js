import { chatAttachmentDelete, chatOrphanAttachments, chatPush, chatRequestPush } from "@/jobs/chat";
import { announcementSend } from "@/jobs/announcement";
import { codeRun } from "@/jobs/codeRun";
import { accountMaintenance, blogOrphanImages, blogPurge, blogScheduledPublish, expAudit, rankingRefresh } from "@/jobs/crons";
import { deadLetterSink } from "@/jobs/deadLetters";
import { outboxDeliver } from "@/jobs/outbox";
import { sweeper } from "@/jobs/sweeper";

/** Every Inngest function, served by app/api/inngest/route.js. */
export const functions = [codeRun, outboxDeliver, sweeper, accountMaintenance, expAudit, rankingRefresh, blogPurge, blogScheduledPublish, blogOrphanImages, deadLetterSink, announcementSend, chatPush, chatRequestPush, chatAttachmentDelete, chatOrphanAttachments];
