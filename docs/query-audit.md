# Bảng rà soát truy vấn và số lần gọi

Sổ phủ kín của đợt tối ưu truy vấn: mỗi hàm DB, hàm SQL, route API, server action và query/mutation client là một dòng. Cột "Luồng" theo §5.4 của `docs/superpowers/specs/2026-11-18-query-call-optimization-design.md`; các cột "Kết luận" / "Hành động" điền dần theo từng luồng.

## 0. Số lượng và cách kiểm phủ

| Bảng | Số dòng | Nguồn đếm | Lệnh |
|---|---|---|---|
| 1. DB (method) | 378 | 40 file | `git ls-files "db/*.db.js" db/roadmap.js \| wc -l` |
| 1. DB (SQL function) | 41 | 41 file | `git ls-files "db/functions/*.sql" \| wc -l` |
| 2. API (route.js) | 149 method | 131 file | `git ls-files "app/api/**/route.js" \| wc -l` |
| 2. Action | 54 hàm | 10 file | `git ls-files "actions/*.actions.js" \| wc -l` |
| 3. Client (query factory) | 60 | 10 file | `git ls-files "queries/*.query.js" \| wc -l` |
| 3. Client (mutation hook) | 73 | 9 file | `git ls-files "mutations/*.mutation.js" \| wc -l` |
| 3. Client (inline hook) | 125 | components/, app/ và hooks/ | AST quét `useQuery(` / `useInfiniteQuery(` / `useMutation(` |

Kiểm: mỗi file nguồn phải xuất hiện trong bảng tương ứng, ví dụ `grep -c "db/course.db.js" docs/query-audit.md`.

## 1. DB

| Hàm | File:dòng | Luồng | Kết luận | Hành động |
|---|---|---|---|---|
| `accountPurgeDb.claimReminders` | db/accountPurge.db.js:16 | L8 | | |
| `accountPurgeDb.claimLockReminders` | db/accountPurge.db.js:38 | L8 | | |
| `accountPurgeDb.listDue` | db/accountPurge.db.js:57 | L8 | | |
| `accountPurgeDb.purgeUser` | db/accountPurge.db.js:78 | L8 | | |
| `adminDb.listCourses` | db/admin.db.js:30 | L7 | | |
| `adminDb.getTaxonomy` | db/admin.db.js:41 | L7 | | |
| `adminDb.lockCourse` | db/admin.db.js:51 | L7 | | |
| `adminDb.updateCourseColumns` | db/admin.db.js:63 | L7 | | |
| `adminDb.setPublishStatus` | db/admin.db.js:75 | L7 | | |
| `adminDb.replaceCourseSet` | db/admin.db.js:83 | L7 | | |
| `adminDb.replacePrerequisites` | db/admin.db.js:112 | L7 | | |
| `adminDb.deactivateOffer` | db/admin.db.js:131 | L7 | | |
| `adminDb.insertOffer` | db/admin.db.js:140 | L7 | | |
| `adminDb.audit` | db/admin.db.js:149 | L7 | | |
| `adminDb.findUserForUpdate` | db/admin.db.js:157 | L7 | | |
| `adminDb.postExp` | db/admin.db.js:170 | L7 | | |
| `adminDb.postPoints` | db/admin.db.js:178 | L7 | | |
| `adminDb.lockOrder` | db/admin.db.js:188 | L7 | | |
| `adminDb.markOrderRefunded` | db/admin.db.js:200 | L7 | | |
| `adminDb.revokeEntitlementsOfOrder` | db/admin.db.js:207 | L7 | | |
| `adminDb.grantEntitlement` | db/admin.db.js:216 | L7 | | |
| `adminDb.userRank` | db/admin.db.js:232 | L7 | | |
| `adminDb.revokeEntitlement` | db/admin.db.js:238 | L7 | | |
| `adminDb.findUsers` | db/admin.db.js:249 | L7 | | |
| `adminDb.getUserEntitlements` | db/admin.db.js:260 | L7 | | |
| `adminDb.listOrders` | db/admin.db.js:273 | L7 | | |
| `adminAuditDb.list` | db/adminAudit.db.js:10 | L7 | | |
| `adminAuditDb.facets` | db/adminAudit.db.js:38 | L7 | | |
| `adminCatalogDb.list` | db/adminCatalog.db.js:19 | L7 | | |
| `adminCatalogDb.lock` | db/adminCatalog.db.js:27 | L7 | | |
| `adminCatalogDb.create` | db/adminCatalog.db.js:36 | L7 | | |
| `adminCatalogDb.update` | db/adminCatalog.db.js:44 | L7 | | |
| `adminCatalogDb.remove` | db/adminCatalog.db.js:54 | L7 | | |
| `adminChallengeDb.listByCourse` | db/adminChallenge.db.js:5 | L7 | | |
| `adminChallengeDb.lock` | db/adminChallenge.db.js:17 | L7 | | |
| `adminChallengeDb.update` | db/adminChallenge.db.js:23 | L7 | | |
| `adminCourseDb.structure` | db/adminCourse.db.js:5 | L7 | | |
| `adminCourseDb.lockItem` | db/adminCourse.db.js:30 | L7 | | |
| `adminCourseDb.neighbour` | db/adminCourse.db.js:41 | L7 | | |
| `adminCourseDb.setHidden` | db/adminCourse.db.js:54 | L7 | | |
| `adminCourseDb.swapOrder` | db/adminCourse.db.js:60 | L7 | | |
| `adminDashboardDb.figures` | db/adminDashboard.db.js:18 | L7 | | |
| `adminDashboardDb.activityByDay` | db/adminDashboard.db.js:58 | L7 | | |
| `adminDashboardDb.topCourses` | db/adminDashboard.db.js:100 | L7 | | |
| `adminDashboardDb.recentAudit` | db/adminDashboard.db.js:112 | L7 | | |
| `adminFeedbackDb.courseId` | db/adminFeedback.db.js:21 | L7 | | |
| `adminFeedbackDb.listComments` | db/adminFeedback.db.js:24 | L7 | | |
| `adminFeedbackDb.commentCounts` | db/adminFeedback.db.js:47 | L7 | | |
| `adminFeedbackDb.lockComment` | db/adminFeedback.db.js:56 | L7 | | |
| `adminFeedbackDb.setCommentHidden` | db/adminFeedback.db.js:64 | L7 | | |
| `adminFeedbackDb.listFeedback` | db/adminFeedback.db.js:69 | L7 | | |
| `adminFeedbackDb.feedbackCounts` | db/adminFeedback.db.js:90 | L7 | | |
| `adminFeedbackDb.lockFeedback` | db/adminFeedback.db.js:96 | L7 | | |
| `adminFeedbackDb.setFeedbackHandled` | db/adminFeedback.db.js:102 | L7 | | |
| `adminMfaDb.get` | db/adminMfa.db.js:5 | L7 | | |
| `adminMfaDb.lock` | db/adminMfa.db.js:12 | L7 | | |
| `adminMfaDb.savePending` | db/adminMfa.db.js:18 | L7 | | |
| `adminMfaDb.confirm` | db/adminMfa.db.js:26 | L7 | | |
| `adminMfaDb.useStep` | db/adminMfa.db.js:29 | L7 | | |
| `adminMfaDb.replaceRecoveryCodes` | db/adminMfa.db.js:32 | L7 | | |
| `adminMfaDb.useRecoveryCode` | db/adminMfa.db.js:40 | L7 | | |
| `adminMfaDb.sessionState` | db/adminMfa.db.js:48 | L7 | | |
| `adminMfaDb.markSession` | db/adminMfa.db.js:53 | L7 | | |
| `adminMfaDb.reset` | db/adminMfa.db.js:59 | L7 | | |
| `adminOpsDb.outbox` | db/adminOps.db.js:5 | L7 | | |
| `adminOpsDb.countOpenDeadLetters` | db/adminOps.db.js:13 | L7 | | |
| `adminOpsDb.deadLetters` | db/adminOps.db.js:15 | L7 | | |
| `adminOpsDb.lockDeadLetter` | db/adminOps.db.js:23 | L7 | | |
| `adminOpsDb.resolveDeadLetter` | db/adminOps.db.js:28 | L7 | | |
| `adminOpsDb.requeueOutbox` | db/adminOps.db.js:32 | L7 | | |
| `adminOpsDb.database` | db/adminOps.db.js:38 | L7 | | |
| `adminRatingDb.summary` | db/adminRating.db.js:9 | L7 | | |
| `adminRatingDb.list` | db/adminRating.db.js:29 | L7 | | |
| `adminRatingDb.weekly` | db/adminRating.db.js:43 | L7 | | |
| `adminRatingDb.lock` | db/adminRating.db.js:53 | L7 | | |
| `adminRatingDb.setHidden` | db/adminRating.db.js:71 | L7 | | |
| `adminRunDb.list` | db/adminRun.db.js:15 | L7 | | |
| `adminRunDb.tabCounts` | db/adminRun.db.js:48 | L7 | | |
| `adminRunDb.queue` | db/adminRun.db.js:60 | L7 | | |
| `adminRunDb.detail` | db/adminRun.db.js:73 | L7 | | |
| `adminRunDb.source` | db/adminRun.db.js:87 | L7 | | |
| `adminSearchDb.users` | db/adminSearch.db.js:12 | L7 | | |
| `adminSearchDb.courses` | db/adminSearch.db.js:21 | L7 | | |
| `adminSearchDb.challenges` | db/adminSearch.db.js:30 | L7 | | |
| `adminSearchDb.orders` | db/adminSearch.db.js:40 | L7 | | |
| `adminSearchDb.runs` | db/adminSearch.db.js:52 | L7 | | |
| `adminUserDb.list` | db/adminUser.db.js:34 | L7 | | |
| `adminUserDb.tabCounts` | db/adminUser.db.js:72 | L7 | | |
| `adminUserDb.detail` | db/adminUser.db.js:77 | L7 | | |
| `adminUserDb.sessions` | db/adminUser.db.js:95 | L7 | | |
| `adminUserDb.enrollments` | db/adminUser.db.js:105 | L7 | | |
| `adminUserDb.activity` | db/adminUser.db.js:120 | L7 | | |
| `adminUserDb.lockUser` | db/adminUser.db.js:150 | L7 | | |
| `adminUserDb.setStatus` | db/adminUser.db.js:162 | L7 | | |
| `adminUserDb.findRole` | db/adminUser.db.js:167 | L7 | | |
| `adminUserDb.addRole` | db/adminUser.db.js:169 | L7 | | |
| `adminUserDb.removeRole` | db/adminUser.db.js:172 | L7 | | |
| `adminUserDb.lockActiveSuperAdmins` | db/adminUser.db.js:176 | L7 | | |
| `adminUserDb.roles` | db/adminUser.db.js:184 | L7 | | |
| `adminUserDb.liftEndedSuspensions` | db/adminUser.db.js:187 | L7 | | |
| `announcementDb.countAudience` | db/announcement.db.js:38 | L8 | | |
| `announcementDb.resolveUsers` | db/announcement.db.js:46 | L8 | | |
| `announcementDb.courseExists` | db/announcement.db.js:54 | L8 | | |
| `announcementDb.create` | db/announcement.db.js:59 | L8 | | |
| `announcementDb.get` | db/announcement.db.js:69 | L8 | | |
| `announcementDb.list` | db/announcement.db.js:78 | L8 | | |
| `announcementDb.transition` | db/announcement.db.js:99 | L8 | | |
| `announcementDb.startSending` | db/announcement.db.js:110 | L8 | | |
| `announcementDb.deliverBatch` | db/announcement.db.js:124 | L8 | | |
| `announcementDb.finishSending` | db/announcement.db.js:154 | L8 | | |
| `announcementDb.retractCopies` | db/announcement.db.js:167 | L8 | | |
| `announcementDb.listOverdue` | db/announcement.db.js:176 | L8 | | |
| `blogDb.isTrusted` | db/blog.db.js:9 | L5 | | |
| `blogDb.userByPublicId` | db/blog.db.js:13 | L5 | | |
| `blogDb.lockOwn` | db/blog.db.js:17 | L5 | | |
| `blogDb.insert` | db/blog.db.js:22 | L5 | | |
| `blogDb.update` | db/blog.db.js:29 | L5 | | |
| `blogDb.replaceAssets` | db/blog.db.js:40 | L5 | | |
| `blogDb.softDelete` | db/blog.db.js:56 | L5 | | |
| `blogDb.listMine` | db/blog.db.js:58 | L5 | | |
| `blogDb.getOwn` | db/blog.db.js:63 | L5 | | |
| `blogDb.userDbId` | db/blog.db.js:68 | L5 | | |
| `blogDb.listPublished` | db/blog.db.js:70 | L5 | | |
| `blogDb.topTags` | db/blog.db.js:81 | L5 | | |
| `blogDb.getPublishedBySlug` | db/blog.db.js:89 | L5 | | |
| `blogDb.lockLive` | db/blog.db.js:96 | L5 | | |
| `blogDb.insertLike` | db/blog.db.js:102 | L5 | | |
| `blogDb.deleteLike` | db/blog.db.js:106 | L5 | | |
| `blogDb.bumpLikes` | db/blog.db.js:110 | L5 | | |
| `blogDb.insertReport` | db/blog.db.js:115 | L5 | | |
| `blogDb.resolveReports` | db/blog.db.js:120 | L5 | | |
| `blogDb.insertComment` | db/blog.db.js:124 | L5 | | |
| `blogDb.bumpComments` | db/blog.db.js:130 | L5 | | |
| `blogDb.lockComment` | db/blog.db.js:138 | L5 | | |
| `blogDb.markCommentDeleted` | db/blog.db.js:150 | L5 | | |
| `blogDb.setCommentHidden` | db/blog.db.js:152 | L5 | | |
| `blogDb.listComments` | db/blog.db.js:157 | L5 | | |
| `blogDb.listCommentsAdmin` | db/blog.db.js:169 | L5 | | |
| `blogDb.viewerState` | db/blog.db.js:182 | L5 | | |
| `blogDb.feedState` | db/blog.db.js:191 | L5 | | |
| `blogDb.listSitemap` | db/blog.db.js:197 | L5 | | |
| `blogDb.listAdmin` | db/blog.db.js:203 | L5 | | |
| `blogDb.listReported` | db/blog.db.js:223 | L5 | | |
| `blogDb.getAdmin` | db/blog.db.js:238 | L5 | | |
| `blogDb.lockForModeration` | db/blog.db.js:244 | L5 | | |
| `blogDb.awardPublishExp` | db/blog.db.js:251 | L5 | | |
| `blogDb.awardLikeMilestone` | db/blog.db.js:265 | L5 | | |
| `blogDb.approve` | db/blog.db.js:270 | L5 | | |
| `blogDb.reject` | db/blog.db.js:279 | L5 | | |
| `blogDb.hide` | db/blog.db.js:285 | L5 | | |
| `blogDb.show` | db/blog.db.js:289 | L5 | | |
| `blogDb.lockExpiredHidden` | db/blog.db.js:294 | L5 | | |
| `blogDb.retireOrphanAssets` | db/blog.db.js:301 | L5 | | |
| `blogDb.deletePosts` | db/blog.db.js:311 | L5 | | |
| `blogDb.queueStoragePurge` | db/blog.db.js:313 | L5 | | |
| `challengeDb.getChallengeContext` | db/challenge.db.js:81 | L1 | | |
| `challengeDb.getQuizAnswerKey` | db/challenge.db.js:118 | L1 | | |
| `challengeDb.getQuizAttempts` | db/challenge.db.js:145 | L1 | | |
| `challengeDb.saveQuizAttempt` | db/challenge.db.js:176 | L1 | | |
| `challengeDb.getLessonChallenges` | db/challenge.db.js:222 | L1 | | |
| `challengeDb.openHint` | db/challenge.db.js:261 | L1 | | |
| `challengeDb.getCodingDefinition` | db/challenge.db.js:311 | L1 | | |
| `challengeDb.getCodingWorkspace` | db/challenge.db.js:353 | L1 | | |
| `challengeDb.createPendingCodingSubmission` | db/challenge.db.js:404 | L1 | | |
| `challengeDb.finalizeCodingSubmission` | db/challenge.db.js:467 | L1 | | |
| `chatDb.userByPublicId` | db/chat.db.js:38 | L3 | | |
| `chatDb.isBlocked` | db/chat.db.js:42 | L3 | | |
| `chatDb.areClose` | db/chat.db.js:47 | L3 | | |
| `chatDb.lockByDirectKey` | db/chat.db.js:54 | L3 | | |
| `chatDb.acceptDirectMembers` | db/chat.db.js:61 | L3 | | |
| `chatDb.directPublicId` | db/chat.db.js:74 | L3 | | |
| `chatDb.lockByPublicId` | db/chat.db.js:78 | L3 | | |
| `chatDb.lockByTeamId` | db/chat.db.js:83 | L3 | | |
| `chatDb.teamExists` | db/chat.db.js:86 | L3 | | |
| `chatDb.ensureTeam` | db/chat.db.js:89 | L3 | | |
| `chatDb.teamMemberStatus` | db/chat.db.js:95 | L3 | | |
| `chatDb.joinTeam` | db/chat.db.js:98 | L3 | | |
| `chatDb.leaveTeam` | db/chat.db.js:102 | L3 | | |
| `chatDb.advanceRead` | db/chat.db.js:106 | L3 | | |
| `chatDb.setState` | db/chat.db.js:113 | L3 | | |
| `chatDb.messageRef` | db/chat.db.js:117 | L3 | | |
| `chatDb.messageById` | db/chat.db.js:122 | L3 | | |
| `chatDb.editBody` | db/chat.db.js:124 | L3 | | |
| `chatDb.recall` | db/chat.db.js:128 | L3 | | |
| `chatDb.removeReaction` | db/chat.db.js:135 | L3 | | |
| `chatDb.reactionEmojiCount` | db/chat.db.js:138 | L3 | | |
| `chatDb.addReaction` | db/chat.db.js:141 | L3 | | |
| `chatDb.insertAttachment` | db/chat.db.js:144 | L3 | | |
| `chatDb.unsentUploads` | db/chat.db.js:150 | L3 | | |
| `chatDb.deleteAttachments` | db/chat.db.js:154 | L3 | | |
| `chatDb.claimAttachments` | db/chat.db.js:157 | L3 | | |
| `chatDb.readableAttachment` | db/chat.db.js:163 | L3 | | |
| `chatDb.lockOrphans` | db/chat.db.js:171 | L3 | | |
| `chatDb.addBlock` | db/chat.db.js:176 | L3 | | |
| `chatDb.removeBlock` | db/chat.db.js:179 | L3 | | |
| `chatDb.listBlocks` | db/chat.db.js:182 | L3 | | |
| `chatDb.addReport` | db/chat.db.js:191 | L3 | | |
| `chatDb.listReported` | db/chat.db.js:196 | L3 | | |
| `chatDb.resolveReports` | db/chat.db.js:214 | L3 | | |
| `chatDb.reportedAttachment` | db/chat.db.js:219 | L3 | | |
| `chatDb.hasOpenReports` | db/chat.db.js:226 | L3 | | |
| `chatDb.insertDirect` | db/chat.db.js:230 | L3 | | |
| `chatDb.membership` | db/chat.db.js:243 | L3 | | |
| `chatDb.members` | db/chat.db.js:251 | L3 | | |
| `chatDb.hasSent` | db/chat.db.js:259 | L3 | | |
| `chatDb.messageByClientId` | db/chat.db.js:263 | L3 | | |
| `chatDb.replyTarget` | db/chat.db.js:268 | L3 | | |
| `chatDb.insertMessage` | db/chat.db.js:272 | L3 | | |
| `chatDb.messageForMember` | db/chat.db.js:286 | L3 | | |
| `chatDb.listMessages` | db/chat.db.js:293 | L3 | | |
| `chatDb.listConversations` | db/chat.db.js:298 | L3 | | |
| `chatDb.unreadCounts` | db/chat.db.js:324 | L3 | | |
| `chatDb.markRequestPushed` | db/chat.db.js:337 | L3 | | |
| `chatDb.pushSummary` | db/chat.db.js:348 | L3 | | |
| `codeRunDb.create` | db/codeRun.db.js:29 | L1 | | |
| `codeRunDb.get` | db/codeRun.db.js:46 | L1 | | |
| `codeRunDb.getStatus` | db/codeRun.db.js:58 | L1 | | |
| `codeRunDb.submission` | db/codeRun.db.js:69 | L1 | | |
| `codeRunDb.markPublished` | db/codeRun.db.js:77 | L1 | | |
| `codeRunDb.start` | db/codeRun.db.js:82 | L1 | | |
| `codeRunDb.expire` | db/codeRun.db.js:96 | L1 | | |
| `codeRunDb.expireForUser` | db/codeRun.db.js:102 | L1 | | |
| `codeRunDb.expireAll` | db/codeRun.db.js:107 | L1 | | |
| `codeRunDb.saveResult` | db/codeRun.db.js:117 | L1 | | |
| `codeRunDb.mergeResult` | db/codeRun.db.js:125 | L1 | | |
| `codeRunDb.finish` | db/codeRun.db.js:133 | L1 | | |
| `codeRunDb.position` | db/codeRun.db.js:148 | L1 | | |
| `codeRunDb.load` | db/codeRun.db.js:161 | L1 | | |
| `codeRunDb.purgeOld` | db/codeRun.db.js:191 | L1 | | |
| `codeRunDb.listUnpublished` | db/codeRun.db.js:219 | L1 | | |
| `codeSubmissionDb.listCodingSubmissions` | db/codeSubmission.db.js:7 | L1 | | |
| `codeSubmissionDb.getCodingSubmissionSource` | db/codeSubmission.db.js:30 | L1 | | |
| `commerceDb.getPointBalance` | db/commerce.db.js:9 | L6 | | |
| `commerceDb.redeem` | db/commerce.db.js:19 | L6 | | |
| `commerceDb.createMoneyOrder` | db/commerce.db.js:26 | L6 | | |
| `commerceDb.attachCheckout` | db/commerce.db.js:34 | L6 | | |
| `commerceDb.failCheckout` | db/commerce.db.js:45 | L6 | | |
| `commerceDb.applyPaymentEvent` | db/commerce.db.js:59 | L6 | | |
| `commerceDb.getPointTransactions` | db/commerce.db.js:67 | L6 | | |
| `commerceDb.getEntitlements` | db/commerce.db.js:89 | L6 | | |
| `commerceDb.getOrders` | db/commerce.db.js:104 | L6 | | |
| `commerceDb.getOrder` | db/commerce.db.js:131 | L6 | | |
| `commerceDb.getOffers` | db/commerce.db.js:151 | L6 | | |
| `commerceDb.hasCourseAccess` | db/commerce.db.js:162 | L6 | | |
| `contentKpiDb.findCourse` | db/contentKpi.db.js:8 | L7 | | |
| `contentKpiDb.listChallengeStats` | db/contentKpi.db.js:22 | L7 | | |
| `contentKpiDb.listHardStatements` | db/contentKpi.db.js:77 | L7 | | |
| `contentKpiDb.getCourseCompletion` | db/contentKpi.db.js:104 | L7 | | |
| `contentKpiDb.listCompletionByLevel` | db/contentKpi.db.js:114 | L7 | | |
| `courseDb.getCourseViewerState` | db/course.db.js:14 | L2 | | |
| `courseDb.getCourseDetails` | db/course.db.js:27 | L2 | | |
| `courseDb.getCourseList` | db/course.db.js:124 | L2 | | |
| `courseDb.getCatalogStats` | db/course.db.js:288 | L2 | | |
| `courseDb.getCourseFilterOptions` | db/course.db.js:308 | L2 | | |
| `courseDb.postRegister` | db/course.db.js:347 | L2 | | |
| `courseDb.postWithdraw` | db/course.db.js:361 | L2 | | |
| `courseDb.getLearning` | db/course.db.js:388 | L2 | | |
| `courseDb.touchLesson` | db/course.db.js:403 | L2 | | |
| `courseDb.getLessonStatus` | db/course.db.js:432 | L2 | | |
| `courseDb.postSubmitLesson` | db/course.db.js:447 | L2 | | |
| `courseDb.postFavorite` | db/course.db.js:459 | L2 | | |
| `courseDb.getComments` | db/course.db.js:481 | L2 | | |
| `courseDb.postComment` | db/course.db.js:537 | L2 | | |
| `courseDb.postVotingComment` | db/course.db.js:572 | L2 | | |
| `courseDb.deleteFavorite` | db/course.db.js:584 | L2 | | |
| `courseRatingDb.state` | db/courseRating.db.js:10 | L2 | | |
| `courseRatingDb.insertVote` | db/courseRating.db.js:42 | L2 | | |
| `deadLetterDb.record` | db/deadLetter.db.js:6 | L8 | | |
| `deadLetterDb.list` | db/deadLetter.db.js:15 | L8 | | |
| `deadLetterDb.get` | db/deadLetter.db.js:26 | L8 | | |
| `deadLetterDb.resolve` | db/deadLetter.db.js:28 | L8 | | |
| `deadLetterDb.countOpen` | db/deadLetter.db.js:37 | L8 | | |
| `emailTokenDb.issue` | db/emailToken.db.js:18 | L8 | | |
| `emailTokenDb.verifyEmail` | db/emailToken.db.js:53 | L8 | | |
| `emailTokenDb.confirmLink` | db/emailToken.db.js:91 | L8 | | |
| `emailTokenDb.enqueue` | db/emailToken.db.js:154 | L8 | | |
| `emailTokenDb.cleanup` | db/emailToken.db.js:162 | L8 | | |
| `existsDb.course` | db/exists.db.js:10 | L8 | | |
| `existsDb.roadmap` | db/exists.db.js:14 | L8 | | |
| `existsDb.publicProfile` | db/exists.db.js:19 | L8 | | |
| `expAuditDb.listDrift` | db/expAudit.db.js:13 | L8 | | |
| `expAuditDb.listDailyOutliers` | db/expAudit.db.js:41 | L8 | | |
| `expAuditDb.listSharedSolutions` | db/expAudit.db.js:78 | L8 | | |
| `experienceDb.getLevels` | db/experience.db.js:5 | L4 | | |
| `experienceDb.getAchievements` | db/experience.db.js:12 | L4 | | |
| `experienceDb.getHintUsage` | db/experience.db.js:30 | L4 | | |
| `experienceDb.getTransactions` | db/experience.db.js:59 | L4 | | |
| `feedbackDb.create` | db/feedback.db.js:5 | L8 | | |
| `mediaDb.setAvatar` | db/media.db.js:71 | L8 | | |
| `mediaDb.insertAsset` | db/media.db.js:99 | L8 | | |
| `mediaDb.listAvatars` | db/media.db.js:116 | L8 | | |
| `mediaDb.restoreAvatar` | db/media.db.js:135 | L8 | | |
| `mediaDb.deleteAvatar` | db/media.db.js:150 | L8 | | |
| `notificationDb.insert` | db/notification.db.js:14 | L8 | | |
| `notificationDb.list` | db/notification.db.js:25 | L0 | ổn | 1 câu SQL; từ `8cc1f723` service không còn kèm đếm chưa đọc, nên 2 → 1 round trip |
| `notificationDb.unreadCount` | db/notification.db.js:44 | L0 | ổn | SQL không đổi; từ `8cc1f723` chỉ gọi qua `/api/user/badges`, không còn đi kèm `list()` |
| `notificationDb.markRead` | db/notification.db.js:53 | L0 | ổn | 1 UPDATE, không đổi |
| `notificationDb.markAllRead` | db/notification.db.js:61 | L0 | ổn | 1 UPDATE, không đổi |
| `notificationDb.dismiss` | db/notification.db.js:70 | L0 | ổn | 1 UPDATE (xoá mềm), không đổi |
| `notificationDb.courseTitle` | db/notification.db.js:78 | L8 | | |
| `notificationDb.purgeOld` | db/notification.db.js:83 | L8 | | |
| `onboardingDb.getCatalog` | db/onboarding.db.js:9 | L6 | | |
| `onboardingDb.getPreferenceLanguages` | db/onboarding.db.js:22 | L6 | | |
| `onboardingDb.getState` | db/onboarding.db.js:34 | L6 | | |
| `onboardingDb.savePreferences` | db/onboarding.db.js:59 | L6 | | |
| `onboardingDb.skip` | db/onboarding.db.js:138 | L6 | | |
| `onboardingDb.getLearnerProfile` | db/onboarding.db.js:150 | L6 | | |
| `onboardingDb.getRecommendationCandidates` | db/onboarding.db.js:185 | L6 | | |
| `profileDb.getPublicProfile` | db/profile.db.js:9 | L4 | | |
| `profileDb.getLearningSummary` | db/profile.db.js:31 | L4 | | |
| `profileDb.getPrivacy` | db/profile.db.js:64 | L4 | | |
| `profileDb.setPrivacy` | db/profile.db.js:74 | L4 | | |
| `rankingDb.refreshSnapshot` | db/ranking.db.js:39 | L4 | | |
| `rankingDb.getTiers` | db/ranking.db.js:44 | L4 | | |
| `rankingDb.getOverallTiers` | db/ranking.db.js:52 | L4 | | |
| `rankingDb.getTop` | db/ranking.db.js:65 | L4 | | |
| `rankingDb.getStanding` | db/ranking.db.js:91 | L4 | | |
| `roadmapDb.getList` | db/roadmap.js:4 | L4 | | |
| `roadmapDb.getDetails` | db/roadmap.js:44 | L4 | | |
| `sessionDb.createSession` | db/session.db.js:56 | L8 | | |
| `sessionDb.rotateRefreshToken` | db/session.db.js:102 | L8 | | |
| `sessionDb.getSessionState` | db/session.db.js:244 | L8 | | |
| `sessionDb.listSessions` | db/session.db.js:256 | L8 | | |
| `sessionDb.revokeSessions` | db/session.db.js:282 | L8 | | |
| `sessionDb.revokeSessionsTx` | db/session.db.js:285 | L8 | | |
| `sessionDb.claimOutbox` | db/session.db.js:319 | L8 | | |
| `sessionDb.completeOutbox` | db/session.db.js:342 | L8 | | |
| `sessionDb.failOutbox` | db/session.db.js:347 | L8 | | |
| `sessionDb.killOutbox` | db/session.db.js:361 | L8 | | |
| `sessionDb.outboxState` | db/session.db.js:369 | L8 | | |
| `sessionDb.markOutboxPublished` | db/session.db.js:377 | L8 | | |
| `sessionDb.listStaleOutbox` | db/session.db.js:382 | L8 | | |
| `sessionDb.cleanup` | db/session.db.js:395 | L8 | | |
| `sessionDb.purgeEnded` | db/session.db.js:413 | L8 | | |
| `socialDb.getUsersSocial` | db/social.db.js:13 | L8 | | |
| `socialDb.listFriends` | db/social.db.js:73 | L8 | | |
| `socialDb.listInvitations` | db/social.db.js:105 | L8 | | |
| `socialDb.counts` | db/social.db.js:122 | L8 | | |
| `socialDb.lockUsers` | db/social.db.js:138 | L8 | | |
| `socialDb.lockPair` | db/social.db.js:146 | L8 | | |
| `socialDb.insertPending` | db/social.db.js:153 | L8 | | |
| `socialDb.resetPending` | db/social.db.js:161 | L8 | | |
| `socialDb.setStatus` | db/social.db.js:166 | L8 | | |
| `socialDb.deletePair` | db/social.db.js:169 | L8 | | |
| `socialDb.userSummary` | db/social.db.js:175 | L8 | | |
| `teamDb.lockTeam` | db/team.db.js:12 | L8 | | |
| `teamDb.insertTeam` | db/team.db.js:15 | L8 | | |
| `teamDb.people` | db/team.db.js:22 | L8 | | |
| `teamDb.upsertMember` | db/team.db.js:35 | L8 | | |
| `teamDb.capacity` | db/team.db.js:43 | L8 | | |
| `teamDb.nextHost` | db/team.db.js:48 | L8 | | |
| `teamDb.memberIds` | db/team.db.js:53 | L8 | | |
| `teamDb.setHost` | db/team.db.js:57 | L8 | | |
| `teamDb.rename` | db/team.db.js:60 | L8 | | |
| `teamDb.conversationFiles` | db/team.db.js:64 | L8 | | |
| `teamDb.deleteTeam` | db/team.db.js:68 | L8 | | |
| `teamDb.handOverAll` | db/team.db.js:76 | L8 | | |
| `teamDb.summary` | db/team.db.js:97 | L8 | | |
| `teamDb.teamFor` | db/team.db.js:108 | L8 | | |
| `teamDb.members` | db/team.db.js:115 | L8 | | |
| `teamDb.listInvitations` | db/team.db.js:129 | L8 | | |
| `userDb.signUp` | db/user.db.js:8 | L8 | | |
| `userDb.login` | db/user.db.js:20 | L8 | | |
| `userDb.signInWithProvider` | db/user.db.js:33 | L8 | | |
| `userDb.isEmailVerified` | db/user.db.js:45 | L8 | | |
| `userDb.getVerifyLockAt` | db/user.db.js:51 | L8 | | |
| `userDb.linkProviderAccount` | db/user.db.js:58 | L8 | | |
| `userDb.getLinkConflict` | db/user.db.js:69 | L8 | | |
| `userDb.listSignInMethods` | db/user.db.js:82 | L8 | | |
| `userDb.unlinkProvider` | db/user.db.js:99 | L8 | | |
| `userDb.getMailRecipient` | db/user.db.js:120 | L8 | | |
| `userDb.getPermissions` | db/user.db.js:131 | L8 | | |
| `userDb.getMe` | db/user.db.js:151 | L0 | ổn | 1 câu SQL (join + left join, limit 1), 1 round trip |
| `userDb.getOverview` | db/user.db.js:191 | L4 | | |
| `userDb.getCourseProgress` | db/user.db.js:330 | L4 | | |
| `userDb.getLearningProgress` | db/user.db.js:410 | L1 | | |
| `userDb.emailOwnedByOther` | db/user.db.js:422 | L8 | | |
| `userDb.updateProfile` | db/user.db.js:432 | L4 | | |
| `catalog.course_publish_sync` | db/functions/catalog.course_publish_sync.sql:1 | L2 | | |
| `community.course_rating_refresh` | db/functions/community.course_rating_refresh.sql:1 | L2 | | |
| `identity.audit_log_append_only` | db/functions/identity.audit_log_append_only.sql:1 | L8 | | |
| `identity.grant_new_permission_to_super_admin` | db/functions/identity.grant_new_permission_to_super_admin.sql:1 | L7 | | |
| `identity.refresh_tokens_sync_columns` | db/functions/identity.refresh_tokens_sync_columns.sql:1 | L8 | | |
| `identity.sessions_sync_columns` | db/functions/identity.sessions_sync_columns.sql:1 | L8 | | |
| `identity.users_purge_after` | db/functions/identity.users_purge_after.sql:1 | L8 | | |
| `profile.create_onboarding_row` | db/functions/profile.create_onboarding_row.sql:1 | L8 | | |
| `profile.point_transaction_append_only` | db/functions/profile.point_transaction_append_only.sql:1 | L8 | | |
| `profile.point_transaction_defaults` | db/functions/profile.point_transaction_defaults.sql:1 | L8 | | |
| `public.achievement_progress` | db/functions/public.achievement_progress.sql:1 | L8 | | |
| `public.apply_payment_event` | db/functions/public.apply_payment_event.sql:1 | L6 | | |
| `public.assert_lesson_access` | db/functions/public.assert_lesson_access.sql:1 | L1 | | |
| `public.auth_with_provider` | db/functions/public.auth_with_provider.sql:1 | L8 | | |
| `public.award_achievements` | db/functions/public.award_achievements.sql:1 | L8 | | |
| `public.award_challenge_exp` | db/functions/public.award_challenge_exp.sql:1 | L1 | | |
| `public.award_exp` | db/functions/public.award_exp.sql:1 | L8 | | |
| `public.course_completion_status` | db/functions/public.course_completion_status.sql:1 | L2 | | |
| `public.create_money_order` | db/functions/public.create_money_order.sql:1 | L6 | | |
| `public.create_session` | db/functions/public.create_session.sql:1 | L8 | | |
| `public.default_role_id` | db/functions/public.default_role_id.sql:1 | L8 | | |
| `public.has_course_access` | db/functions/public.has_course_access.sql:1 | L2 | | |
| `public.learning_lesson` | db/functions/public.learning_lesson.sql:1 | L1 | | |
| `public.learning_progress` | db/functions/public.learning_progress.sql:1 | L1 | | |
| `public.learning_progress_content` | db/functions/public.learning_progress_content.sql:1 | L1 | | |
| `public.lesson_course_change` | db/functions/public.lesson_course_change.sql:1 | L8 | | |
| `public.lesson_module_change` | db/functions/public.lesson_module_change.sql:1 | L8 | | |
| `public.level_for_exp` | db/functions/public.level_for_exp.sql:1 | L8 | | |
| `public.link_provider_account` | db/functions/public.link_provider_account.sql:1 | L8 | | |
| `public.log_in` | db/functions/public.log_in.sql:1 | L8 | | |
| `public.post_exp` | db/functions/public.post_exp.sql:1 | L8 | | |
| `public.post_points` | db/functions/public.post_points.sql:1 | L8 | | |
| `public.ranking_scores` | db/functions/public.ranking_scores.sql:1 | L4 | | |
| `public.redeem_course_points` | db/functions/public.redeem_course_points.sql:1 | L2 | | |
| `public.refresh_ranking_snapshot` | db/functions/public.refresh_ranking_snapshot.sql:1 | L4 | | |
| `public.register_course` | db/functions/public.register_course.sql:1 | L2 | | |
| `public.sign_in_with_provider` | db/functions/public.sign_in_with_provider.sql:1 | L8 | | |
| `public.sign_up` | db/functions/public.sign_up.sql:1 | L8 | | |
| `public.submit_lesson` | db/functions/public.submit_lesson.sql:1 | L1 | | |
| `public.unlock_first_open_lesson` | db/functions/public.unlock_first_open_lesson.sql:1 | L1 | | |
| `public.voting_comment` | db/functions/public.voting_comment.sql:1 | L8 | | |

## 2. API và action

| Endpoint | File | Round trip DB | Redis | Field thừa | Luồng | Hành động |
|---|---|---|---|---|---|---|
| `PATCH /api/admin/announcements/[id]` | app/api/admin/announcements/[id]/route.js:12 | | | | L7 | |
| `POST /api/admin/announcements/preview` | app/api/admin/announcements/preview/route.js:9 | | | | L7 | |
| `GET /api/admin/announcements` | app/api/admin/announcements/route.js:9 | | | | L7 | |
| `POST /api/admin/announcements` | app/api/admin/announcements/route.js:19 | | | | L7 | |
| `GET /api/admin/audit` | app/api/admin/audit/route.js:8 | | | | L7 | |
| `GET /api/admin/blog/[id]` | app/api/admin/blog/[id]/route.js:12 | | | | L7 | |
| `PATCH /api/admin/blog/[id]` | app/api/admin/blog/[id]/route.js:22 | | | | L7 | |
| `PATCH /api/admin/blog/comments/[id]` | app/api/admin/blog/comments/[id]/route.js:12 | | | | L7 | |
| `GET /api/admin/blog/comments` | app/api/admin/blog/comments/route.js:6 | | | | L7 | |
| `GET /api/admin/blog` | app/api/admin/blog/route.js:8 | | | | L7 | |
| `PATCH /api/admin/catalog/[kind]/[id]` | app/api/admin/catalog/[kind]/[id]/route.js:9 | | | | L7 | |
| `DELETE /api/admin/catalog/[kind]/[id]` | app/api/admin/catalog/[kind]/[id]/route.js:20 | | | | L7 | |
| `GET /api/admin/catalog` | app/api/admin/catalog/route.js:9 | | | | L7 | |
| `POST /api/admin/catalog` | app/api/admin/catalog/route.js:19 | | | | L7 | |
| `PATCH /api/admin/challenges/[id]` | app/api/admin/challenges/[id]/route.js:9 | | | | L7 | |
| `GET /api/admin/challenges` | app/api/admin/challenges/route.js:8 | | | | L7 | |
| `GET /api/admin/chat-reports/[id]/attachments/[attachmentId]` | app/api/admin/chat-reports/[id]/attachments/[attachmentId]/route.js:11 | | | | L7 | |
| `PATCH /api/admin/chat-reports/[id]` | app/api/admin/chat-reports/[id]/route.js:12 | | | | L7 | |
| `GET /api/admin/chat-reports` | app/api/admin/chat-reports/route.js:6 | | | | L7 | |
| `PATCH /api/admin/comments/[id]` | app/api/admin/comments/[id]/route.js:9 | | | | L7 | |
| `GET /api/admin/comments` | app/api/admin/comments/route.js:8 | | | | L7 | |
| `GET /api/admin/content-kpis` | app/api/admin/content-kpis/route.js:7 | | | | L7 | |
| `POST /api/admin/courses/[id]/offers` | app/api/admin/courses/[id]/offers/route.js:8 | | | | L7 | |
| `DELETE /api/admin/courses/[id]/offers` | app/api/admin/courses/[id]/offers/route.js:20 | | | | L7 | |
| `POST /api/admin/courses/[id]/publish` | app/api/admin/courses/[id]/publish/route.js:8 | | | | L7 | |
| `GET /api/admin/courses/[id]/ratings` | app/api/admin/courses/[id]/ratings/route.js:9 | | | | L7 | |
| `PATCH /api/admin/courses/[id]/ratings` | app/api/admin/courses/[id]/ratings/route.js:18 | | | | L7 | |
| `PATCH /api/admin/courses/[id]` | app/api/admin/courses/[id]/route.js:8 | | | | L7 | |
| `GET /api/admin/courses/[id]/structure` | app/api/admin/courses/[id]/structure/route.js:9 | | | | L7 | |
| `PATCH /api/admin/courses/[id]/structure` | app/api/admin/courses/[id]/structure/route.js:18 | | | | L7 | |
| `GET /api/admin/courses` | app/api/admin/courses/route.js:6 | | | | L7 | |
| `GET /api/admin/dashboard/activity` | app/api/admin/dashboard/activity/route.js:6 | | | | L7 | |
| `GET /api/admin/dashboard` | app/api/admin/dashboard/route.js:6 | | | | L7 | |
| `GET /api/admin/entitlements` | app/api/admin/entitlements/route.js:8 | | | | L7 | |
| `POST /api/admin/entitlements` | app/api/admin/entitlements/route.js:18 | | | | L7 | |
| `DELETE /api/admin/entitlements` | app/api/admin/entitlements/route.js:29 | | | | L7 | |
| `GET /api/admin/exp-audit` | app/api/admin/exp-audit/route.js:6 | | | | L7 | |
| `POST /api/admin/experience/adjust` | app/api/admin/experience/adjust/route.js:9 | | | | L7 | |
| `PATCH /api/admin/feedback/[id]` | app/api/admin/feedback/[id]/route.js:9 | | | | L7 | |
| `GET /api/admin/feedback` | app/api/admin/feedback/route.js:8 | | | | L7 | |
| `POST /api/admin/mfa/confirm` | app/api/admin/mfa/confirm/route.js:9 | | | | L7 | |
| `GET /api/admin/mfa` | app/api/admin/mfa/route.js:6 | | | | L7 | |
| `POST /api/admin/mfa/setup` | app/api/admin/mfa/setup/route.js:7 | | | | L7 | |
| `POST /api/admin/mfa/verify` | app/api/admin/mfa/verify/route.js:10 | | | | L7 | |
| `POST /api/admin/orders/[id]/refund` | app/api/admin/orders/[id]/refund/route.js:11 | | | | L7 | |
| `GET /api/admin/orders` | app/api/admin/orders/route.js:8 | | | | L7 | |
| `POST /api/admin/points/adjust` | app/api/admin/points/adjust/route.js:8 | | | | L7 | |
| `POST /api/admin/runs/[id]/cancel` | app/api/admin/runs/[id]/cancel/route.js:9 | | | | L7 | |
| `GET /api/admin/runs/[id]` | app/api/admin/runs/[id]/route.js:7 | | | | L7 | |
| `GET /api/admin/runs/[id]/source` | app/api/admin/runs/[id]/source/route.js:7 | | | | L7 | |
| `POST /api/admin/runs/expire` | app/api/admin/runs/expire/route.js:9 | | | | L7 | |
| `GET /api/admin/runs/list` | app/api/admin/runs/list/route.js:8 | | | | L7 | |
| `GET /api/admin/search` | app/api/admin/search/route.js:9 | | | | L7 | |
| `GET /api/admin/settings` | app/api/admin/settings/route.js:6 | | | | L7 | |
| `POST /api/admin/system/dead-letters/[id]/resolve` | app/api/admin/system/dead-letters/[id]/resolve/route.js:10 | | | | L7 | |
| `POST /api/admin/system/dead-letters/[id]/retry` | app/api/admin/system/dead-letters/[id]/retry/route.js:10 | | | | L7 | |
| `GET /api/admin/system` | app/api/admin/system/route.js:6 | | | | L7 | |
| `GET /api/admin/users/[id]/activity` | app/api/admin/users/[id]/activity/route.js:8 | | | | L7 | |
| `POST /api/admin/users/[id]/roles` | app/api/admin/users/[id]/roles/route.js:21 | | | | L7 | |
| `DELETE /api/admin/users/[id]/roles` | app/api/admin/users/[id]/roles/route.js:22 | | | | L7 | |
| `GET /api/admin/users/[id]` | app/api/admin/users/[id]/route.js:7 | | | | L7 | |
| `DELETE /api/admin/users/[id]/sessions` | app/api/admin/users/[id]/sessions/route.js:9 | | | | L7 | |
| `POST /api/admin/users/[id]/status` | app/api/admin/users/[id]/status/route.js:9 | | | | L7 | |
| `GET /api/admin/users/list` | app/api/admin/users/list/route.js:8 | | | | L7 | |
| `GET /api/admin/users` | app/api/admin/users/route.js:7 | | | | L7 | |
| `GET /api/auth/[...nextauth]` | app/api/auth/[...nextauth]/route.js:384 |  | | | L0 | `ổn`: endpoint của NextAuth (`/api/auth/session`), không bỏ được; số lần gọi giảm nhờ đổi poll 60 s → 300 s ở `contexts/providers.jsx` (`eb400d27`) |
| `POST /api/auth/[...nextauth]` | app/api/auth/[...nextauth]/route.js:384 |  | | | L0 | `ổn`: đăng nhập / đăng xuất của NextAuth, không chạy theo trang |
| `POST /api/auth/link/confirm` | app/api/auth/link/confirm/route.js:23 | | | | L8 | |
| `POST /api/auth/link/email` | app/api/auth/link/email/route.js:17 | | | | L8 | |
| `GET /api/auth/link` | app/api/auth/link/route.js:13 | | | | L8 | |
| `DELETE /api/auth/link` | app/api/auth/link/route.js:26 | | | | L8 | |
| `POST /api/auth/link/start` | app/api/auth/link/start/route.js:12 | | | | L8 | |
| `POST /api/auth/logout` | app/api/auth/logout/route.js:17 |  | | | L0 | `ổn`: chỉ chạy khi người dùng đăng xuất |
| `POST /api/auth/refresh` | app/api/auth/refresh/route.js:30 |  | | | L0 | `ổn`: chỉ xoay refresh token theo hẹn giờ riêng, không chạy theo trang |
| `POST /api/auth/verify-email/resend` | app/api/auth/verify-email/resend/route.js:6 | | | | L8 | |
| `POST /api/auth/verify-email` | app/api/auth/verify-email/route.js:20 | | | | L8 | |
| `GET /api/blog/likes` | app/api/blog/likes/route.js:7 | | | | L5 | |
| `GET /api/blog/posts/[id]/comments` | app/api/blog/posts/[id]/comments/route.js:13 | | | | L5 | |
| `GET /api/blog/posts/[id]` | app/api/blog/posts/[id]/route.js:12 | | | | L5 | |
| `GET /api/blog/posts/[id]/viewer` | app/api/blog/posts/[id]/viewer/route.js:8 | | | | L5 | |
| `GET /api/blog/posts/mine` | app/api/blog/posts/mine/route.js:5 | | | | L5 | |
| `GET /api/blog/posts` | app/api/blog/posts/route.js:7 | | | | L5 | |
| `GET /api/challenges/[id]/quiz` | app/api/challenges/[id]/quiz/route.js:6 | | | | L1 | |
| `GET /api/challenges/[id]/submissions/[submissionId]` | app/api/challenges/[id]/submissions/[submissionId]/route.js:6 | | | | L1 | |
| `GET /api/challenges/[id]/submissions` | app/api/challenges/[id]/submissions/route.js:6 | | | | L1 | |
| `GET /api/challenges/[id]/workspace` | app/api/challenges/[id]/workspace/route.js:6 | | | | L1 | |
| `GET /api/chat/attachments/[id]` | app/api/chat/attachments/[id]/route.js:9 | | | | L3 | |
| `GET /api/chat/blocks` | app/api/chat/blocks/route.js:5 | | | | L3 | |
| `GET /api/chat/conversations/[id]/messages` | app/api/chat/conversations/[id]/messages/route.js:7 | | | | L3 | |
| `GET /api/chat/conversations/[id]` | app/api/chat/conversations/[id]/route.js:6 | | | | L3 | |
| `GET /api/chat/conversations` | app/api/chat/conversations/route.js:7 | | | | L3 | |
| `GET /api/chat/messages/[id]` | app/api/chat/messages/[id]/route.js:6 | | | | L3 | |
| `GET /api/code-runs/[runId]` | app/api/code-runs/[runId]/route.js:6 | | | | L1 | |
| `POST /api/commerce/checkout` | app/api/commerce/checkout/route.js:10 | | | | L6 | |
| `GET /api/commerce/entitlements` | app/api/commerce/entitlements/route.js:5 | | | | L6 | |
| `GET /api/commerce/orders/[id]` | app/api/commerce/orders/[id]/route.js:8 | | | | L6 | |
| `GET /api/commerce/orders` | app/api/commerce/orders/route.js:8 | | | | L6 | |
| `POST /api/commerce/redeem` | app/api/commerce/redeem/route.js:10 | | | | L6 | |
| `GET /api/commerce/wallet` | app/api/commerce/wallet/route.js:8 | | | | L6 | |
| `GET /api/course/comments` | app/api/course/comments/route.js:6 | | | | L2 | |
| `GET /api/course/course-details` | app/api/course/course-details/route.js:6 | | | | L2 | |
| `GET /api/course/courses` | app/api/course/courses/route.js:13 | | | | L2 | |
| `GET /api/course/filters` | app/api/course/filters/route.js:5 | | | | L2 | |
| `GET /api/course/learning` | app/api/course/learning/route.js:7 | | | | L1 | |
| `GET /api/course/lesson-starter` | app/api/course/lesson-starter/route.js:14 | | | | L1 | |
| `GET /api/course/rating` | app/api/course/rating/route.js:6 | | | | L2 | |
| `GET /api/course/viewer-state` | app/api/course/viewer-state/route.js:9 | | | | L2 | |
| `GET /api/friends/counts` | app/api/friends/counts/route.js:6 | | | | L8 | |
| `GET /api/friends/invitations` | app/api/friends/invitations/route.js:7 | | | | L8 | |
| `GET /api/friends` | app/api/friends/route.js:6 | | | | L8 | |
| `GET /api/health` | app/api/health/route.js:17 | | | | L8 | |
| `GET /api/inngest` | app/api/inngest/route.js:9 | | | | L8 | |
| `POST /api/inngest` | app/api/inngest/route.js:9 | | | | L8 | |
| `PUT /api/inngest` | app/api/inngest/route.js:9 | | | | L8 | |
| `GET /api/internal/account-maintenance` | app/api/internal/account-maintenance/route.js:27 | | | | L8 | |
| `POST /api/internal/account-maintenance` | app/api/internal/account-maintenance/route.js:27 | | | | L8 | |
| `GET /api/internal/exp-audit` | app/api/internal/exp-audit/route.js:34 | | | | L8 | |
| `POST /api/internal/exp-audit` | app/api/internal/exp-audit/route.js:34 | | | | L8 | |
| `GET /api/onboarding/catalog` | app/api/onboarding/catalog/route.js:5 | | | | L6 | |
| `GET /api/onboarding/status` | app/api/onboarding/status/route.js:5 | | | | L6 | |
| `POST /api/payments/mock/[orderId]` | app/api/payments/mock/[orderId]/route.js:18 | | | | L6 | |
| `POST /api/pusher/auth` | app/api/pusher/auth/route.js:15 |  | | | L0 | `ổn`: ký kênh `private-user-{id}`, không bỏ được (handler không truy vấn DB) |
| `GET /api/pusher/beams-auth` | app/api/pusher/beams-auth/route.js:15 |  | | | L0 | `ổn`: chỉ gọi khi gắn thiết bị web push, không chạy theo trang |
| `GET /api/ranking/me` | app/api/ranking/me/route.js:5 | 6 | | | L0 | `sửa ở L4`: đã bỏ khỏi mọi trang khác (`84502e40`); còn 6 round trip ở `/home`, `/profile` (thẻ hạng) |
| `GET /api/ranking` | app/api/ranking/route.js:6 | | | | L4 | |
| `GET /api/recommendations` | app/api/recommendations/route.js:5 | | | | L6 | |
| `GET /api/roadmap/details` | app/api/roadmap/details/route.js:6 | | | | L4 | |
| `GET /api/roadmap/list` | app/api/roadmap/list/route.js:5 | | | | L4 | |
| `GET /api/teams/[id]/members` | app/api/teams/[id]/members/route.js:6 | | | | L8 | |
| `GET /api/teams/invitations` | app/api/teams/invitations/route.js:6 | | | | L8 | |
| `DELETE /api/user/accounts/[provider]` | app/api/user/accounts/[provider]/route.js:9 | | | | L8 | |
| `GET /api/user/accounts` | app/api/user/accounts/route.js:6 | | | | L8 | |
| `GET /api/user/avatars` | app/api/user/avatars/route.js:5 | | | | L4 | |
| `GET /api/user/course-progress` | app/api/user/course-progress/route.js:22 | | | | L4 | |
| `GET /api/user/delete-unverified` | app/api/user/delete-unverified/route.js:20 | | | | L8 | |
| `POST /api/user/delete-unverified` | app/api/user/delete-unverified/route.js:34 | | | | L8 | |
| `GET /api/user/experience` | app/api/user/experience/route.js:8 | | | | L4 | |
| `GET /api/user/learning-progress` | app/api/user/learning-progress/route.js:5 | | | | L1 | |
| `GET /api/user/badges` | app/api/user/badges/route.js:13 | 2 (`include=chat,notifications`) | | | L0 | `đã sửa` `d69cc27c`: thay `/api/chat/unread`; chỉ tính phần có trong `include`, chạy song song |
| `GET /api/user/me` | app/api/user/me/route.js:5 | 1 | | | L0 | `ổn`: 1 round trip, mọi component dùng chung một key |
| `GET /api/user/notifications` | app/api/user/notifications/route.js:5 | 1 (trước: 2) | | | L0 | `đã sửa` `8cc1f723`: bỏ `unreadCount` khỏi trang; chuông chỉ tải khi mở |
| `GET /api/user/overview` | app/api/user/overview/route.js:5 | | | | L4 | |
| `GET /api/user/privacy` | app/api/user/privacy/route.js:5 | | | | L4 | |
| `GET /api/user/sessions` | app/api/user/sessions/route.js:8 | | | | L8 | |
| `DELETE /api/user/sessions` | app/api/user/sessions/route.js:19 | | | | L8 | |
| `POST /api/user/signup` | app/api/user/signup/route.js:12 | | | | L8 | |
| `GET /api/users` | app/api/users/route.js:6 | | | | L4 | |
| `POST /api/webhooks/payments/[provider]` | app/api/webhooks/payments/[provider]/route.js:15 | | | | L8 | |
| `POST /api/webhooks/sanity` | app/api/webhooks/sanity/route.js:16 | | | | L8 | |
| `action createPostAction` | actions/blog.actions.js:19 | | | | L5 | |
| `action updatePostAction` | actions/blog.actions.js:27 | | | | L5 | |
| `action deletePostAction` | actions/blog.actions.js:39 | | | | L5 | |
| `action setPostLikeAction` | actions/blog.actions.js:47 | | | | L5 | |
| `action addCommentAction` | actions/blog.actions.js:58 | | | | L5 | |
| `action deleteCommentAction` | actions/blog.actions.js:67 | | | | L5 | |
| `action reportPostAction` | actions/blog.actions.js:75 | | | | L5 | |
| `action submitQuizAction` | actions/challenge.actions.js:7 | | | | L1 | |
| `action openChallengeHintAction` | actions/challenge.actions.js:14 | | | | L1 | |
| `action queueCodeRunAction` | actions/challenge.actions.js:23 | | | | L1 | |
| `action startCodingSubmissionAction` | actions/challenge.actions.js:33 | | | | L1 | |
| `action finishCodingSubmissionAction` | actions/challenge.actions.js:40 | | | | L1 | |
| `action sendMessageAction` | actions/chat.actions.js:17 | | | | L3 | |
| `action editMessageAction` | actions/chat.actions.js:25 | | | | L3 | |
| `action recallMessageAction` | actions/chat.actions.js:33 | | | | L3 | |
| `action toggleReactionAction` | actions/chat.actions.js:41 | | | | L3 | |
| `action markReadAction` | actions/chat.actions.js:49 | | | | L3 | |
| `action typingAction` | actions/chat.actions.js:57 | | | | L3 | |
| `action respondRequestAction` | actions/chat.actions.js:65 | | | | L3 | |
| `action createChatUploadAction` | actions/chat.actions.js:73 | | | | L3 | |
| `action blockUserAction` | actions/chat.actions.js:80 | | | | L3 | |
| `action unblockUserAction` | actions/chat.actions.js:87 | | | | L3 | |
| `action reportMessageAction` | actions/chat.actions.js:95 | | | | L3 | |
| `action recordLessonVisitAction` | actions/course.actions.js:24 | | | | L1 | |
| `action submitLessonAction` | actions/course.actions.js:34 | | | | L1 | |
| `action registerCourseAction` | actions/course.actions.js:45 | | | | L2 | |
| `action withdrawCourseAction` | actions/course.actions.js:52 | | | | L2 | |
| `action favoriteCourseAction` | actions/course.actions.js:59 | | | | L2 | |
| `action unfavoriteCourseAction` | actions/course.actions.js:66 | | | | L2 | |
| `action postCommentAction` | actions/course.actions.js:73 | | | | L2 | |
| `action rateCourseAction` | actions/course.actions.js:91 | | | | L2 | |
| `action voteCommentAction` | actions/course.actions.js:97 | | | | L2 | |
| `action sendFeedbackAction` | actions/feedback.actions.js:9 | | | | L8 | |
| `action saveOnboardingStepAction` | actions/onboarding.actions.js:11 | | | | L6 | |
| `action updatePreferencesAction` | actions/onboarding.actions.js:19 | | | | L6 | |
| `action completeOnboardingAction` | actions/onboarding.actions.js:27 | | | | L6 | |
| `action skipOnboardingAction` | actions/onboarding.actions.js:31 | | | | L6 | |
| `action sendFriendRequestAction` | actions/social.actions.js:13 | | | | L8 | |
| `action respondFriendRequestAction` | actions/social.actions.js:20 | | | | L8 | |
| `action cancelFriendRequestAction` | actions/social.actions.js:28 | | | | L8 | |
| `action removeFriendAction` | actions/social.actions.js:35 | | | | L8 | |
| `action createTeamAction` | actions/team.actions.js:10 | | | | L8 | |
| `action inviteToTeamAction` | actions/team.actions.js:15 | | | | L8 | |
| `action respondTeamInviteAction` | actions/team.actions.js:20 | | | | L8 | |
| `action removeTeamMemberAction` | actions/team.actions.js:26 | | | | L8 | |
| `action renameTeamAction` | actions/team.actions.js:31 | | | | L8 | |
| `action leaveTeamAction` | actions/team.actions.js:36 | | | | L8 | |
| `action uploadAvatarAction` | actions/upload.actions.js:11 | | | | L4 | |
| `action uploadBlogImageAction` | actions/upload.actions.js:20 | | | | L5 | |
| `action updateUserProfileAction` | actions/user.actions.js:14 | | | | L4 | |
| `action updatePrivacyAction` | actions/user.actions.js:65 | | | | L4 | |
| `action markNotificationsAction` | actions/user.actions.js:76 | 1 | | | L0 | `ổn`: 1 UPDATE mỗi lần, giới hạn 100 id |
| `action restoreAvatarAction` | actions/user.actions.js:98 | | | | L4 | |
| `action deleteAvatarAction` | actions/user.actions.js:106 | | | | L4 | |

## 3. Client

| Hook | Key | Endpoint | Preset | Số nơi gọi | Luồng | Hành động |
|---|---|---|---|---|---|---|
| `blogQueries.list` (queries/blog.query.js:8) | `blogKeys.list(tag)` | `GET /blog/posts` | QUERY_TIMES.catalog | 1 | L5 | |
| `blogQueries.viewer` (queries/blog.query.js:23) | `blogKeys.viewer(id)` | `GET /blog/posts/${id}/viewer` | QUERY_TIMES.personal | 3 | L5 | |
| `blogQueries.comments` (queries/blog.query.js:26) | `blogKeys.comments(id)` | `GET /blog/posts/${id}/comments` | QUERY_TIMES.live | 1 | L5 | |
| `blogQueries.feedState` (queries/blog.query.js:36) | `blogKeys.feedState(ids)` | `GET /blog/likes` | QUERY_TIMES.personal | 2 | L5 | |
| `blogQueries.mine` (queries/blog.query.js:39) | `blogKeys.mine()` | `GET /blog/posts/mine` | QUERY_TIMES.personal | 2 | L5 | |
| `blogQueries.post` (queries/blog.query.js:43) | `blogKeys.post(id)` | `GET /blog/posts/${id}` | inline | 1 | L5 | |
| `challengeQueries.workspace` (queries/challenge.query.js:8) | `challengeKeys.workspace(challengeId)` | `GET /challenges/${id(challengeId)}/workspace` | QUERY_TIMES.personal | 1 | L1 | |
| `challengeQueries.quizState` (queries/challenge.query.js:20) | `challengeKeys.quizState(challengeId)` | `GET /challenges/${id(challengeId)}/quiz` | QUERY_TIMES.live | 1 | L1 | |
| `chatQueries.inbox` (queries/chat.query.js:8) | `chatKeys.inbox(tab)` | `GET /chat/conversations` | QUERY_TIMES.live | 1 | L3 | |
| `chatQueries.conversation` (queries/chat.query.js:17) | `chatKeys.conversation(id)` | `GET /chat/conversations/${id}` | QUERY_TIMES.live | 1 | L3 | |
| `chatQueries.messages` (queries/chat.query.js:21) | `chatKeys.messages(id)` | `GET /chat/conversations/${id}/messages` | QUERY_TIMES.live | 1 | L3 | |
| `chatQueries.unread` (queries/chat.query.js:30) | `chatKeys.unread()` | `GET /user/badges?include=chat` | QUERY_TIMES.live | 2 | L0 | `ổn`: file không đổi; từ `d69cc27c` client gọi qua `getBadge`, gom với đếm thông báo thành 1 GET `/user/badges` |
| `chatQueries.blocks` (queries/chat.query.js:39) | `chatKeys.blocks()` | `GET /chat/blocks` | QUERY_TIMES.personal | 1 | L3 | |
| `codeSubmissionQueries.history` (queries/codeSubmission.query.js:14) | `codeSubmissionKeys.history(challengeId)` | `GET /challenges/${id(challengeId)}/submissions` | QUERY_TIMES.personal | 1 | L1 | |
| `codeSubmissionQueries.code` (queries/codeSubmission.query.js:25) | `codeSubmissionKeys.code(challengeId, submissionId)` | `GET /challenges/${id(challengeId)}/submissions/${id(submissionId)}` | QUERY_TIMES.immutable | 1 | L1 | |
| `courseQueries.details` (queries/course.query.js:10) | `courseKeys.details(courseId)` | `GET /course/course-details` | QUERY_TIMES.catalog | 2 | L2 | |
| `courseQueries.viewer` (queries/course.query.js:20) | `courseKeys.viewer(courseId)` | `GET /course/viewer-state` | QUERY_TIMES.personal | 1 | L2 | |
| `courseQueries.list` (queries/course.query.js:34) | `courseKeys.list(query)` | `GET /course/courses` | QUERY_TIMES.catalog | 2 | L2 | |
| `courseQueries.filters` (queries/course.query.js:58) | `courseKeys.filters()` | `GET /course/filters` | QUERY_TIMES.reference | 1 | L2 | |
| `courseQueries.learning` (queries/course.query.js:68) | `courseKeys.learning(lessonId)` | `GET /course/learning` | QUERY_TIMES.personal | 1 | L1 | |
| `courseQueries.comments` (queries/course.query.js:78) | `courseKeys.comments(courseId)` | `GET /course/comments` | QUERY_TIMES.live | 1 | L2 | |
| `courseQueries.rating` (queries/course.query.js:96) | `[...courseKeys.rating(courseId), status]` | `GET /course/rating` | QUERY_TIMES.personal | 1 | L2 | |
| `friendQueries.list` (queries/friend.query.js:12) | `friendKeys.list(term)` | `GET /friends` | QUERY_TIMES.personal | 3 | L8 | |
| `friendQueries.invitations` (queries/friend.query.js:30) | `friendKeys.invitations(direction)` | `GET /friends/invitations` | QUERY_TIMES.personal | 2 | L8 | |
| `friendQueries.counts` (queries/friend.query.js:42) | `friendKeys.counts()` | `GET /friends/counts` | QUERY_TIMES.personal | 2 | L8 | |
| `onboardingQueries.catalog` (queries/premium.query.js:13) | `onboardingKeys.catalog()` | `GET /onboarding/catalog` | QUERY_TIMES.reference | 2 | L6 | |
| `onboardingQueries.status` (queries/premium.query.js:22) | `onboardingKeys.status()` | `GET /onboarding/status` | QUERY_TIMES.personal | 5 | L6 | |
| `onboardingQueries.recommendations` (queries/premium.query.js:32) | `onboardingKeys.recommendations(limit)` | `GET /recommendations` | QUERY_TIMES.personal | 3 | L6 | |
| `commerceQueries.wallet` (queries/premium.query.js:45) | `commerceKeys.wallet()` | `GET /commerce/wallet` | QUERY_TIMES.personal | 3 | L6 | |
| `commerceQueries.entitlements` (queries/premium.query.js:58) | `commerceKeys.entitlements()` | `GET /commerce/entitlements` | QUERY_TIMES.personal | 2 | L6 | |
| `commerceQueries.orders` (queries/premium.query.js:68) | `commerceKeys.orders()` | `GET /commerce/orders` | QUERY_TIMES.personal | 1 | L6 | |
| `commerceQueries.order` (queries/premium.query.js:81) | `commerceKeys.order(orderId)` | `GET /commerce/orders/${encodeURIComponent(orderId)}` | QUERY_TIMES.live | 2 | L6 | |
| `adminQueries.courses` (queries/premium.query.js:94) | `adminKeys.courses()` | `GET /admin/courses` | QUERY_TIMES.live | 4 | L7 | |
| `adminQueries.orders` (queries/premium.query.js:96) | `adminKeys.orders(active)` | `GET /admin/orders` | QUERY_TIMES.live | 2 | L7 | |
| `adminQueries.search` (queries/premium.query.js:101) | `adminKeys.search(q, type)` | `GET /admin/search` | QUERY_TIMES.live | 1 | L7 | |
| `adminQueries.users` (queries/premium.query.js:109) | `adminKeys.users(query)` | `GET /admin/users` | QUERY_TIMES.live | 1 | L7 | |
| `adminQueries.entitlements` (queries/premium.query.js:116) | `adminKeys.entitlements(userId)` | `GET /admin/entitlements` | QUERY_TIMES.live | 1 | L7 | |
| `adminQueries.contentKpis` (queries/premium.query.js:123) | `adminKeys.contentKpis(courseId)` | `GET /admin/content-kpis` | QUERY_TIMES.live | 1 | L7 | |
| `adminQueries.expAudit` (queries/premium.query.js:131) | `adminKeys.expAudit()` | `GET /admin/exp-audit` | QUERY_TIMES.live | 1 | L7 | |
| `adminQueries.dashboard` (queries/premium.query.js:139) | `adminKeys.dashboard(tz)` | `GET /admin/dashboard` | QUERY_TIMES.live | 2 | L7 | |
| `adminQueries.activity` (queries/premium.query.js:147) | `adminKeys.activity(days, tz)` | `GET /admin/dashboard/activity` | QUERY_TIMES.live | 1 | L7 | |
| `adminQueries.user` (queries/premium.query.js:156) | `adminKeys.user(userId)` | `GET /admin/users/${encodeURIComponent(userId)}` | QUERY_TIMES.live | 1 | L7 | |
| `roadmapQueries.list` (queries/roadmap.query.js:8) | `roadmapKeys.list()` | `GET /roadmap/list` | QUERY_TIMES.reference | 2 | L4 | |
| `roadmapQueries.details` (queries/roadmap.query.js:19) | `[...roadmapKeys.details(id), scope]` | `GET /roadmap/details` | QUERY_TIMES.catalog | 2 | L4 | |
| `teamQueries.members` (queries/team.query.js:7) | `teamKeys.members(teamId)` | `GET /teams/${teamId}/members` | QUERY_TIMES.personal | 3 | L8 | |
| `teamQueries.invitations` (queries/team.query.js:17) | `teamKeys.invitations()` | `GET /teams/invitations` | QUERY_TIMES.personal | 1 | L8 | |
| `userQueries.me` (queries/user.query.js:9) | `userKeys.me()` | `GET /user/me` | QUERY_TIMES.profile | 9 | L0 | `ổn`: 1 key dùng chung 9 nơi, 1 request cho cả trang |
| `userQueries.overview` (queries/user.query.js:20) | `userKeys.overview()` | `GET /user/overview` | QUERY_TIMES.personal | 5 | L4 | |
| `userQueries.courseProgress` (queries/user.query.js:30) | `userKeys.courseProgressList(params)` | `GET /user/course-progress` | QUERY_TIMES.personal | 1 | L4 | |
| `userQueries.notifications` (queries/user.query.js:54) | `userKeys.notificationList(unread)` | `GET /user/notifications` | QUERY_TIMES.personal | 3 | L0 | `đã sửa` `8cc1f723`: trang không còn mang `unreadCount`; chuông chỉ tải khi mở |
| `userQueries.notificationCount` (queries/user.query.js:70) | `userKeys.notificationCount()` | `GET /user/badges?include=notifications` | QUERY_TIMES.personal | 2 | L0 | `đã sửa` `d69cc27c`, `8cc1f723`: số chưa đọc tách khỏi danh sách, gom 1 GET với chat; nằm dưới prefix `notifications` nên mutation vẫn làm mới được |
| `userQueries.experience` (queries/user.query.js:81) | `userKeys.experience()` | `GET /user/experience` | QUERY_TIMES.personal | 1 | L4 | |
| `userQueries.ranking` (queries/user.query.js:93) | `userKeys.ranking(board, period)` | `GET /ranking` | QUERY_TIMES.personal | 1 | L4 | |
| `userQueries.ranks` (queries/user.query.js:103) | `userKeys.ranks()` | `GET /ranking/me` | QUERY_TIMES.personal | 3 | L0 | `ổn`: file không đổi; từ `84502e40` `RankUpWatcher` chỉ tải sau phần thưởng, `/home`, `/profile` còn gọi từ thẻ hạng (L4) |
| `userQueries.privacy` (queries/user.query.js:112) | `userKeys.privacy()` | `GET /user/privacy` | QUERY_TIMES.profile | 2 | L4 | |
| `userQueries.sessions` (queries/user.query.js:121) | `userKeys.sessions()` | `GET /user/sessions` | QUERY_TIMES.personal | 1 | L8 | |
| `userQueries.avatars` (queries/user.query.js:131) | `userKeys.avatars()` | `GET /user/avatars` | QUERY_TIMES.profile | 1 | L4 | |
| `userQueries.signInMethods` (queries/user.query.js:141) | `userKeys.signInMethods()` | `GET /user/accounts` | QUERY_TIMES.personal | 1 | L8 | |
| `userQueries.learningProgress` (queries/user.query.js:150) | `userKeys.learningProgress(courseId)` | `GET /user/learning-progress` | QUERY_TIMES.personal | 1 | L1 | |
| `userQueries.users` (queries/user.query.js:160) | `userKeys.users(search?.trim() \|\| '')` | `GET /users` | QUERY_TIMES.personal | 2 | L4 | |
| `useLogin` (mutations/auth.mutation.js:9) |  |  |  | 1 | L8 | |
| `useLogOut` (mutations/auth.mutation.js:25) |  |  |  | 5 | L8 | |
| `useCreatePost` (mutations/blog.mutation.js:20) |  |  |  | 1 | L5 | |
| `useUpdatePost` (mutations/blog.mutation.js:21) |  |  |  | 1 | L5 | |
| `useDeletePost` (mutations/blog.mutation.js:22) |  |  |  | 1 | L5 | |
| `useSetLike` (mutations/blog.mutation.js:24) |  |  |  | 1 | L5 | |
| `useAddComment` (mutations/blog.mutation.js:36) |  |  |  | 1 | L5 | |
| `useDeleteComment` (mutations/blog.mutation.js:53) |  |  |  | 1 | L5 | |
| `useReportPost` (mutations/blog.mutation.js:64) |  |  |  | 1 | L5 | |
| `useUploadBlogImage` (mutations/blog.mutation.js:68) |  |  |  | 1 | L5 | |
| `useSubmitQuiz` (mutations/challenge.mutation.js:43) |  |  |  | 1 | L1 | |
| `useOpenHint` (mutations/challenge.mutation.js:66) |  |  |  | 1 | L1 | |
| `useRunCodingSamples` (mutations/challenge.mutation.js:80) |  |  |  | 1 | L1 | |
| `useSubmitCoding` (mutations/challenge.mutation.js:93) |  |  |  | 1 | L1 | |
| `useSendMessage` (mutations/chat.mutation.js:35) |  |  |  | 2 | L3 | |
| `useEditMessage` (mutations/chat.mutation.js:111) |  |  |  | 1 | L3 | |
| `useRecallMessage` (mutations/chat.mutation.js:116) |  |  |  | 1 | L3 | |
| `useMarkRead` (mutations/chat.mutation.js:127) |  |  |  | 1 | L3 | |
| `useTypingPing` (mutations/chat.mutation.js:178) |  |  |  | 1 | L3 | |
| `useRespondRequest` (mutations/chat.mutation.js:181) |  |  |  | 2 | L3 | |
| `useBlockUser` (mutations/chat.mutation.js:205) |  |  |  | 1 | L3 | |
| `useUnblockUser` (mutations/chat.mutation.js:206) |  |  |  | 1 | L3 | |
| `useReportMessage` (mutations/chat.mutation.js:209) |  |  |  | 1 | L3 | |
| `useCreateChatUpload` (mutations/chat.mutation.js:212) |  |  |  | 1 | L3 | |
| `useToggleReaction` (mutations/chat.mutation.js:218) |  |  |  | 1 | L3 | |
| `useCourseRegister` (mutations/course.mutation.js:32) |  |  |  | 3 | L2 | |
| `useCourseWithdraw` (mutations/course.mutation.js:56) |  |  |  | 1 | L2 | |
| `useCourseSubmitLesson` (mutations/course.mutation.js:122) |  |  |  | 1 | L1 | |
| `useCourseFavorite` (mutations/course.mutation.js:210) |  |  |  | 2 | L2 | |
| `useCourseUnfavorite` (mutations/course.mutation.js:212) |  |  |  | 2 | L2 | |
| `useCourseComment` (mutations/course.mutation.js:214) |  |  |  | 1 | L2 | |
| `useCourseRate` (mutations/course.mutation.js:266) |  |  |  | 2 | L2 | |
| `useCourseVotingComment` (mutations/course.mutation.js:325) |  |  |  | 1 | L2 | |
| `useFriendAction` (mutations/friend.mutation.js:82) |  |  |  | 2 | L8 | |
| `useRedeemCourse` (mutations/premium.mutation.js:41) |  |  |  | 1 | L6 | |
| `useCheckout` (mutations/premium.mutation.js:49) |  |  |  | 1 | L6 | |
| `useMockPayment` (mutations/premium.mutation.js:57) |  |  |  | 1 | L6 | |
| `useSaveOnboardingStep` (mutations/premium.mutation.js:79) |  |  |  | 1 | L6 | |
| `useCompleteOnboarding` (mutations/premium.mutation.js:80) |  |  |  | 1 | L6 | |
| `useSkipOnboarding` (mutations/premium.mutation.js:81) |  |  |  | 1 | L6 | |
| `useUpdatePreferences` (mutations/premium.mutation.js:82) |  |  |  | 1 | L6 | |
| `useAdminUpdateCourse` (mutations/premium.mutation.js:95) |  |  |  | 1 | L7 | |
| `useAdminPublish` (mutations/premium.mutation.js:96) |  |  |  | 1 | L7 | |
| `useAdminSetOffer` (mutations/premium.mutation.js:97) |  |  |  | 1 | L7 | |
| `useAdminRemoveOffer` (mutations/premium.mutation.js:98) |  |  |  | 1 | L7 | |
| `useAdminAdjustPoints` (mutations/premium.mutation.js:99) |  |  |  | 1 | L7 | |
| `useAdminAdjustExperience` (mutations/premium.mutation.js:100) |  |  |  | 1 | L7 | |
| `useAdminGrant` (mutations/premium.mutation.js:101) |  |  |  | 1 | L7 | |
| `useAdminRevoke` (mutations/premium.mutation.js:102) |  |  |  | 1 | L7 | |
| `useAdminRefund` (mutations/premium.mutation.js:103) |  |  |  | 1 | L7 | |
| `useAdminSetUserStatus` (mutations/premium.mutation.js:104) |  |  |  | 1 | L7 | |
| `useAdminChangeUserRole` (mutations/premium.mutation.js:105) |  |  |  | 1 | L7 | |
| `useAdminRevokeUserSessions` (mutations/premium.mutation.js:106) |  |  |  | 1 | L7 | |
| `useAdminCancelRun` (mutations/premium.mutation.js:107) |  |  |  | 2 | L7 | |
| `useAdminExpireRuns` (mutations/premium.mutation.js:108) |  |  |  | 1 | L7 | |
| `useAdminUpdateChallenge` (mutations/premium.mutation.js:109) |  |  |  | 1 | L7 | |
| `useAdminSetRatingHidden` (mutations/premium.mutation.js:110) |  |  |  | 1 | L7 | |
| `useAdminSetCommentHidden` (mutations/premium.mutation.js:111) |  |  |  | 1 | L7 | |
| `useAdminSetBlogCommentHidden` (mutations/premium.mutation.js:112) |  |  |  | 1 | L7 | |
| `useAdminBlogAction` (mutations/premium.mutation.js:113) |  |  |  | 1 | L7 | |
| `useAdminChatReportAction` (mutations/premium.mutation.js:114) |  |  |  | 1 | L7 | |
| `useAdminSetFeedbackHandled` (mutations/premium.mutation.js:115) |  |  |  | 1 | L7 | |
| `useAdminCreateAnnouncement` (mutations/premium.mutation.js:116) |  |  |  | 1 | L7 | |
| `useAdminUpdateAnnouncement` (mutations/premium.mutation.js:117) |  |  |  | 1 | L7 | |
| `useTeamAction` (mutations/team.mutation.js:12) |  |  |  | 6 | L8 | |
| `useSignUp` (mutations/user.mutation.js:7) |  |  |  | 1 | L8 | |
| `useRevokeSession` (mutations/user.mutation.js:16) |  |  |  | 1 | L8 | |
| `useRestoreAvatar` (mutations/user.mutation.js:31) |  |  |  | 1 | L4 | |
| `useDeleteAvatar` (mutations/user.mutation.js:43) |  |  |  | 1 | L4 | |
| `useRevokeOtherSessions` (mutations/user.mutation.js:57) |  |  |  | 1 | L8 | |
| `useUpdatePrivacy` (mutations/user.mutation.js:72) |  |  |  | 1 | L4 | |
| `useMarkNotificationsRead` (mutations/user.mutation.js:86) |  |  |  | 3 | L0 | `ổn`: `onSettled` làm mới prefix `notifications` (đếm + danh sách đang mở) |
| `useDismissNotifications` (mutations/user.mutation.js:96) |  |  |  | 1 | L0 | `ổn`: cập nhật lạc quan rồi làm mới prefix `notifications` |
| `useQuery @ AccessAdmin` (components/admin/accessAdmin.jsx:107) | `adminQueries.users(query)` | `GET /admin/users` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ Entitlements` (components/admin/accessAdmin.jsx:210) | `adminQueries.entitlements(user.id)` | `GET /admin/entitlements` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ Entitlements` (components/admin/accessAdmin.jsx:211) | `adminQueries.courses()` | `GET /admin/courses` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ AnnouncementComposer` (components/admin/announcements/announcementComposer.jsx:90) | `adminKeys.announcementAudience(checkedAudience)` | `POST /admin/announcements/preview` | inline | 1 | L7 | |
| `useInfiniteQuery @ AnnouncementsPage` (components/admin/announcements/announcementsPage.jsx:53) | `adminKeys.announcements()` | `GET /admin/announcements` | QUERY_TIMES.live | 1 | L7 | |
| `useInfiniteQuery @ AuditPage` (components/admin/audit/auditPage.jsx:97) | `[...adminKeys.audit(), filters]` | `GET /admin/audit` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ PreviewDialog` (components/admin/blog/blogQueue.jsx:59) | `adminKeys.blogPost(post?.id)` | `GET /admin/blog/${encodeURIComponent(postId)}` | QUERY_TIMES.live | 1 | L7 | |
| `useInfiniteQuery @ CommentsPanel` (components/admin/blog/blogQueue.jsx:86) | `adminKeys.blogComments()` | `GET /admin/blog/comments` | QUERY_TIMES.live | 1 | L7 | |
| `useInfiniteQuery @ BlogQueue` (components/admin/blog/blogQueue.jsx:182) | `adminKeys.blog(filters)` | `GET /admin/blog` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ CatalogPage` (components/admin/catalog/catalogPage.jsx:47) | `[...adminKeys.all, "catalog", kind]` | `GET /admin/catalog` | QUERY_TIMES.live | 1 | L7 | |
| `useMutation @ CatalogPage` (components/admin/catalog/catalogPage.jsx:48) |  | `POST /admin/catalog`; `PATCH /admin/catalog/${kind}/${id}`; `DELETE /admin/catalog/${kind}/${id}` |  | 1 | L7 | |
| `useQuery @ ChallengeManager` (components/admin/challenges/challengeManager.jsx:40) | `adminKeys.challenges(courseId)` | `GET /admin/challenges` | QUERY_TIMES.live | 1 | L7 | |
| `useInfiniteQuery @ ChatReports` (components/admin/chat/chatReports.jsx:29) | `adminKeys.chatReports()` | `GET /admin/chat-reports` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ ExpAudit` (components/admin/contentKpiAdmin.jsx:135) | `adminQueries.expAudit(requested)` | `GET /admin/exp-audit` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ ContentKpiAdmin` (components/admin/contentKpiAdmin.jsx:236) | `adminQueries.courses()` | `GET /admin/courses` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ ContentKpiAdmin` (components/admin/contentKpiAdmin.jsx:240) | `adminQueries.contentKpis(courseId)` | `GET /admin/content-kpis` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ CourseAdmin` (components/admin/courseAdmin.jsx:62) | `adminQueries.courses()` | `GET /admin/courses` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ CourseDetail` (components/admin/courses/courseDetail.jsx:74) | `[...adminKeys.courses(), courseId, "structure"]` | `GET /admin/courses/${encodeURIComponent(courseId)}/structure` | QUERY_TIMES.live | 1 | L7 | |
| `useMutation @ CourseDetail` (components/admin/courses/courseDetail.jsx:80) |  | `PATCH /admin/courses/${encodeURIComponent(courseId)}/structure` |  | 1 | L7 | |
| `useQuery @ CourseRatings` (components/admin/courses/courseRatings.jsx:46) | `adminKeys.ratings(courseId)` | `GET /admin/courses/${encodeURIComponent(courseId)}/ratings` | QUERY_TIMES.live | 1 | L7 | |
| `useInfiniteQuery @ CommentList` (components/admin/feedback/commentList.jsx:41) | `adminKeys.comments(filters)` | `GET /admin/comments` | QUERY_TIMES.live | 1 | L7 | |
| `useInfiniteQuery @ FeedbackInbox` (components/admin/feedback/feedbackInbox.jsx:34) | `adminKeys.feedback({ state })` | `GET /admin/feedback` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ OrdersAdmin` (components/admin/ordersAdmin.jsx:41) | `adminQueries.orders(filters)` | `GET /admin/orders` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ ActivityPanel` (components/admin/overview/adminOverview.jsx:180) | `adminQueries.activity` | `GET /admin/dashboard/activity` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ AdminOverview` (components/admin/overview/adminOverview.jsx:272) | `adminQueries.dashboard` | `GET /admin/dashboard` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ Source` (components/admin/runs/runDetail.jsx:78) | `["admin-run-source", runId]` | `GET /admin/runs/${encodeURIComponent(runId)}/source` | inline | 1 | L7 | |
| `useQuery @ RunDetail` (components/admin/runs/runDetail.jsx:154) | `adminKeys.run(runId)` | `GET /admin/runs/${encodeURIComponent(runId)}` | QUERY_TIMES.live | 1 | L7 | |
| `useInfiniteQuery @ RunList` (components/admin/runs/runList.jsx:113) | `adminKeys.runList(filters)` | `GET /admin/runs/list` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ SettingsPage` (components/admin/settings/settingsPage.jsx:193) | `[...adminKeys.all, "settings"]` | `GET /admin/settings` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ CommandPalette` (components/admin/shell/commandPalette.jsx:79) | `adminQueries.search` | `GET /admin/search` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ SystemPage` (components/admin/system/systemPage.jsx:78) | `[...adminKeys.all, "system"]` | `GET /admin/system` | QUERY_TIMES.live | 1 | L7 | |
| `useMutation @ SystemPage` (components/admin/system/systemPage.jsx:86) |  | `POST /admin/system/dead-letters/${encodeURIComponent(id)}/retry`; `POST /admin/system/dead-letters/${encodeURIComponent(id)}/resolve` |  | 1 | L7 | |
| `useQuery @ CoursesFinding` (components/admin/ui/pageFindings.jsx:12) | `adminQueries.courses()` | `GET /admin/courses` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ OrdersFinding` (components/admin/ui/pageFindings.jsx:25) | `adminQueries.orders()` | `GET /admin/orders` | QUERY_TIMES.live | 1 | L7 | |
| `useInfiniteQuery @ Activity` (components/admin/users/userDetail.jsx:47) | `adminKeys.userActivity(userId, kinds)` | `GET /admin/users/${encodeURIComponent(userId)}/activity` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ UserDetail` (components/admin/users/userDetail.jsx:207) | `adminQueries.user(userId)` | `GET /admin/users/${encodeURIComponent(userId)}` | QUERY_TIMES.live | 1 | L7 | |
| `useInfiniteQuery @ UserList` (components/admin/users/userList.jsx:90) | `adminKeys.userList(filters)` | `GET /admin/users/list` | QUERY_TIMES.live | 1 | L7 | |
| `useQuery @ LinkAccount` (components/auth/linkAccount.jsx:25) | `["auth", "pending-link"]` | `GET /auth/link` | inline | 1 | L8 | |
| `useQuery @ VerifyEmailBanner` (components/auth/verifyEmailBanner.jsx:27) | `userQueries.me(status)` | `GET /user/me` | QUERY_TIMES.profile | 1 | L8 | |
| `useQuery @ VerifyRequired` (components/auth/verifyRequired.jsx:39) | `userQueries.me(status)` | `GET /user/me` | QUERY_TIMES.profile | 1 | L8 | |
| `useInfiniteQuery @ LoadMore` (components/blog/loadMore.jsx:14) | `blogQueries.list` | `GET /blog/posts` | QUERY_TIMES.catalog | 1 | L5 | |
| `useQuery @ MyPosts` (components/blog/myPosts.jsx:34) | `blogQueries.mine` | `GET /blog/posts/mine` | QUERY_TIMES.personal | 1 | L5 | |
| `useQuery @ LikeButton` (components/blog/postActions.jsx:47) | `blogQueries.feedState(pageIds, !onPost)` | `GET /blog/likes` | QUERY_TIMES.personal | 1 | L5 | |
| `useQuery @ LikeButton` (components/blog/postActions.jsx:48) | `blogQueries.viewer` | `GET /blog/posts/${id}/viewer` | QUERY_TIMES.personal | 1 | L5 | |
| `useQuery @ CommentButton` (components/blog/postActions.jsx:115) | `blogQueries.feedState(pageIds)` | `GET /blog/likes` | QUERY_TIMES.personal | 1 | L5 | |
| `useQuery @ PostActions` (components/blog/postActions.jsx:174) | `blogQueries.viewer(postId)` | `GET /blog/posts/${id}/viewer` | QUERY_TIMES.personal | 1 | L5 | |
| `useInfiniteQuery @ PostComments` (components/blog/postComments.jsx:151) | `blogQueries.comments` | `GET /blog/posts/${id}/comments` | QUERY_TIMES.live | 1 | L5 | |
| `useQuery @ PostComments` (components/blog/postComments.jsx:152) | `blogQueries.viewer(postId)` | `GET /blog/posts/${id}/viewer` | QUERY_TIMES.personal | 1 | L5 | |
| `useQuery @ PostEditor` (components/blog/postEditor.jsx:391) | `blogQueries.mine` | `GET /blog/posts/mine` | QUERY_TIMES.personal | 1 | L5 | |
| `useQuery @ PostEditor` (components/blog/postEditor.jsx:392) | `blogQueries.post` | `GET /blog/posts/${id}` | inline | 1 | L5 | |
| `useQuery @ TeamMenu` (components/chat/conversationView.jsx:141) | `teamQueries.members(status, teamId)` | `GET /teams/${teamId}/members` | QUERY_TIMES.personal | 1 | L3 | |
| `useQuery @ ConversationView` (components/chat/conversationView.jsx:183) | `chatQueries.conversation` | `GET /chat/conversations/${id}` | QUERY_TIMES.live | 1 | L3 | |
| `useInfiniteQuery @ FriendPicker` (components/chat/friendPicker.jsx:25) | `friendQueries.list` | `GET /friends` | QUERY_TIMES.personal | 1 | L3 | |
| `useInfiniteQuery @ InboxList` (components/chat/inbox.jsx:69) | `chatQueries.inbox` | `GET /chat/conversations` | QUERY_TIMES.live | 1 | L3 | |
| `useQuery @ Inbox` (components/chat/inbox.jsx:129) | `chatQueries.unread` | `GET /user/badges?include=chat` | QUERY_TIMES.live | 1 | L3 | |
| `useQuery @ InviteForm` (components/chat/inviteFriendsDialog.jsx:26) | `teamQueries.members(status, teamId)` | `GET /teams/${teamId}/members` | QUERY_TIMES.personal | 1 | L3 | |
| `useInfiniteQuery @ MessageList` (components/chat/messageList.jsx:80) | `chatQueries.messages` | `GET /chat/conversations/${id}/messages` | QUERY_TIMES.live | 1 | L3 | |
| `useQuery @ MessagesNavButton` (components/chat/messagesNavButton.jsx:17) | `chatQueries.unread` | `GET /user/badges?include=chat` | QUERY_TIMES.live | 1 | L0 | `ổn`: file không đổi; từ `d69cc27c` query của nó dùng chung 1 GET với chuông thông báo |
| `useQuery @ MemberRows` (components/chat/teamMembersDialog.jsx:78) | `teamQueries.members(status, teamId)` | `GET /teams/${teamId}/members` | QUERY_TIMES.personal | 1 | L3 | |
| `useQuery @ MockCheckoutPage` (components/commerce/mockCheckoutPage.jsx:35) | `commerceQueries.order(status, orderId)` | `GET /commerce/orders/${encodeURIComponent(orderId)}` | QUERY_TIMES.live | 1 | L6 | |
| `useQuery @ OrderStatusPage` (components/commerce/orderStatusPage.jsx:119) | `commerceQueries.order(status, orderId)` | `GET /commerce/orders/${encodeURIComponent(orderId)}` | QUERY_TIMES.live | 1 | L6 | |
| `useInfiniteQuery @ OrdersTab` (components/commerce/ordersPage.jsx:71) | `commerceQueries.orders(status)` | `GET /commerce/orders` | QUERY_TIMES.personal | 1 | L6 | |
| `useInfiniteQuery @ PointsTab` (components/commerce/ordersPage.jsx:184) | `commerceQueries.wallet(status)` | `GET /commerce/wallet` | QUERY_TIMES.personal | 1 | L6 | |
| `useInfiniteQuery @ OrdersPage` (components/commerce/ordersPage.jsx:287) | `commerceQueries.wallet(authStatus)` | `GET /commerce/wallet` | QUERY_TIMES.personal | 1 | L6 | |
| `useQuery @ PurchaseActions` (components/commerce/purchaseActions.jsx:125) | `commerceQueries.entitlements` | `GET /commerce/entitlements` | QUERY_TIMES.personal | 1 | L6 | |
| `useInfiniteQuery @ RedeemDialogContent` (components/commerce/redeemDialog.jsx:49) | `commerceQueries.wallet(status)` | `GET /commerce/wallet` | QUERY_TIMES.personal | 1 | L6 | |
| `useInfiniteQuery @ FindPeople` (components/contact/contactPage.jsx:28) | `userQueries.users(isAuthed ? 'authenticated' : status, search)` | `GET /users` | QUERY_TIMES.personal | 1 | L8 | |
| `useQuery @ Contact` (components/contact/contactPage.jsx:85) | `friendQueries.counts(isAuthed ? 'authenticated' : status)` | `GET /friends/counts` | QUERY_TIMES.personal | 1 | L8 | |
| `useInfiniteQuery @ FriendsTab` (components/contact/friendsTab.jsx:77) | `friendQueries.list(isAuthed ? 'authenticated' : status, search)` | `GET /friends` | QUERY_TIMES.personal | 1 | L8 | |
| `useInfiniteQuery @ Section` (components/contact/invitationsTab.jsx:34) | `friendQueries.invitations(isAuthed ? 'authenticated' : status, direction)` | `GET /friends/invitations` | QUERY_TIMES.personal | 1 | L8 | |
| `useInfiniteQuery @ TeamSection` (components/contact/invitationsTab.jsx:95) | `teamQueries.invitations(isAuthed ? 'authenticated' : status)` | `GET /teams/invitations` | QUERY_TIMES.personal | 1 | L8 | |
| `useQuery @ CourseItem` (components/course/courseItem.jsx:48) | `userQueries.me(status)` | `GET /user/me` | QUERY_TIMES.profile | 1 | L2 | |
| `useQuery @ CourseItem` (components/course/courseItem.jsx:62) | `commerceQueries.entitlements` | `GET /commerce/entitlements` | QUERY_TIMES.personal | 1 | L2 | |
| `useQuery @ CoursePage` (components/course/coursePage.jsx:82) | `onboardingQueries.status(sessionStatus)` | `GET /onboarding/status` | QUERY_TIMES.personal | 1 | L2 | |
| `useQuery @ CoursePage` (components/course/coursePage.jsx:90) | `courseQueries.filters()` | `GET /course/filters` | QUERY_TIMES.reference | 1 | L2 | |
| `useInfiniteQuery @ CoursePage` (components/course/coursePage.jsx:104) | `courseQueries.list(params)` | `GET /course/courses` | QUERY_TIMES.catalog | 1 | L2 | |
| `useInfiniteQuery @ CommentPage` (components/course/params/commentPage.jsx:62) | `courseQueries.comments(courseId)` | `GET /course/comments` | QUERY_TIMES.live | 1 | L2 | |
| `useQuery @ RatingSection` (components/course/params/ratingSection.jsx:68) | `courseQueries.rating(courseId, status)` | `GET /course/rating` | QUERY_TIMES.personal | 1 | L2 | |
| `useQuery @ HomeLearning` (components/home/learning.js:111) | `userQueries.overview(isAuthed ? 'authenticated' : status)` | `GET /user/overview` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ NextActionCard` (components/home/nextActionCard.jsx:23) | `userQueries.overview(isAuthed ? 'authenticated' : status)` | `GET /user/overview` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ OverallRank` (components/home/overview.js:49) | `userQueries.ranks(status)` | `GET /ranking/me` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ HomeOverview` (components/home/overview.js:72) | `userQueries.me(isAuthed ? 'authenticated' : status)` | `GET /user/me` | QUERY_TIMES.profile | 1 | L4 | |
| `useQuery @ HomeRecommend` (components/home/recommend.jsx:55) | `onboardingQueries.recommendations(isAuthed ? 'authenticated' : status, 6)` | `GET /recommendations` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ HomeRecommend` (components/home/recommend.jsx:58) | `onboardingQueries.status(isAuthed ? 'authenticated' : status)` | `GET /onboarding/status` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ ChallengeHints` (components/learning/[id]/challengeSection.jsx:116) | `userQueries.me(status)` | `GET /user/me` | QUERY_TIMES.profile | 1 | L1 | |
| `useQuery @ CodingChallenge` (components/learning/[id]/challenges/codingChallenge.jsx:128) | `challengeQueries.workspace` | `GET /challenges/${id(challengeId)}/workspace` | QUERY_TIMES.personal | 1 | L1 | |
| `useQuery @ CodingChallenge` (components/learning/[id]/challenges/codingChallenge.jsx:135) | `codeSubmissionQueries.history` | `GET /challenges/${id(challengeId)}/submissions` | QUERY_TIMES.personal | 1 | L1 | |
| `useQuery @ QuizChallenge` (components/learning/[id]/challenges/quizChallenge.jsx:81) | `challengeQueries.quizState` | `GET /challenges/${id(challengeId)}/quiz` | QUERY_TIMES.live | 1 | L1 | |
| `useQuery @ SubmissionCode` (components/learning/[id]/challenges/submissionHistory.jsx:49) | `codeSubmissionQueries.code(challengeId, submission.id)` | `GET /challenges/${id(challengeId)}/submissions/${id(submissionId)}` | QUERY_TIMES.immutable | 1 | L1 | |
| `useQuery @ LearningLesson` (components/learning/[id]/lessons.jsx:143) | `courseQueries.learning` | `GET /course/learning` | QUERY_TIMES.personal | 1 | L1 | |
| `useQuery @ StudyingPage` (components/learning/[id]/studyingPage.jsx:352) | `userQueries.learningProgress(status, params.id)` | `GET /user/learning-progress` | QUERY_TIMES.personal | 1 | L1 | |
| `useInfiniteQuery @ LearningPage` (components/learning/learningPage.jsx:132) | `userQueries.courseProgress(isAuthed ? 'authenticated' : status, queryParams)` | `GET /user/course-progress` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ LearningPage` (components/learning/learningPage.jsx:152) | `userQueries.overview(isAuthed ? 'authenticated' : status)` | `GET /user/overview` | QUERY_TIMES.personal | 1 | L4 | |
| `useInfiniteQuery @ NotificationList` (components/notifications/notificationsPage.jsx:44) | `userQueries.notifications(status, { unread })` | `GET /user/notifications` | QUERY_TIMES.personal | 1 | L4 | |
| `useInfiniteQuery @ NotificationsPage` (components/notifications/notificationsPage.jsx:90) | `userQueries.notifications(authStatus)` | `GET /user/notifications` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ NotificationsPage` (components/notifications/notificationsPage.jsx:91) | `userQueries.notificationCount(authStatus)` | `GET /user/badges?include=notifications` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ RecommendationsStep` (components/onboarding/onboardingPage.jsx:185) | `onboardingQueries.recommendations(sessionStatus, 6)` | `GET /recommendations` | QUERY_TIMES.personal | 1 | L6 | |
| `useQuery @ OnboardingPage` (components/onboarding/onboardingPage.jsx:662) | `onboardingQueries.catalog()` | `GET /onboarding/catalog` | QUERY_TIMES.reference | 1 | L6 | |
| `useQuery @ OnboardingPage` (components/onboarding/onboardingPage.jsx:663) | `onboardingQueries.status(sessionStatus)` | `GET /onboarding/status` | QUERY_TIMES.personal | 1 | L6 | |
| `useInfiniteQuery @ ExperienceSection` (components/profile/experienceSection.jsx:72) | `userQueries.experience(status)` | `GET /user/experience` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ ActivitySection` (components/profile/profilePage.jsx:252) | `userQueries.overview(status)` | `GET /user/overview` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ ProfilePage` (components/profile/profilePage.jsx:362) | `userQueries.me(authStatus)` | `GET /user/me` | QUERY_TIMES.profile | 1 | L4 | |
| `useQuery @ ProfilePage` (components/profile/profilePage.jsx:363) | `userQueries.overview(authStatus)` | `GET /user/overview` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ ProfilePage` (components/profile/profilePage.jsx:364) | `userQueries.privacy(authStatus)` | `GET /user/privacy` | QUERY_TIMES.profile | 1 | L4 | |
| `useQuery @ MyRankSummary` (components/ranking/rankSummary.jsx:60) | `userQueries.ranks(status)` | `GET /ranking/me` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ RankingPage` (components/ranking/rankingPage.jsx:336) | `userQueries.ranking(isAuthed ? 'authenticated' : status, board, period)` | `GET /ranking` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ RoadmapWithQuery` (components/roadmap/[id]/roadmapDetailsPage.jsx:200) | `roadmapQueries.details` | `GET /roadmap/details` | QUERY_TIMES.catalog | 1 | L4 | |
| `useQuery @ RecommendedStrip` (components/roadmap/roadmapPage.jsx:122) | `onboardingQueries.recommendations(status, 3)` | `GET /recommendations` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ RoadmapPage` (components/roadmap/roadmapPage.jsx:178) | `roadmapQueries.list()` | `GET /roadmap/list` | QUERY_TIMES.reference | 1 | L4 | |
| `useQuery @ RoadmapPage` (components/roadmap/roadmapPage.jsx:184) | `onboardingQueries.status(sessionStatus)` | `GET /onboarding/status` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ AvatarHistory` (components/settings/avatarHistory.jsx:78) | `userQueries.avatars(status)` | `GET /user/avatars` | QUERY_TIMES.profile | 1 | L4 | |
| `useQuery @ BlockedPeopleSection` (components/settings/blockedPeopleSection.jsx:19) | `chatQueries.blocks(status)` | `GET /chat/blocks` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ PreferencesSection` (components/settings/preferencesSection.jsx:229) | `onboardingQueries.catalog()` | `GET /onboarding/catalog` | QUERY_TIMES.reference | 1 | L4 | |
| `useQuery @ PreferencesSection` (components/settings/preferencesSection.jsx:230) | `onboardingQueries.status(status)` | `GET /onboarding/status` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ PrivacySection` (components/settings/privacySection.jsx:40) | `userQueries.privacy(status)` | `GET /user/privacy` | QUERY_TIMES.profile | 1 | L4 | |
| `useQuery @ SessionsSection` (components/settings/sessionsSection.jsx:76) | `userQueries.sessions(status)` | `GET /user/sessions` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ SettingsPage` (components/settings/settingsPage.jsx:553) | `userQueries.me(authStatus)` | `GET /user/me` | QUERY_TIMES.profile | 1 | L4 | |
| `useQuery @ SignInMethodsSection` (components/settings/signInMethodsSection.jsx:64) | `userQueries.signInMethods(status)` | `GET /user/accounts` | QUERY_TIMES.personal | 1 | L4 | |
| `useQuery @ LevelPointsChip` (components/ui/level.jsx:157) | `userQueries.me(status)` | `GET /user/me` | QUERY_TIMES.profile | 1 | L0 | `ổn`: dùng chung key `userQueries.me` với `AccountMenu` |
| `useQuery @ RankUpWatcher` (components/ui/level.jsx:226) | `userQueries.ranks(status)` (enabled khi `rewardsSeq > 0`) | `GET /ranking/me` | QUERY_TIMES.personal | 1 | L0 | `đã sửa` `84502e40`: `enabled` chỉ sau phần thưởng, mốc so sánh lưu localStorage; trang không còn gọi |
| `useQuery @ AccountMenu` (components/ui/navbar.jsx:155) | `userQueries.me(status)` | `GET /user/me` | QUERY_TIMES.profile | 1 | L0 | `ổn`: dùng chung key `userQueries.me` với `LevelPointsChip` |
| `useQuery @ NotificationCenter` (components/ui/notificationCenter.jsx:115) | `userQueries.notificationCount(status)` | `GET /user/badges?include=notifications` | QUERY_TIMES.personal | 1 | L0 | `đã sửa` `8cc1f723`: chuông chỉ cần số chưa đọc, gom 1 GET với chat |
| `useInfiniteQuery @ NotificationCenter` (components/ui/notificationCenter.jsx:116) | `userQueries.notifications(status)` (enabled khi mở) | `GET /user/notifications` | QUERY_TIMES.personal | 1 | L0 | `đã sửa` `8cc1f723`: chỉ tải khi mở chuông, tải trước khi rê chuột / focus |
| `useQuery @ useCourseDetails` (hooks/useCourseDetails.js:16) | `courseQueries.details(courseId)` | `GET /course/course-details` | QUERY_TIMES.catalog | 1 | L2 | |
| `useQuery @ useCourseDetails` (hooks/useCourseDetails.js:17) | `courseQueries.viewer(status, courseId)` | `GET /course/viewer-state` | QUERY_TIMES.personal | 1 | L2 | |

### Ghi chú L0 ngoài ba bảng

Mã không phải hàm DB, route hay hook nên không có dòng riêng; kết luận ở đây.

- `onReconnect` của `usePusherChannel` (`components/realtime/userRealtimeBridge.jsx:48-53`, nối vào `usePusherChannel` ở `:151`, gọi `refreshUserData`): **ổn**. Chỉ chạy sau khi socket rớt rồi nối lại (`hooks/usePusherChannel.js:45-54`); `invalidateQueries` chỉ tải lại query đang active; cả bốn prefix (`user`, `chat`, `friend`, `team`) đều có sự kiện realtime có thể đã bị lỡ.
- `loadActor` (`lib/authz.js:20`): **ổn**. Đọc vai trò và quyền từ DB mỗi lần là lựa chọn bảo mật có chủ đích (spec §3): gỡ vai trò có hiệu lực ngay, không tin danh sách quyền trong JWT.

## 4. Request mỗi trang

Cách đo: dev server `localhost:3000` (commit `cd765056`), tài khoản thử mới tạo (đã bỏ qua onboarding, chưa ghi danh khoá nào, chưa có tin nhắn), tải cứng từng trang, chờ 8 giây, đọc `performance.getEntriesByType('resource')` loại `fetch`. Số trong ngoặc là số câu SQL của request, đọc từ `Server-Timing`. Số lệnh Redis chưa đo được ở lượt "Trước": dev server giữ Redis client tạo trước khi có bộ đếm (client nằm trên `globalThis` qua HMR), cần restart. `/api/auth/session` và `/api/pusher/auth` không đi qua `apiRoute` nên không có `Server-Timing`.

**Khung chung** (có ở mọi trang đã đăng nhập): `/api/auth/session`, `/api/pusher/auth`, `/api/ranking/me` (6). Trang trong shell thêm: `/api/user/me` (1), `/api/user/notifications` (2), `/api/chat/unread` (1). Tổng: 6 request, 10 câu SQL.

**Khung chung sau khi sửa** (commit `eb400d27`): `/api/auth/session`, `/api/pusher/auth`; trang trong shell thêm `/api/user/me` (1), `/api/user/badges?include=chat,notifications` (2). Tổng: 4 request, 3 câu SQL (trước: 6 request, 10 câu SQL). `/api/ranking/me` chỉ còn ở trang có thẻ hạng (`/home`, `/profile`).

| Trang | Request (Trước) | Số request (Trước) | Request (Sau) | Số request (Sau) |
|---|---|---|---|---|
| `/home` | khung chung (6) + `/api/user/overview` (0), `/api/recommendations?limit=6` (1), `/api/onboarding/status` (1) | 9 | khung chung (4) + `/api/user/overview` (0), `/api/recommendations?limit=6` (2), `/api/onboarding/status` (1), `/api/ranking/me` (6, do thẻ tổng quan của trang gọi, không còn do watcher) | 8 |
| `/course` | khung chung (6) + `/api/course/filters` (1), `/api/commerce/entitlements` (1), `/api/onboarding/status` (1) | 9 | khung chung (4) + `/api/course/filters` (1), `/api/commerce/entitlements` (1), `/api/onboarding/status` (1) | 7 |
| `/course/<id>` | `/api/auth/session`, `/api/pusher/auth`, `/api/ranking/me` (6), `/api/course/viewer-state` (1). Không thấy tải lại `/api/course/course-details` trong lượt đo này (trang vừa được dựng cache) | 4 | `/api/auth/session`, `/api/pusher/auth`, `/api/course/viewer-state` (1) | 3 |
| `/learning/<id>` | `/api/auth/session`, `/api/pusher/auth`, `/api/ranking/me` (7), `/api/user/me` (1), `/api/user/notifications` (2), `/api/user/learning-progress` (lỗi: tài khoản thử chưa ghi danh). Chưa đại diện; đo lại ở L1 với tài khoản đã ghi danh | 6 | `/api/auth/session`, `/api/pusher/auth`, `/api/user/me` (1), `/api/user/badges?include=notifications` (1), `/api/user/learning-progress` (lỗi: chưa ghi danh) | 5 |
| `/messages` | khung chung (6) + `/api/chat/conversations?tab=all` (1) | 7 | khung chung (4) + `/api/chat/conversations?tab=all` (1) | 5 |
| `/profile` | khung chung (6) + `/api/user/overview` (0), `/api/user/privacy` (1), `/api/user/experience` (4) | 9 | khung chung (4) + `/api/user/overview` (1), `/api/user/privacy` (1), `/api/user/experience` (4), `/api/ranking/me` (6, do thẻ hạng của trang gọi) | 8 |
| `/ranking` | khung chung (6) + `/api/ranking?board=overall&period=all` (3) | 7 | khung chung (4) + `/api/ranking?board=overall&period=all` (3) | 5 |
| `/admin` | chưa đo: tài khoản thử không có quyền admin; đo ở L7 | | | |

## 5. Tab để yên

Cách đo: tab `/home` đã đăng nhập, không thao tác 10,3 phút, đếm request `fetch` phát sinh sau khi trang đã tải xong.

| Endpoint | Số lượt trong 10 phút (Trước) | Số lượt trong 10 phút (Sau) |
|---|---|---|
| `/api/auth/session` | 10 | 2 |
| `/api/chat/unread` (poll dự phòng 5 phút khi Pusher đang nối; sau khi sửa là `/api/user/badges?include=chat`) | 0 | 0 |
