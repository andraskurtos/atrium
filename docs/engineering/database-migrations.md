# Atrium — Database Migrations Guide

Atrium uses **Entity Framework Core 10** (`Npgsql.EntityFrameworkCore.PostgreSQL`) with code-first migrations stored in [`api/Atrium.Api/Data/Migrations/`](../../api/Atrium.Api/Data/Migrations/).

> **Keeping this list in sync:** Every new EF Core migration must be added to the table below (and verified with `MigrationModelTests`). `npm run check:docs` fails CI if any migration file in `api/Atrium.Api/Data/Migrations/` is missing from this guide.

## Current Migrations

| Migration ID | Summary |
| :--- | :--- |
| `20261125222000_InitialAuthAndAccounts` | Creates `users`, `user_preferences`, `refresh_sessions`, `invites`, and `agent_tokens`. |
| `20261126120000_AddCalendarsAndEvents` | Creates `calendars` and `calendar_events` (multi-calendar support, overlapping events, and idempotent `.ics` UID indexing). |
| `20261126150000_AddRecurrenceOverrides` | Adds `recurrence_master_id`, `recurrence_original_start_at`, `is_recurrence_exception_deleted`, and `ix_calendar_events_master_original_start` for recurring event series overrides and single-occurrence deletions. |
| `20261126180000_AddUniversityModule` | Adds `calendars.module` (`ix_calendars_user_module`) and creates `university_courses`, `university_course_activities`, and `university_activity_items` for the University courses, attendance, and dedicated calendar module. |
| `20261126230000_AddDailyTracker` | Creates `daily_check_items` (`ix_daily_check_items_user_date_sort`) and `daily_notes` (`ix_daily_notes_user_date`) for per-day checklists and auto-saving daily shortform notes. |
| `20261127120000_AddNotesVault` | Creates `note_folders`, `notes`, and `note_tags` for nested Markdown folders, YAML frontmatter tag indexing, optimistic concurrency, and per-note/folder AI agent access control. |
| `20261127140000_AddLinkedNotesAndAttachments` | Adds course/activity-item/calendar-event foreign keys to `notes` and creates `attachments` for linked PDFs, artifacts, and inline images. |
| `20261127160000_AddDailyNoteLink` | Adds `notes.daily_date` and unique index `ix_notes_daily_date_unique` so daily notes live inside the Notes vault. |
| `20261128120000_AddArtifactTextChunks` | Adds text-extraction metadata to `attachments` and creates `attachment_text_chunks` for indexed PDF/artifact text search. |
| `20261128140000_AddUserAiSettings` | Adds initial `ai_inference_url`, `ai_model`, and `ai_api_key_encrypted` columns to `user_preferences`. |
| `20261128153000_AddChatHistory` | Creates `chat_threads` and `chat_messages` for persisted AI assistant conversation history and course-scoped threads. |
| `20261128160000_AllowMultipleNotesPerUniversityItem` | Replaces `ix_notes_uni_item_unique` with non-unique `ix_notes_user_uni_item` so a single university lecture/item can have multiple linked notes. |
| `20261128170000_AddMultiProviderAiAndChatAttachments` | Creates `ai_providers`, `ai_models`, and `chat_attachments`, and adds `default_ai_model_id` / `default_vision_model_id` and web-search settings to `user_preferences`. |
| `20261128180000_AddUniversityQuizzes` | Creates `university_quizzes` for AI-generated and playable multiple-choice quizzes linked to courses or lectures. |
| `20261128220000_AddHouseholdAiSharing` | Adds `share_ai_config_with_household` and `use_owner_ai_config` flags to `user_preferences` for household-wide owner AI sharing. |
| `20261203140000_AddUniversityExplainers` | Creates `university_explainers` for interactive HTML Atelier explainers with revision history and chat iteration threads. |
| `20261204120000_AddUniversityGradingAndSignature` | Adds `final_grade_equation`, `grade_scale_json`, and `target_grade_label` to `university_courses`, signature/passing defaults to `university_course_activities`, and per-item grade columns to `university_activity_items`. |
| `20261204150000_AddUniversityFlashcards` | Creates `university_flashcard_decks` for swipeable AI-generated flashcard decks linked to courses, lectures, or learning topics. |
| `20261205120000_AddRecipesAndIngredients` | Creates `ingredients` (household canonical declarations), `recipes`, and `recipe_ingredients` synced with recipe Markdown notes. |
| `20261210120000_AddStructuredLearningAndMastery` | Creates `learning_curriculums`, `learning_modules`, `learning_topics`, `quiz_attempts`, `quiz_question_attempts`, and `topic_mastery_states`, and extends notes/attachments/quizzes/flashcards/explainers to link to curriculums and topics. |
| `20261211120000_AddLearnSessionsAndPages` | Creates `learn_sessions` and `learn_pages` for the guided split-view Learn textbook workspace, and adds `learn_page_index` / `learn_event_kind` to `chat_messages`. |
| `20261212120000_AddKnowledgeGraphAndNoteSync` | Creates `knowledge_concepts`, `knowledge_edges`, `knowledge_source_links`, `knowledge_concept_tombstones`, and `knowledge_extraction_jobs`, plus `default_fast_model_id`, `auto_extract_notes_to_graph`, and `sync_to_knowledge_graph` flags on notes/folders. |
| `20261214120000_AddNoteSketchesAndHandwrittenNotes` | Creates `note_sketches` and adds `note_kind` / `primary_sketch_id` to `notes` for stylus ink sketches, full-page handwritten notes, and Learn scratchpads. |
| `20261215120000_AddVoiceConfigPreferences` | Adds encrypted TTS (`tts_*`) and STT (`stt_*`) provider configuration columns to `user_preferences`. |
| `20261216120000_AddReadAloudScript` | Adds nullable `read_aloud_script` text columns to `learn_pages` and `notes` for natural spoken TTS scripts on generated textbook pages and notes. |
| `20261217120000_AddUniversityActivityItemCompletion` | Adds `is_completed` boolean column (default `false`) to `university_activity_items` for explicit Deadline completion tracking on homework and semester assignments. |
| `20261217120100_AddFsrsMasteryAndReviewLog` | Adds FSRS-5 state columns (`fsrs_stability`, `fsrs_difficulty`, `fsrs_state`, `fsrs_reps`, `fsrs_lapses`, `fsrs_last_review_at`) to `topic_mastery_states` with non-destructive SM-2 backfill, and creates the append-only `fsrs_review_logs` table. |
| `20261217120200_AddExamScopeAndTargetMastery` | Adds nullable `exam_scope_item_ids_json` and `exam_target_mastery_percent` columns to `university_activity_items` for customizable Exam Scope checklists and per-exam target Mastery overrides. |
| `20261217120300_AddDefaultNoteAgentVisibility` | Adds `default_allow_agent_read` boolean column (default `true`) to `user_preferences` for controlling whether newly created notes are visible to AI agents by default. |
| `20261218120000_AddEmailMailboxes` | Creates `email_mailboxes` (`ix_email_mailboxes_user_id`) for per-user IMAP mailbox connections with encrypted app passwords, SSL, and per-mailbox summaries/suggestions toggles. |
| `20261219120000_AddAgentProposals` | Creates `agent_proposals` (`ix_agent_proposals_user_id`, `ix_agent_proposals_user_id_status`) for the single proposal write path (source metadata, target type/id, JSON field changes, pending/approved/rejected status). |
| `20261220120000_AddEmailDigestsAndSettings` | Creates `email_digests` (`ix_email_digests_user_id`, unique `ix_email_digests_user_date_key`) for date-keyed derived digest summaries and `email_settings` (unique `ix_email_settings_user_id`) for the shared per-user digest/extraction schedules, last-run timestamps, importance window, and excluded categories. |
| `20261221120000_BackfillDefaultEmailExcludedCategories` | Data-only backfill: upgrades existing `email_settings.excluded_categories_json` rows still holding the old default (`newsletter`, `social`, `ad`) to also exclude the new `security` and `notification` categories by default. |
| `20261222120000_AddPushSubscriptions` | Creates `push_subscriptions` (`ix_push_subscriptions_user_id`, unique `ix_push_subscriptions_user_id_endpoint`) for per-device Web Push registrations. |
| `20261222150000_AddNotificationPreferences` | Adds the push-notification preference columns to `user_preferences`: master switch, six per-category toggles (all default `false`), repeat interval (`24` hours), local-time window (`08:00`–`22:00`), and exam/deadline horizons (`14` / `7` days). |
| `20261223120000_AddNotifications` | Creates `notifications` (`ix_notifications_user_id`, unique `ix_notifications_user_id_dedup_key`) for produced push notifications, dedup keys, and delivery state. |
| `20261224120000_AddCalendarEventAlerts` | Adds `alert` (boolean, default `false`) and `alert_lead_time` (integer minutes before start, default `30`) to `calendar_events`; recurring series store the flag/lead time on the recurrence master and instances inherit them. |
| `20261225120000_AddCalendarEventConcurrencyAndNoteFolderVersion` | Adds optimistic-concurrency `version` (integer, default `1`, concurrency token) and soft-delete tombstone `deleted_at` (nullable timestamptz) to `calendar_events`, and `version` (integer, default `1`, concurrency token) to `note_folders`. |

---

## Authoring New Migrations

1. Update entities under `api/Atrium.Api/Data/Entities/` and fluent configuration in `api/Atrium.Api/Data/AppDbContext.cs`.
2. Add a new timestamped migration under `api/Atrium.Api/Data/Migrations/` and update `AppDbContextModelSnapshot.cs` in lockstep.
3. Verify `MigrationModelTests` passes (`dotnet test api/Atrium.sln --filter MigrationModelTests`) — it catches any drift between `AppDbContext` and `AppDbContextModelSnapshot`.
4. Append the new migration row to the table above and run `npm run check:docs`.

---

## Option 1: Automatic Migration on Startup (Default)

By default, `Atrium:Database:AutoMigrate` is `true` in [`Program.cs`](../../api/Atrium.Api/Program.cs). Starting the API automatically runs `db.Database.MigrateAsync()` against PostgreSQL before serving requests:

- **Local development:**
  ```bash
  npm run dev
  ```
- **Docker Compose / self-hosted production (recommended safe upgrade):**
  ```bash
  ./scripts/update.sh
  ```
  *(Takes a verified pre-upgrade backup before `git pull` and `docker compose up -d --build`.)*

---

## Option 2: Apply Migrations Explicitly (Without Starting the Web Server)

### Local / `.env` Postgres
```bash
npm run db:migrate
```
Or directly via .NET CLI (providing your connection string via `.env` or environment variable):
```bash
ConnectionStrings__DefaultConnection="Host=127.0.0.1;Port=5433;Database=atrium;Username=atrium;Password=YOUR_PASSWORD" \
  dotnet run --project api/Atrium.Api/Atrium.Api.csproj -- --migrate
```

### Inside Docker Compose
```bash
docker compose exec atrium dotnet Atrium.Api.dll --migrate
```

---

## Option 3: Generate & Apply an Idempotent SQL Script (Manual DBA Review)

If you disable automatic migrations (`Atrium__Database__AutoMigrate=false`) or want to inspect the exact PostgreSQL DDL before running it:

1. **Generate the idempotent SQL script:**
   ```bash
   npm run db:migration-script > atrium-migrations.sql
   ```
   *(Or `dotnet run --project api/Atrium.Api/Atrium.Api.csproj -- --migration-script > atrium-migrations.sql`.)*

2. **Inspect `atrium-migrations.sql`**, then apply it to your PostgreSQL database:
   - **Docker Compose Postgres:**
     ```bash
     cat atrium-migrations.sql | docker compose exec -T postgres psql -U atrium -d atrium
     ```
   - **Direct `psql`:**
     ```bash
     psql "postgresql://atrium:YOUR_PASSWORD@127.0.0.1:5433/atrium" -f atrium-migrations.sql
     ```

Because the script checks `"__EFMigrationsHistory"` for each migration ID, it is safe to run against both brand-new databases and existing databases.

---

## Verifying Applied Migrations

Check the applied migrations recorded in PostgreSQL:
```bash
docker compose exec -T postgres psql -U atrium -d atrium \
  -c 'SELECT "MigrationId", "ProductVersion" FROM "__EFMigrationsHistory" ORDER BY "MigrationId";'
```
The output should include every migration ID listed in the **Current Migrations** table above.
