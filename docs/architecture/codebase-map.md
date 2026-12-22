# Atrium — Auto-Generated Codebase Map

> **DO NOT EDIT BY HAND.** Regenerate with `npm run gen:map` and verify with `npm run check:docs`.
> Designed for zero-guesswork navigation so contributors and AI agents load only the exact files needed.

## 1. Backend Domains (`api/Atrium.Api/`)

| Domain Folder | Source Files |
| :--- | :--- |
| `api/Atrium.Api/Auth/` | `AccountEndpoints.cs`, `AuthConstants.cs`, `AuthContracts.cs`, `AuthEndpoints.cs`, `AuthOptions.cs`, `ClaimsPrincipalExtensions.cs`, `CorsOptions.cs`, `HouseholdEndpoints.cs`, `JwtTokenService.cs`, `PatAuthenticationHandler.cs`, `RefreshCookieHelper.cs`, `SecretProtector.cs`, `TokenCrypto.cs`, `TokenEndpoints.cs` |
| `api/Atrium.Api/Calendar/` | `CalendarContracts.cs`, `CalendarEndpoints.cs`, `IcsParser.cs`, `RRuleExpander.cs` |
| `api/Atrium.Api/Chat/` | `AiConfigContracts.cs`, `AiConfigEndpoints.cs`, `AiConfigService.cs`, `ChatAttachmentService.cs`, `ChatContracts.cs`, `ChatEndpoints.cs`, `HtmlMarkdownConverter.cs`, `OpenAiChatService.cs`, `PlotRunnerOptions.cs`, `PlotRunnerService.cs`, `SafeHttpFetcher.cs`, `VoiceContracts.cs`, `VoiceEndpoints.cs`, `VoiceService.cs`, `WebToolsService.cs` |
| `api/Atrium.Api/Days/` | `DayContracts.cs`, `DayEndpoints.cs` |
| `api/Atrium.Api/Email/` | `EmailChangeExtractionService.cs`, `EmailChangeExtractionWorker.cs`, `EmailConstants.cs`, `EmailContracts.cs`, `EmailDigestContracts.cs`, `EmailDigestEndpoints.cs`, `EmailDigestService.cs`, `EmailDigestWorker.cs`, `EmailEndpoints.cs`, `EmailExtractionContracts.cs`, `EmailExtractionEndpoints.cs`, `EmailExtractionFields.cs`, `EmailExtractionMatcher.cs`, `EmailReadService.cs`, `EmailScheduleCalculator.cs`, `EmailSettingsMapper.cs`, `EmailUserTimeZone.cs`, `ImapConnectionService.cs`, `OpenAiStructuredJson.cs` |
| `api/Atrium.Api/Health/` | `IDatabaseHealthCheck.cs` |
| `api/Atrium.Api/Knowledge/` | `ArtifactTextExtractor.cs`, `ArtifactTextService.cs`, `KnowledgeContracts.cs`, `KnowledgeEndpoints.cs`, `KnowledgeReadService.cs`, `KnowledgeWriteService.cs` |
| `api/Atrium.Api/Learning/` | `ExamScopeResolver.cs`, `FsrsScheduler.cs`, `KnowledgeGraphContracts.cs`, `KnowledgeGraphEndpoints.cs`, `KnowledgeGraphExtractionSignal.cs`, `KnowledgeGraphExtractionWorker.cs`, `KnowledgeGraphExtractor.cs`, `KnowledgeGraphService.cs`, `LearnCitationSanitizer.cs`, `LearnContracts.cs`, `LearnEndpoints.cs`, `LearnHarnessService.cs`, `LearningContracts.cs`, `LearningEndpoints.cs`, `LearningService.cs`, `LearnScopeFilter.cs`, `LearnSessionService.cs`, `MasteryService.cs`, `ReviewQueueBuilder.cs` |
| `api/Atrium.Api/Mcp/` | `AtriumMcpTools.cs` |
| `api/Atrium.Api/Notes/` | `NoteContracts.cs`, `NoteEndpoints.cs`, `NoteFrontmatter.cs`, `NoteSketchContracts.cs`, `NoteSketchEndpoints.cs`, `NoteSketchService.cs` |
| `api/Atrium.Api/Notifications/` | `EmailDigestNotification.cs`, `EventNotificationPublisher.cs`, `INotificationTrigger.cs`, `IPushSender.cs`, `NotificationConstants.cs`, `NotificationDedupKeys.cs`, `NotificationDeliveryService.cs`, `NotificationDispatcher.cs`, `NotificationLimits.cs`, `NotificationScheduleCalculator.cs`, `PushContracts.cs`, `PushEndpoints.cs`, `PushOptions.cs`, `PushSubscriptionService.cs`, `WebPushSender.cs` |
| `api/Atrium.Api/Proposals/` | `ProposalContracts.cs`, `ProposalEndpoints.cs`, `ProposalService.cs` |
| `api/Atrium.Api/Recipes/` | `RecipeContracts.cs`, `RecipeEndpoints.cs`, `RecipeMarkdownSync.cs`, `RecipeService.cs` |
| `api/Atrium.Api/Storage/` | `AttachmentContracts.cs`, `AttachmentEndpoints.cs`, `IAttachmentStorage.cs`, `StorageOptions.cs` |
| `api/Atrium.Api/Sync/` | `SyncContracts.cs`, `SyncEndpoints.cs` |
| `api/Atrium.Api/University/` | `ExplainerContracts.cs`, `ExplainerEndpoints.cs`, `FlashcardContracts.cs`, `FlashcardEndpoints.cs`, `QuizContracts.cs`, `QuizEndpoints.cs`, `UniversityAttendanceCalculator.cs`, `UniversityContracts.cs`, `UniversityEndpoints.cs`, `UniversityGradeCalculator.cs` |

## 2. API Route Inventory

### `api/Atrium.Api/Auth/AccountEndpoints.cs`
- `GET /api/account/me`
- `PUT /api/account/profile`
- `PUT /api/account/preferences`
- `POST /api/account/password`
- `GET /api/account/sessions`
- `DELETE /api/account/sessions/{id:guid}`
- `POST /api/account/sessions/revoke-others`

### `api/Atrium.Api/Auth/AuthEndpoints.cs`
- `GET /api/auth/status`
- `POST /api/auth/setup`
- `POST /api/auth/login`
- `POST /api/auth/register`
- `POST /api/auth/refresh`
- `POST /api/auth/logout`
- `POST /api/auth/native/login`
- `POST /api/auth/native/refresh`
- `POST /api/auth/native/logout`

### `api/Atrium.Api/Auth/HouseholdEndpoints.cs`
- `GET /api/account/invites`
- `POST /api/account/invites`
- `DELETE /api/account/invites/{id:guid}`
- `GET /api/account/members`
- `PATCH /api/account/members/{id:guid}`
- `DELETE /api/account/members/{id:guid}`

### `api/Atrium.Api/Auth/TokenEndpoints.cs`
- `GET /api/account/tokens`
- `POST /api/account/tokens`
- `DELETE /api/account/tokens/{id:guid}`
- `GET /api/agent/whoami`

### `api/Atrium.Api/Calendar/CalendarEndpoints.cs`
- `GET /api/calendars`
- `GET /api/calendars/{id:guid}`
- `POST /api/calendars`
- `PUT /api/calendars/{id:guid}`
- `DELETE /api/calendars/{id:guid}`
- `POST /api/calendars/{id:guid}/import/ics`
- `POST /api/calendars/import/ics`
- `GET /api/calendars/{id:guid}/export/ics`
- `GET /api/events`
- `GET /api/events/{id:guid}`
- `POST /api/events`
- `PUT /api/events/{id:guid}`
- `DELETE /api/events/{id:guid}`

### `api/Atrium.Api/Chat/AiConfigEndpoints.cs`
- `GET /api/ai/config`
- `POST /api/ai/providers`
- `PUT /api/ai/providers/{id:guid}`
- `DELETE /api/ai/providers/{id:guid}`
- `POST /api/ai/providers/{id:guid}/discover-models`
- `POST /api/ai/models`
- `PUT /api/ai/models/{id:guid}`
- `DELETE /api/ai/models/{id:guid}`
- `PUT /api/ai/sharing`
- `PUT /api/ai/defaults`

### `api/Atrium.Api/Chat/ChatEndpoints.cs`
- `GET /api/chat/threads`
- `GET /api/chat/threads/{id:guid}`
- `DELETE /api/chat/threads/{id:guid}`
- `POST /api/chat/attachments`
- `GET /api/chat/attachments/{id:guid}`
- `POST /api/chat/stream`

### `api/Atrium.Api/Chat/VoiceEndpoints.cs`
- `GET /api/voice/config`
- `PUT /api/voice/config`
- `GET /api/voice/elevenlabs/voices`
- `POST /api/voice/speak`
- `POST /api/voice/transcribe`

### `api/Atrium.Api/Days/DayEndpoints.cs`
- `GET /api/days/{date}`
- `POST /api/days/{date}/checklist`
- `PUT /api/days/checklist/{id:guid}`
- `DELETE /api/days/checklist/{id:guid}`
- `PUT /api/days/{date}/note`

### `api/Atrium.Api/Email/EmailDigestEndpoints.cs`
- `GET /api/email/digests/{date}`
- `GET /api/email/digests`
- `POST /api/email/digests/run`
- `GET /api/email/settings`
- `PUT /api/email/settings`

### `api/Atrium.Api/Email/EmailEndpoints.cs`
- `GET /api/email/mailboxes`
- `POST /api/email/mailboxes`
- `PUT /api/email/mailboxes/{id:guid}`
- `DELETE /api/email/mailboxes/{id:guid}`
- `POST /api/email/mailboxes/{id:guid}/test`
- `POST /api/email/mailboxes/test`

### `api/Atrium.Api/Email/EmailExtractionEndpoints.cs`
- `POST /api/email/workflows/extraction/run`

### `api/Atrium.Api/Knowledge/KnowledgeEndpoints.cs`
- `GET /api/attachments/{id:guid}/text`
- `GET /api/knowledge/search`

### `api/Atrium.Api/Learning/KnowledgeGraphEndpoints.cs`
- `GET /api/learning/graph`
- `GET /api/learning/graph/concepts/{id:guid}`
- `GET /api/learning/graph/query`
- `POST /api/learning/graph/concepts`
- `PATCH /api/learning/graph/concepts/{id:guid}`
- `POST /api/learning/graph/concepts/{sourceId:guid}/merge/{targetId:guid}`
- `DELETE /api/learning/graph/concepts/{id:guid}`
- `POST /api/learning/graph/edges`
- `DELETE /api/learning/graph/edges/{id:guid}`
- `GET /api/learning/graph/tombstones`
- `DELETE /api/learning/graph/tombstones/{id:guid}`
- `GET /api/learning/graph/settings`
- `PUT /api/learning/graph/settings`
- `POST /api/learning/graph/sync-notes`

### `api/Atrium.Api/Learning/LearnEndpoints.cs`
- `POST /api/learn/sessions`
- `GET /api/learn/sessions`
- `GET /api/learn/sessions/{id:guid}`
- `PATCH /api/learn/sessions/{id:guid}/page`
- `DELETE /api/learn/sessions/{id:guid}`
- `POST /api/learn/sessions/{id:guid}/stream`
- `POST /api/learn/sessions/{id:guid}/quiz-result`

### `api/Atrium.Api/Learning/LearningEndpoints.cs`
- `GET /api/learning/curriculums`
- `POST /api/learning/curriculums`
- `GET /api/learning/curriculums/{id:guid}`
- `PUT /api/learning/curriculums/{id:guid}`
- `DELETE /api/learning/curriculums/{id:guid}`
- `POST /api/learning/curriculums/{id:guid}/modules`
- `PUT /api/learning/modules/{id:guid}`
- `DELETE /api/learning/modules/{id:guid}`
- `POST /api/learning/modules/{id:guid}/topics`
- `PUT /api/learning/topics/{id:guid}`
- `DELETE /api/learning/topics/{id:guid}`
- `GET /api/learning/recommendations`
- `GET /api/learning/study-next`

### `api/Atrium.Api/Notes/NoteEndpoints.cs`
- `GET /api/notes/tree`
- `GET /api/notes`
- `GET /api/notes/{id:guid}`
- `POST /api/notes/folders`
- `PUT /api/notes/folders/{id:guid}`
- `DELETE /api/notes/folders/{id:guid}`
- `POST /api/notes`
- `POST /api/notes/linked`
- `PUT /api/notes/{id:guid}`
- `DELETE /api/notes/{id:guid}`

### `api/Atrium.Api/Notes/NoteSketchEndpoints.cs`
- `POST /api/notes/sketches`
- `GET /api/notes/sketches/{id:guid}`
- `PUT /api/notes/sketches/{id:guid}`
- `DELETE /api/notes/sketches/{id:guid}`
- `GET /api/notes/sketches/{id:guid}/preview`
- `GET /api/learn/sessions/{id:guid}/scratchpad`
- `PUT /api/learn/sessions/{id:guid}/scratchpad`
- `POST /api/ai/transcribe-handwriting`

### `api/Atrium.Api/Notifications/PushEndpoints.cs`
- `GET /api/push/public-key`
- `GET /api/push/subscriptions`
- `POST /api/push/subscriptions`
- `DELETE /api/push/subscriptions/{id:guid}`
- `POST /api/push/test`

### `api/Atrium.Api/Program.cs`
- `GET /api/health`

### `api/Atrium.Api/Proposals/ProposalEndpoints.cs`
- `GET /api/proposals`
- `POST /api/proposals/{id:guid}/approve`
- `POST /api/proposals/{id:guid}/reject`

### `api/Atrium.Api/Recipes/RecipeEndpoints.cs`
- `GET /api/ingredients`
- `POST /api/ingredients`
- `PUT /api/ingredients/{id:guid}`
- `DELETE /api/ingredients/{id:guid}`
- `GET /api/recipes`
- `GET /api/recipes/{id:guid}`
- `GET /api/recipes/by-note/{noteId:guid}`
- `POST /api/recipes`
- `PUT /api/recipes/{id:guid}`
- `DELETE /api/recipes/{id:guid}`

### `api/Atrium.Api/Storage/AttachmentEndpoints.cs`
- `POST /api/attachments`
- `GET /api/attachments/{id:guid}/meta`
- `GET /api/attachments`
- `GET /api/attachments/{id:guid}`
- `DELETE /api/attachments/{id:guid}`

### `api/Atrium.Api/Sync/SyncEndpoints.cs`
- `GET /api/sync/changes`

### `api/Atrium.Api/University/ExplainerEndpoints.cs`
- `GET /api/university/courses/{courseId:guid}/explainers`
- `GET /api/learning/curriculums/{curriculumId:guid}/explainers`
- `GET /api/explainers/general`
- `GET /api/university/explainers/{id:guid}`
- `POST /api/university/explainers/{id:guid}/restore`
- `DELETE /api/university/explainers/{id:guid}`

### `api/Atrium.Api/University/FlashcardEndpoints.cs`
- `GET /api/university/courses/{courseId:guid}/flashcards`
- `GET /api/university/flashcards/{id:guid}`
- `POST /api/university/flashcards/{id:guid}/attempt`
- `DELETE /api/university/flashcards/{id:guid}`
- `GET /api/flashcards`
- `GET /api/flashcards/{id:guid}`
- `POST /api/flashcards/{id:guid}/attempt`
- `DELETE /api/flashcards/{id:guid}`

### `api/Atrium.Api/University/QuizEndpoints.cs`
- `GET /api/university/courses/{courseId:guid}/quizzes`
- `GET /api/university/quizzes/{id:guid}`
- `POST /api/university/quizzes/{id:guid}/attempt`
- `DELETE /api/university/quizzes/{id:guid}`
- `GET /api/quizzes`
- `GET /api/quizzes/{id:guid}`
- `POST /api/quizzes/{id:guid}/attempt`
- `GET /api/quizzes/{id:guid}/attempts`
- `POST /api/quizzes/{id:guid}/attempts/{attemptId:guid}/flashcards-from-misses`
- `DELETE /api/quizzes/{id:guid}`

### `api/Atrium.Api/University/UniversityEndpoints.cs`
- `GET /api/university/workspace`
- `GET /api/university/courses`
- `GET /api/university/courses/{courseId:guid}`
- `GET /api/university/courses/{courseId:guid}/exam-readiness`
- `GET /api/university/items/{itemId:guid}/exam-scope`
- `PUT /api/university/items/{itemId:guid}/exam-scope`
- `GET /api/university/deadlines`
- `POST /api/university/courses`
- `PUT /api/university/courses/{courseId:guid}`
- `PATCH /api/university/courses/{courseId:guid}/grading`
- `DELETE /api/university/courses/{courseId:guid}`
- `POST /api/university/courses/{courseId:guid}/activities`
- `PUT /api/university/activities/{activityId:guid}`
- `DELETE /api/university/activities/{activityId:guid}`
- `POST /api/university/activities/{activityId:guid}/items`
- `POST /api/university/activities/{activityId:guid}/items/generate-series`
- `PUT /api/university/items/{itemId:guid}`
- `PATCH /api/university/items/{itemId:guid}/grade`
- `PATCH /api/university/items/{itemId:guid}/attendance`
- `PATCH /api/university/items/{itemId:guid}/completion`
- `DELETE /api/university/items/{itemId:guid}`

## 3. EF Core Entities (`api/Atrium.Api/Data/Entities/`)

| Domain Folder | Entities |
| :--- | :--- |
| `Data/Entities/Auth/` | `AgentToken`, `Invite`, `RefreshSession`, `User`, `UserPreferences` |
| `Data/Entities/Calendar/` | `CalendarEvent`, `UserCalendar` |
| `Data/Entities/Chat/` | `AiModel`, `AiProvider`, `ChatAttachment`, `ChatMessageEntity`, `ChatThread` |
| `Data/Entities/Days/` | `DailyCheckItem`, `DailyNote` |
| `Data/Entities/Email/` | `EmailDigest`, `EmailMailbox`, `EmailSettings` |
| `Data/Entities/Knowledge/` | `Attachment`, `AttachmentTextChunk`, `KnowledgeConcept`, `KnowledgeConceptTombstone`, `KnowledgeEdge`, `KnowledgeExtractionJob`, `KnowledgeSourceLink` |
| `Data/Entities/Learning/` | `FsrsReviewLog`, `LearningCurriculum`, `LearningModule`, `LearningTopic`, `LearnPage`, `LearnSession`, `QuizAttempt`, `QuizQuestionAttempt`, `TopicMasteryState` |
| `Data/Entities/Notes/` | `Note`, `NoteFolder`, `NoteSketch`, `NoteTag` |
| `Data/Entities/Notifications/` | `Notification`, `PushSubscription` |
| `Data/Entities/Proposals/` | `AgentProposal` |
| `Data/Entities/Recipes/` | `Ingredient`, `Recipe`, `RecipeIngredient` |
| `Data/Entities/University/` | `UniversityActivityItem`, `UniversityCourse`, `UniversityCourseActivity`, `UniversityExplainer`, `UniversityFlashcardDeck`, `UniversityQuiz` |

## 4. EF Core Migrations (38 total)

- `20261125222000_InitialAuthAndAccounts`
- `20261126120000_AddCalendarsAndEvents`
- `20261126150000_AddRecurrenceOverrides`
- `20261126180000_AddUniversityModule`
- `20261126230000_AddDailyTracker`
- `20261127120000_AddNotesVault`
- `20261127140000_AddLinkedNotesAndAttachments`
- `20261127160000_AddDailyNoteLink`
- `20261128120000_AddArtifactTextChunks`
- `20261128140000_AddUserAiSettings`
- `20261128153000_AddChatHistory`
- `20261128160000_AllowMultipleNotesPerUniversityItem`
- `20261128170000_AddMultiProviderAiAndChatAttachments`
- `20261128180000_AddUniversityQuizzes`
- `20261128220000_AddHouseholdAiSharing`
- `20261203140000_AddUniversityExplainers`
- `20261204120000_AddUniversityGradingAndSignature`
- `20261204150000_AddUniversityFlashcards`
- `20261205120000_AddRecipesAndIngredients`
- `20261210120000_AddStructuredLearningAndMastery`
- `20261211120000_AddLearnSessionsAndPages`
- `20261212120000_AddKnowledgeGraphAndNoteSync`
- `20261214120000_AddNoteSketchesAndHandwrittenNotes`
- `20261215120000_AddVoiceConfigPreferences`
- `20261216120000_AddReadAloudScript`
- `20261217120000_AddUniversityActivityItemCompletion`
- `20261217120100_AddFsrsMasteryAndReviewLog`
- `20261217120200_AddExamScopeAndTargetMastery`
- `20261217120300_AddDefaultNoteAgentVisibility`
- `20261218120000_AddEmailMailboxes`
- `20261219120000_AddAgentProposals`
- `20261220120000_AddEmailDigestsAndSettings`
- `20261221120000_BackfillDefaultEmailExcludedCategories`
- `20261222120000_AddPushSubscriptions`
- `20261222150000_AddNotificationPreferences`
- `20261223120000_AddNotifications`
- `20261224120000_AddCalendarEventAlerts`
- `20261225120000_AddCalendarEventConcurrencyAndNoteFolderVersion`

## 5. MCP Server Tools (32 tools on `/mcp`)

| Tool Name | Mode |
| :--- | :--- |
| `get_day` | read-only |
| `list_events` | read-only |
| `list_courses` | read-only |
| `get_course` | read-only |
| `list_curriculums` | read-only |
| `get_curriculum` | read-only |
| `get_review_recommendations` | read-only |
| `query_knowledge_graph` | read-only |
| `list_notes_tree` | read-only |
| `read_note` | read-only |
| `list_artifacts` | read-only |
| `read_artifact_text` | read-only |
| `search_knowledge` | read-only |
| `create_note` | write |
| `update_note` | write |
| `extract_pdf_images` | write |
| `create_checklist_item` | write |
| `toggle_checklist_item` | write |
| `create_event` | write |
| `create_course` | write |
| `create_activity` | write |
| `create_activity_item` | write |
| `create_activity_items` | write |
| `create_curriculum` | write |
| `update_curriculum_structure` | write |
| `create_quiz` | write |
| `create_flashcards` | write |
| `list_ingredients` | read-only |
| `list_recipes` | read-only |
| `get_recipe` | read-only |
| `create_recipe` | write |
| `update_recipe` | write |

## 6. Allowed Agent PAT Scopes (`api/Atrium.Api/Auth/AuthConstants.cs`)

`calendar:read` · `calendar:propose` · `calendar:write` · `tasks:read` · `tasks:propose` · `tasks:write` · `vault:read` · `notes:read` · `notes:write` · `university:read` · `university:propose` · `university:write` · `learning:read` · `learning:write`

## 7. Frontend Features (`web/src/features/`)

| Feature Folder | Files |
| :--- | :--- |
| `web/src/features/account/` | `AccountPage.tsx`, `authClient.ts`, `AuthScreen.tsx`, `authStrategy.ts`, `nativeAuthStrategy.ts`, `notificationPreferences.ts`, `NotificationPreferencesCard.tsx`, `passwordRules.ts`, `PasswordRules.tsx` |
| `web/src/features/calendar/` | `calendarAlertHelpers.ts`, `CalendarCard.tsx`, `calendarClient.ts`, `CalendarExpandedShell.tsx`, `calendarGridHelpers.ts`, `CalendarMonthGrid.tsx`, `EventAlertField.tsx` |
| `web/src/features/chat/` | `aiConfigClient.ts`, `chatClient.ts`, `ChatComposer.tsx`, `ChatMessageBubble.tsx`, `chatModeHelpers.ts`, `ChatOptionsMenu.tsx`, `ChatSidebar.tsx`, `useChatAttachments.ts`, `useVoice.ts`, `voiceClient.ts`, `voiceHelpers.ts`, `VoiceSettingsCard.tsx` |
| `web/src/features/dashboard/` | `AgentProposalsCard.tsx`, `bentoDashboardHelpers.ts`, `ChecklistCard.tsx`, `DailyNoteCard.tsx`, `dayClient.ts`, `LocalStatusCard.tsx`, `NotesCard.tsx`, `QuickCapture.tsx`, `StudyNextCard.tsx`, `studyNextHelpers.ts`, `TodayProgressRing.tsx`, `TodayTimelineCard.tsx`, `VaultCard.tsx` |
| `web/src/features/email/` | `digestHelpers.ts`, `emailClient.ts`, `EmailDigestCard.tsx`, `EmailDigestScheduleCard.tsx`, `EmailExtractionScheduleCard.tsx`, `emailHelpers.ts`, `EmailSettingsCard.tsx`, `EmailSummariesPage.tsx`, `extractionHelpers.ts`, `ProposalBadge.tsx`, `proposalHelpers.ts`, `proposalsClient.ts`, `scheduleHelpers.ts`, `usePendingProposals.ts` |
| `web/src/features/learning/` | `CurriculumFormModal.tsx`, `knowledgeGraphClient.ts`, `knowledgeGraphHelpers.ts`, `KnowledgeMapView.tsx`, `learnClient.ts`, `learnHelpers.ts`, `learningClient.ts`, `learningHelpers.ts`, `LearningPage.tsx`, `LearnMobileHeader.ts`, `LearnMobileOverflowSheet.tsx`, `learnMobileSheet.ts`, `LearnPageGenerationControls.ts`, `LearnScratchpadMobileDialog.tsx`, `LearnScratchpadPane.tsx`, `LearnSourcePickerModal.tsx`, `LearnStagePills.tsx`, `LearnStudyPlanDrawer.tsx`, `LearnTextbookFooter.tsx`, `LearnTutorQaPane.tsx`, `LearnWorkspace.tsx`, `ModuleFormModal.tsx`, `TopicFormModal.tsx` |
| `web/src/features/notes/` | `attachmentsClient.ts`, `fileDrop.ts`, `frontmatter.ts`, `InkCanvas.tsx`, `inkEngine.ts`, `keyedTaskQueue.ts`, `MarkdownAttachmentImage.tsx`, `markdownCommands.ts`, `MarkdownEditor.tsx`, `markdownLinks.ts`, `markdownLivePreview.ts`, `markdownReading.ts`, `markdownScanning.ts`, `markdownUtils.ts`, `noteCitations.ts`, `NotePropertiesBar.tsx`, `notesClient.ts`, `NoteSourcesFooter.tsx`, `NotesPage.tsx`, `notesPayload.ts`, `NotesSidebar.tsx`, `NotesSidebarSection.tsx`, `NotesToolbarCollapse.tsx`, `notesTreeExpand.ts`, `NotesTreeRow.tsx`, `noteWikilinks.ts`, `persistedBoolean.ts`, `ReadAloudScriptPanel.tsx`, `ReadingMarkdown.tsx`, `RecipeIngredientsPanel.tsx`, `recipesClient.ts`, `sketchClient.ts`, `SplitPanes.tsx`, `useFileDropUpload.ts`, `usePersistedBoolean.ts` |
| `web/src/features/notifications/` | `notificationRoutes.ts`, `pushClient.ts`, `pushHelpers.ts`, `PushNotificationsCard.tsx` |
| `web/src/features/offline/` | `conflictResolution.ts`, `ConflictResolutionDialog.tsx`, `conflicts.ts`, `draftReconciliation.ts`, `entityAdapters.ts`, `indexedDbStorage.ts`, `mirrorSync.ts`, `OfflineBanner.tsx`, `OfflineFeatureGate.tsx`, `offlineScope.ts`, `OfflineStatus.tsx`, `optimisticMutations.ts`, `outbox.ts`, `recurrence.ts`, `repository.ts`, `runtime.ts`, `sessionMarker.ts`, `sessionRecovery.ts`, `storage.ts`, `syncEngine.ts`, `SyncStatusBadge.tsx`, `syncTransport.ts`, `syncTriggers.ts`, `types.ts`, `useConflictResolutionDialog.ts`, `useOfflineSyncStatus.ts` |
| `web/src/features/study/` | `explainerClient.ts`, `ExplainerGeneratorModal.tsx`, `explainerHtml.ts`, `explainerShell.ts`, `ExplainerViewerModal.tsx`, `flashcardClient.ts`, `FlashcardGeneratorModal.tsx`, `FlashcardPlayerModal.tsx`, `InlineExplainerFrame.tsx`, `quizClient.ts`, `QuizGeneratorModal.tsx`, `QuizPlayerModal.tsx`, `staticSvgFigure.ts`, `StaticSvgFigure.tsx`, `StudyGeneratorModal.tsx`, `svgSanitizer.ts`, `useStudyActivityLauncher.tsx` |
| `web/src/features/university/` | `ActivityFormModal.tsx`, `CourseFormModal.tsx`, `CourseGradingCard.tsx`, `CourseGradingModal.tsx`, `ExamScopeModal.tsx`, `GenerateSeriesModal.tsx`, `ItemFormModal.tsx`, `ItemGradeModal.tsx`, `UniversityCalendarCard.tsx`, `universityClient.ts`, `universityFormHelpers.ts`, `UniversityPage.tsx`, `UniversityTileCard.tsx` |

## 8. Frontend Shared Primitives, Types & CSS Cascade

- **Shared (`web/src/shared/`):** `apiBase.ts`, `components/CommandPalette.tsx`, `components/DialogHeader.tsx`, `components/FormField.tsx`, `components/FormFooter.tsx`, `components/FormGrid.tsx`, `components/iconGlyphs.ts`, `components/Icons.tsx`, `components/InlineConfirm.tsx`, `components/MobileActionSheet.tsx`, `components/MobileDepthPager.tsx`, `components/MobileTabBar.tsx`, `components/SecretField.tsx`, `components/SegmentedToggle.tsx`, `components/SplitView.ts`, `components/TimeInput.tsx`, `components/TopBar.tsx`, `hooks/useApiHealth.ts`, `hooks/useBusyIds.ts`, `hooks/useConfirmTarget.ts`, `hooks/useIsMobileViewport.ts`, `hooks/useNativeDialog.ts`, `hooks/useScopedLoad.ts`, `hooks/useSubmitAction.ts`, `hooks/useTheme.ts`, `hooks/useVisualViewport.ts`, `i18n/en.ts`, `i18n/hu.ts`, `i18n/index.tsx`, `i18n/types.ts`, `lib/dateTime.ts`, `lib/dialogDismiss.ts`, `lib/errorMessage.ts`, `lib/joinClasses.ts`, `lib/mobileDepthPager.ts`, `lib/mobileViewport.ts`
- **Domain Types (`web/src/types/`):** `account.ts`, `ai.ts`, `atrium.ts`, `calendar.ts`, `core.ts`, `email.ts`, `knowledgeGraph.ts`, `learning.ts`, `notes.ts`, `recipes.ts`, `study.ts`, `university.ts`
- **CSS Cascade Order (`web/src/styles.css` — keep `mobile-guard.css` LAST):**
  1. `web/src/styles/base.css`
  1. `web/src/styles/split-view.css`
  1. `web/src/styles/shell.css`
  1. `web/src/styles/account.css`
  1. `web/src/styles/calendar.css`
  1. `web/src/styles/university-courses.css`
  1. `web/src/styles/university-modals.css`
  1. `web/src/styles/days.css`
  1. `web/src/styles/notes-layout.css`
  1. `web/src/styles/notes-editor.css`
  1. `web/src/styles/chat.css`
  1. `web/src/styles/study-quizzes.css`
  1. `web/src/styles/study-explainers.css`
  1. `web/src/styles/notes-citations-wikilinks.css`
  1. `web/src/styles/learning-hub.css`
  1. `web/src/styles/learning-workspace.css`
  1. `web/src/styles/recipes.css`
  1. `web/src/styles/knowledge-graph.css`
  1. `web/src/styles/ink.css`
  1. `web/src/styles/voice.css`
  1. `web/src/styles/email.css`
  1. `web/src/styles/mobile-pager.css`
  1. `web/src/styles/offline.css`
  1. `web/src/styles/mobile-guard.css`

## 9. Test Suites

- **Backend (`api/Atrium.Api.Tests/`, 59 suites):** `AccountAndTokensTests.cs`, `AgentProposalsTests.cs`, `AiConfigAndAttachmentsTests.cs`, `ArtifactTextExtractionTests.cs`, `AttachmentEndpointsTests.cs`, `AuthFlowTests.cs`, `CalendarEndpointsTests.cs`, `CalendarEventTriggerTests.cs`, `ChatEndpointsTests.cs`, `ClientGeneratedIdTests.cs`, `DayEndpointsTests.cs`, `DeadlineTriggerTests.cs`, `EmailChangeExtractionTests.cs`, `EmailDigestTests.cs`, `EmailDigestTriggerTests.cs`, `EmailMailboxTests.cs`, `EmailReadChatTests.cs`, `EmailScheduleCalculatorTests.cs`, `ExamRiskTriggerTests.cs`, `ExamScopeAndReadinessTests.cs`, `ExplainerEndpointsTests.cs`, `FlashcardTests.cs`, `FsrsSchedulerTests.cs`, `HealthEndpointTests.cs`, `HouseholdInvitesAndMembersTests.cs`, `IcsParserTests.cs`, `KnowledgeAndMcpTests.cs`, `KnowledgeGraphExtractionTests.cs`, `KnowledgeGraphServiceTests.cs`, `KnowledgeGraphToolsAndMcpTests.cs`, `LearnHarnessServiceTests.cs`, `LearningAiAndMcpTests.cs`, `LearningEndpointsTests.cs`, `LearnSessionEndpointsTests.cs`, `LinkedNoteEndpointsTests.cs`, `MasteryAndQuizAttemptsTests.cs`, `MigrationModelTests.cs`, `NativeAuthTests.cs`, `NoteEndpointsTests.cs`, `NoteSketchTests.cs`, `NotificationDispatcherTests.cs`, `NotificationScheduleCalculatorTests.cs`, `PlotRunnerTests.cs`, `ProposalNotificationTests.cs`, `PushDeliveryTests.cs`, `QuizTests.cs`, `RecipeEndpointsTests.cs`, `RecurringEventsTests.cs`, `ReviewQueueAndWholeExamTests.cs`, `RRuleExpanderTests.cs`, `StartupSecurityTests.cs`, `StaticSpaServingTests.cs`, `StudyNextEndpointsTests.cs`, `SyncEndpointsTests.cs`, `UniversityAttendanceCalculatorTests.cs`, `UniversityEndpointsTests.cs`, `UniversityGradeCalculatorTests.cs`, `VoiceEndpointsTests.cs`, `WebToolsTests.cs`
- **Frontend (`web/tests/`, 67 suites):** `account-auth-botanical.test.mjs`, `auth-strategy.test.mjs`, `bento-dashboard.test.mjs`, `botanical-tokens.test.mjs`, `calendar-alert-helpers.test.mjs`, `calendar-grid-helpers.test.mjs`, `calendar-notes-botanical.test.mjs`, `chat-composer.test.mjs`, `desktop-chat-mode.test.mjs`, `email-digest-card-helpers.test.mjs`, `email-digest-helpers.test.mjs`, `email-extraction-helpers.test.mjs`, `email-helpers.test.mjs`, `email-proposals.test.mjs`, `email-schedule-helpers.test.mjs`, `error-message.test.mjs`, `explainer-and-svg.test.mjs`, `form-modal-extraction.test.mjs`, `form-primitives.test.mjs`, `ink-engine.test.mjs`, `inline-confirm.test.mjs`, `knowledge-graph.test.mjs`, `learn-harness.test.mjs`, `learn-header-controls.test.mjs`, `learn-mobile-header.test.mjs`, `learning-core.test.mjs`, `markdown-notes.test.mjs`, `markdown-scanning.test.mjs`, `mobile-depth-pager.test.mjs`, `mobile-targets-config.test.mjs`, `mobile-ui.test.mjs`, `native-auth-strategy.test.mjs`, `note-citations.test.mjs`, `note-wikilinks.test.mjs`, `notes-client.test.mjs`, `notes-helpers.test.mjs`, `notes-tree-expand.test.mjs`, `notification-preferences.test.mjs`, `notification-routes.test.mjs`, `offline-calendar-events.test.mjs`, `offline-conflict-resolution.test.mjs`, `offline-conflict-ui.test.mjs`, `offline-drafts.test.mjs`, `offline-local-mutations.test.mjs`, `offline-mirror-sync.test.mjs`, `offline-outbox.test.mjs`, `offline-recurrence.test.mjs`, `offline-repository.test.mjs`, `offline-scope.test.mjs`, `offline-session-recovery.test.mjs`, `offline-session.test.mjs`, `offline-sync-engine.test.mjs`, `offline-sync-triggers.test.mjs`, `password-rules.test.mjs`, `proposal-badge-helpers.test.mjs`, `push-helpers.test.mjs`, `push-sw.test.mjs`, `shared-action-helpers.test.mjs`, `shared-date-time.test.mjs`, `shared-dialog-primitives.test.mjs`, `shared-hooks.test.mjs`, `shared-primitives-guard.test.mjs`, `split-view.test.mjs`, `study-generator-modal.test.mjs`, `study-next.test.mjs`, `university-learning-study.test.mjs`, `voice-helpers.test.mjs`
- **Plot Runner (`plot-runner/`):** `test_plot_runner.py`
- **Repo Scripts (`scripts/`):** `check-docs.test.mjs`, `check-suppressions.test.mjs`

## 10. Large-File Hotspots (> 1500 lines — Use `rg -n` Before Reading!)

- `api/Atrium.Api/Calendar/CalendarEndpoints.cs`
- `api/Atrium.Api/Chat/OpenAiChatService.cs`
- `api/Atrium.Api/Data/AppDbContext.cs`
- `api/Atrium.Api/Knowledge/KnowledgeReadService.cs`
- `api/Atrium.Api/Knowledge/KnowledgeWriteService.cs`
- `api/Atrium.Api/Learning/KnowledgeGraphService.cs`
- `api/Atrium.Api/Learning/LearnHarnessService.cs`
- `api/Atrium.Api/Learning/LearningService.cs`
- `api/Atrium.Api/Notes/NoteEndpoints.cs`
- `api/Atrium.Api/University/UniversityEndpoints.cs`
- `web/src/App.tsx`
- `web/src/features/account/AccountPage.tsx`
- `web/src/features/calendar/CalendarCard.tsx`
- `web/src/features/learning/LearningPage.tsx`
- `web/src/features/learning/LearnWorkspace.tsx`
- `web/src/features/notes/NotesPage.tsx`
- `web/src/features/notes/NotesSidebar.tsx`
- `web/src/features/university/UniversityPage.tsx`
