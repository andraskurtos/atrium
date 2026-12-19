using Atrium.Api.Attachments;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Notes;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class MigrationModelTests
{
    private const string DummyNpgsqlConnection =
        "Host=127.0.0.1;Port=5433;Database=atrium_design_check;Username=atrium;Password=test";

    [Fact]
    public void NpgsqlModel_HasNoPendingModelChanges_AgainstMigrationSnapshot()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(DummyNpgsqlConnection)
            .Options;

        using var db = new AppDbContext(options);

        Assert.False(db.Database.HasPendingModelChanges());
    }

    [Fact]
    public void IdempotentMigrationScript_ContainsCalendarsAndEventsTablesAndIndexes()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(DummyNpgsqlConnection)
            .Options;

        using var db = new AppDbContext(options);
        var migrator = db.Database.GetInfrastructure().GetRequiredService<IMigrator>();
        var sql = migrator.GenerateScript(
            fromMigration: null,
            toMigration: null,
            options: MigrationsSqlGenerationOptions.Idempotent);

        Assert.Contains("20261125222000_InitialAuthAndAccounts", sql, StringComparison.Ordinal);
        Assert.Contains("20261126120000_AddCalendarsAndEvents", sql, StringComparison.Ordinal);
        Assert.Contains("20261126150000_AddRecurrenceOverrides", sql, StringComparison.Ordinal);
        Assert.Contains("20261126180000_AddUniversityModule", sql, StringComparison.Ordinal);
        Assert.Contains("20261126230000_AddDailyTracker", sql, StringComparison.Ordinal);
        Assert.Contains("20261127120000_AddNotesVault", sql, StringComparison.Ordinal);
        Assert.Contains("20261128220000_AddHouseholdAiSharing", sql, StringComparison.Ordinal);
        Assert.Contains("share_ai_config_with_household", sql, StringComparison.Ordinal);
        Assert.Contains("use_owner_ai_config", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE calendars", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE calendar_events", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE university_courses", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE university_course_activities", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE university_activity_items", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE daily_check_items", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE daily_notes", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE note_folders", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE notes", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE note_tags", sql, StringComparison.Ordinal);
        Assert.Contains("ix_calendar_events_calendar_external_uid", sql, StringComparison.Ordinal);
        Assert.Contains("ix_calendar_events_master_original_start", sql, StringComparison.Ordinal);
        Assert.Contains("ix_calendars_user_module", sql, StringComparison.Ordinal);
        Assert.Contains("ix_university_activity_items_calendar_event", sql, StringComparison.Ordinal);
        Assert.Contains("ix_daily_check_items_user_date_sort", sql, StringComparison.Ordinal);
        Assert.Contains("ix_daily_notes_user_date", sql, StringComparison.Ordinal);
        Assert.Contains("ix_note_folders_user_parent", sql, StringComparison.Ordinal);
        Assert.Contains("ix_notes_user_folder_deleted", sql, StringComparison.Ordinal);
        Assert.Contains("ix_notes_user_updated", sql, StringComparison.Ordinal);
        Assert.Contains("ix_note_tags_user_tag", sql, StringComparison.Ordinal);
        Assert.Contains("20261205120000_AddRecipesAndIngredients", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE ingredients", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE recipes", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE recipe_ingredients", sql, StringComparison.Ordinal);
        Assert.Contains("ix_ingredients_normalized_name", sql, StringComparison.Ordinal);
        Assert.Contains("ix_recipes_note_id", sql, StringComparison.Ordinal);
        Assert.Contains("ix_recipe_ingredients_recipe_sort", sql, StringComparison.Ordinal);
        Assert.Contains("20261210120000_AddStructuredLearningAndMastery", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE learning_curriculums", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE learning_modules", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE learning_topics", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE quiz_attempts", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE quiz_question_attempts", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE topic_mastery_states", sql, StringComparison.Ordinal);
        Assert.Contains("ix_topic_mastery_states_user_target", sql, StringComparison.Ordinal);
        Assert.Contains("ix_quiz_attempts_user_quiz_completed", sql, StringComparison.Ordinal);
        Assert.Contains("ix_notes_user_learning_topic", sql, StringComparison.Ordinal);
        Assert.Contains("ix_attachments_user_learning_topic", sql, StringComparison.Ordinal);
        Assert.Contains("ALTER TABLE university_quizzes ALTER COLUMN course_id DROP NOT NULL", sql, StringComparison.Ordinal);
        Assert.Contains("ALTER TABLE university_flashcard_decks ALTER COLUMN course_id DROP NOT NULL", sql, StringComparison.Ordinal);
        Assert.Contains("target_mastery_percent", sql, StringComparison.Ordinal);
        Assert.Contains("20261211120000_AddLearnSessionsAndPages", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE learn_sessions", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE learn_pages", sql, StringComparison.Ordinal);
        Assert.Contains("ix_learn_sessions_chat_thread", sql, StringComparison.Ordinal);
        Assert.Contains("ix_learn_pages_session_index", sql, StringComparison.Ordinal);
        Assert.Contains("learn_page_index", sql, StringComparison.Ordinal);
        Assert.Contains("learn_event_kind", sql, StringComparison.Ordinal);
        Assert.Contains("20261212120000_AddKnowledgeGraphAndNoteSync", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE knowledge_concepts", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE knowledge_concept_tombstones", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE knowledge_edges", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE knowledge_source_links", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE knowledge_extraction_jobs", sql, StringComparison.Ordinal);
        Assert.Contains("ix_knowledge_concepts_user_slug", sql, StringComparison.Ordinal);
        Assert.Contains("ix_knowledge_concepts_user_domain", sql, StringComparison.Ordinal);
        Assert.Contains("ix_knowledge_concept_tombstones_user_slug", sql, StringComparison.Ordinal);
        Assert.Contains("ix_knowledge_edges_user_src_tgt_type", sql, StringComparison.Ordinal);
        Assert.Contains("ix_knowledge_source_links_user_concept_source", sql, StringComparison.Ordinal);
        Assert.Contains("ix_knowledge_source_links_user_source", sql, StringComparison.Ordinal);
        Assert.Contains("ix_knowledge_extraction_jobs_status_retry", sql, StringComparison.Ordinal);
        Assert.Contains("ix_knowledge_extraction_jobs_user_source", sql, StringComparison.Ordinal);
        Assert.Contains("default_fast_model_id", sql, StringComparison.Ordinal);
        Assert.Contains("auto_extract_notes_to_graph", sql, StringComparison.Ordinal);
        Assert.Contains("sync_to_knowledge_graph", sql, StringComparison.Ordinal);
        Assert.Contains("20261214120000_AddNoteSketchesAndHandwrittenNotes", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE note_sketches", sql, StringComparison.Ordinal);
        Assert.Contains("note_kind", sql, StringComparison.Ordinal);
        Assert.Contains("primary_sketch_id", sql, StringComparison.Ordinal);
        Assert.Contains("ix_note_sketches_user_note", sql, StringComparison.Ordinal);
        Assert.Contains("ix_note_sketches_user_learn_session", sql, StringComparison.Ordinal);
        Assert.Contains("IX_notes_primary_sketch_id", sql, StringComparison.Ordinal);
        Assert.Contains("20261215120000_AddVoiceConfigPreferences", sql, StringComparison.Ordinal);
        Assert.Contains("tts_provider", sql, StringComparison.Ordinal);
        Assert.Contains("tts_base_url", sql, StringComparison.Ordinal);
        Assert.Contains("tts_api_key_encrypted", sql, StringComparison.Ordinal);
        Assert.Contains("tts_model", sql, StringComparison.Ordinal);
        Assert.Contains("tts_voice", sql, StringComparison.Ordinal);
        Assert.Contains("tts_rate", sql, StringComparison.Ordinal);
        Assert.Contains("stt_provider", sql, StringComparison.Ordinal);
        Assert.Contains("stt_base_url", sql, StringComparison.Ordinal);
        Assert.Contains("stt_api_key_encrypted", sql, StringComparison.Ordinal);
        Assert.Contains("stt_model", sql, StringComparison.Ordinal);
        Assert.Contains("stt_language", sql, StringComparison.Ordinal);
        Assert.Contains("20261217120300_AddDefaultNoteAgentVisibility", sql, StringComparison.Ordinal);
        Assert.Contains("default_allow_agent_read", sql, StringComparison.Ordinal);
        Assert.Contains("20261219120000_AddAgentProposals", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE agent_proposals", sql, StringComparison.Ordinal);
        Assert.Contains("ix_agent_proposals_user_id_status", sql, StringComparison.Ordinal);
        Assert.Contains("20261220120000_AddEmailDigestsAndSettings", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE email_digests", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE email_settings", sql, StringComparison.Ordinal);
        Assert.Contains("ix_email_digests_user_date_key", sql, StringComparison.Ordinal);
        Assert.Contains("ix_email_settings_user_id", sql, StringComparison.Ordinal);
        Assert.Contains("20261222120000_AddPushSubscriptions", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE push_subscriptions", sql, StringComparison.Ordinal);
        Assert.Contains("ix_push_subscriptions_user_id_endpoint", sql, StringComparison.Ordinal);
        Assert.Contains("20261222150000_AddNotificationPreferences", sql, StringComparison.Ordinal);
        Assert.Contains("enable_push_notifications", sql, StringComparison.Ordinal);
        Assert.Contains("notify_interval_hours", sql, StringComparison.Ordinal);
        Assert.Contains("notify_window_start", sql, StringComparison.Ordinal);
        Assert.Contains("notify_window_end", sql, StringComparison.Ordinal);
        Assert.Contains("notify_exam_horizon_days", sql, StringComparison.Ordinal);
        Assert.Contains("notify_deadline_horizon_days", sql, StringComparison.Ordinal);
        Assert.Contains("20261223120000_AddNotifications", sql, StringComparison.Ordinal);
        Assert.Contains("20261224120000_AddCalendarEventAlerts", sql, StringComparison.Ordinal);
        Assert.Contains("ALTER TABLE calendar_events ADD alert boolean NOT NULL DEFAULT FALSE", sql, StringComparison.Ordinal);
        Assert.Contains("ALTER TABLE calendar_events ADD alert_lead_time integer NOT NULL DEFAULT 30", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE notifications", sql, StringComparison.Ordinal);
        Assert.Contains("ix_notifications_user_id", sql, StringComparison.Ordinal);
        Assert.Contains("ix_notifications_user_id_dedup_key", sql, StringComparison.Ordinal);
        Assert.Contains("20261225120000_AddCalendarEventConcurrencyAndNoteFolderVersion", sql, StringComparison.Ordinal);
        Assert.Contains("ALTER TABLE calendar_events ADD deleted_at timestamp with time zone", sql, StringComparison.Ordinal);
        Assert.Contains("ALTER TABLE calendar_events ADD version integer NOT NULL DEFAULT 1", sql, StringComparison.Ordinal);
        Assert.Contains("ALTER TABLE note_folders ADD version integer NOT NULL DEFAULT 1", sql, StringComparison.Ordinal);
    }

    [Fact]
    public async Task CalendarEventAndNoteFolderVersioning_DefaultsToOne_AndStoresSoftDeleteTombstone()
    {
        await using var conn = new SqliteConnection("DataSource=:memory:");
        await conn.OpenAsync();

        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite(conn)
            .Options;

        var now = new DateTimeOffset(2026, 5, 10, 9, 0, 0, TimeSpan.Zero);
        var userId = Guid.NewGuid();
        var calendarId = Guid.NewGuid();
        var eventId = Guid.NewGuid();
        var folderId = Guid.NewGuid();

        await using (var db = new AppDbContext(options))
        {
            await db.Database.EnsureCreatedAsync();

            db.Users.Add(new User
            {
                Id = userId,
                Username = "versionuser",
                Email = "versionuser@atrium.local",
                DisplayName = "Version User",
                PasswordHash = "hash",
                PasswordUpdatedAt = now,
                CreatedAt = now,
                UpdatedAt = now,
            });
            db.Calendars.Add(new UserCalendar
            {
                Id = calendarId,
                UserId = userId,
                Name = "Personal",
                CreatedAt = now,
                UpdatedAt = now,
            });
            db.CalendarEvents.Add(new CalendarEvent
            {
                Id = eventId,
                CalendarId = calendarId,
                UserId = userId,
                Title = "Versioned Event",
                StartAt = now,
                EndAt = now.AddHours(1),
                CreatedAt = now,
                UpdatedAt = now,
            });
            db.NoteFolders.Add(new NoteFolder
            {
                Id = folderId,
                UserId = userId,
                Name = "Versioned Folder",
                CreatedAt = now,
                UpdatedAt = now,
            });
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            var evt = await db.CalendarEvents.SingleAsync(e => e.Id == eventId);
            Assert.Equal(1, evt.Version);
            Assert.Null(evt.DeletedAt);

            var folder = await db.NoteFolders.SingleAsync(f => f.Id == folderId);
            Assert.Equal(1, folder.Version);

            evt.DeletedAt = now;
            evt.UpdatedAt = now;
            folder.DeletedAt = now;
            folder.UpdatedAt = now;
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            var evt = await db.CalendarEvents.AsNoTracking().SingleAsync(e => e.Id == eventId);
            Assert.NotNull(evt.DeletedAt);
            var folder = await db.NoteFolders.AsNoTracking().SingleAsync(f => f.Id == folderId);
            Assert.NotNull(folder.DeletedAt);
        }
    }

    [Fact]
    public async Task StructuredLearningSchema_EnforcesDeleteBehaviorsDefaultsAndUniqueConstraints()
    {
        Assert.Equal("generated_plot", AttachmentKinds.GeneratedPlot);
        Assert.Equal("sketch_preview", AttachmentKinds.SketchPreview);

        await using var conn = new SqliteConnection("DataSource=:memory:");
        await conn.OpenAsync();

        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite(conn)
            .Options;

        var now = DateTimeOffset.UtcNow;
        var userId = Guid.NewGuid();
        var courseId = Guid.NewGuid();
        var curriculumId = Guid.NewGuid();
        var moduleId = Guid.NewGuid();
        var topic1Id = Guid.NewGuid();
        var topic2Id = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var quizId = Guid.NewGuid();
        var deckId = Guid.NewGuid();
        var explainerId = Guid.NewGuid();
        var noteId = Guid.NewGuid();
        var attachmentId = Guid.NewGuid();
        var attemptId = Guid.NewGuid();
        var questionAttemptId = Guid.NewGuid();

        await using (var db = new AppDbContext(options))
        {
            await db.Database.EnsureCreatedAsync();

            db.Users.Add(new User
            {
                Id = userId,
                Username = "learner",
                Email = "learner@atrium.local",
                DisplayName = "Learner",
                PasswordHash = "hash",
                PasswordUpdatedAt = now,
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.UniversityCourses.Add(new UniversityCourse
            {
                Id = courseId,
                UserId = userId,
                Name = "Math",
                TargetMasteryPercent = 85,
                CreatedAt = now,
                UpdatedAt = now,
            });

            var curriculum = new LearningCurriculum
            {
                Id = curriculumId,
                UserId = userId,
                Title = "Linear Algebra",
                Goal = "Master eigenvalues",
                CreatedAt = now,
                UpdatedAt = now,
            };

            var module = new LearningModule
            {
                Id = moduleId,
                UserId = userId,
                CurriculumId = curriculumId,
                Title = "Vectors & Spaces",
                SortOrder = 1,
                CreatedAt = now,
                UpdatedAt = now,
            };

            var topic1 = new LearningTopic
            {
                Id = topic1Id,
                UserId = userId,
                CurriculumId = curriculumId,
                ModuleId = moduleId,
                Title = "Basis & Dimension",
                SortOrder = 1,
                CreatedAt = now,
                UpdatedAt = now,
            };

            var topic2 = new LearningTopic
            {
                Id = topic2Id,
                UserId = userId,
                CurriculumId = curriculumId,
                ModuleId = moduleId,
                Title = "Null Space",
                SortOrder = 2,
                TargetMasteryPercent = 0,
                CreatedAt = now,
                UpdatedAt = now,
            };

            db.LearningCurriculums.Add(curriculum);
            db.LearningModules.Add(module);
            db.LearningTopics.AddRange(topic1, topic2);

            var chatThreadId = Guid.NewGuid();
            db.ChatThreads.Add(new ChatThread
            {
                Id = chatThreadId,
                UserId = userId,
                Title = "Linear Algebra Learn Session",
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.LearnSessions.Add(new LearnSession
            {
                Id = sessionId,
                UserId = userId,
                ChatThreadId = chatThreadId,
                Title = "Linear Algebra Learn Session",
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.UniversityQuizzes.Add(new UniversityQuiz
            {
                Id = quizId,
                UserId = userId,
                CourseId = null,
                LearningCurriculumId = curriculumId,
                LearningTopicId = topic1Id,
                LearnSessionId = sessionId,
                Purpose = "diagnostic",
                Title = "Diagnostic Quiz",
                QuestionsJson = "[]",
                QuestionCount = 1,
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.UniversityFlashcardDecks.Add(new UniversityFlashcardDeck
            {
                Id = deckId,
                UserId = userId,
                CourseId = null,
                LearningCurriculumId = curriculumId,
                LearningTopicId = topic1Id,
                LearnSessionId = sessionId,
                Title = "Basis Cards",
                CardsJson = "[]",
                CardCount = 1,
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.UniversityExplainers.Add(new UniversityExplainer
            {
                Id = explainerId,
                UserId = userId,
                CourseId = null,
                LearningCurriculumId = curriculumId,
                LearningTopicId = topic1Id,
                LearnSessionId = sessionId,
                Title = "Basis Explainer",
                HtmlContent = "<p>Hi</p>",
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.Notes.Add(new Note
            {
                Id = noteId,
                UserId = userId,
                LearningCurriculumId = curriculumId,
                LearningTopicId = topic1Id,
                Title = "Basis Notes",
                Content = "Span and linear independence",
                ContentHash = "abc",
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.Attachments.Add(new Attachment
            {
                Id = attachmentId,
                UserId = userId,
                Kind = AttachmentKinds.GeneratedPlot,
                FileName = "eigen.png",
                ContentType = "image/png",
                SizeBytes = 123,
                Sha256 = "def",
                StorageKey = "plots/eigen.png",
                LearningCurriculumId = curriculumId,
                LearningTopicId = topic1Id,
                CreatedAt = now,
            });

            db.QuizAttempts.Add(new QuizAttempt
            {
                Id = attemptId,
                UserId = userId,
                QuizId = quizId,
                LearnSessionId = sessionId,
                Mode = "study",
                Score = 1,
                TotalQuestions = 1,
                Percent = 100.00m,
                DurationSeconds = 42,
                CompletedAt = now,
                QuestionAttempts =
                {
                    new QuizQuestionAttempt
                    {
                        Id = questionAttemptId,
                        QuestionIndex = 0,
                        SelectedOptionIndex = 1,
                        CorrectOptionIndex = 1,
                        IsCorrect = true,
                        ConceptLabelsJson = "[\"basis\"]",
                        TargetKind = "learning_topic",
                        TargetId = topic1Id,
                    },
                },
            });

            db.TopicMasteryStates.Add(new TopicMasteryState
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                TargetKind = "learning_topic",
                TargetId = topic1Id,
                MasteryPercent = 85.00m,
                AttemptCount = 1,
                LastAssessedAt = now,
                NextReviewAt = now.AddDays(3),
                IntervalDays = 3.00m,
                WeakConceptsJson = "[]",
                UpdatedAt = now,
            });

            await db.SaveChangesAsync();
        }

        // Verify defaults, nullable CourseId, and unique constraint on TopicMasteryState
        await using (var db = new AppDbContext(options))
        {
            var savedCourse = await db.UniversityCourses.SingleAsync(c => c.Id == courseId);
            Assert.Equal(85, savedCourse.TargetMasteryPercent);

            var savedTopic1 = await db.LearningTopics.SingleAsync(t => t.Id == topic1Id);
            var savedTopic2 = await db.LearningTopics.SingleAsync(t => t.Id == topic2Id);
            Assert.Equal(80, savedTopic1.TargetMasteryPercent);
            Assert.Equal(0, savedTopic2.TargetMasteryPercent);

            var savedMastery = await db.TopicMasteryStates.SingleAsync();
            Assert.Equal(2.50m, savedMastery.EaseFactor);

            db.TopicMasteryStates.Add(new TopicMasteryState
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                TargetKind = "learning_topic",
                TargetId = topic1Id,
                MasteryPercent = 90.00m,
                AttemptCount = 2,
                IntervalDays = 6.00m,
                UpdatedAt = now,
            });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }

        // Delete topic1 without tracking dependents -> database SetNull preserves linked study records
        await using (var db = new AppDbContext(options))
        {
            var t1 = await db.LearningTopics.SingleAsync(t => t.Id == topic1Id);
            db.LearningTopics.Remove(t1);
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            var q = await db.UniversityQuizzes.SingleAsync(x => x.Id == quizId);
            var d = await db.UniversityFlashcardDecks.SingleAsync(x => x.Id == deckId);
            var e = await db.UniversityExplainers.SingleAsync(x => x.Id == explainerId);
            var n = await db.Notes.SingleAsync(x => x.Id == noteId);
            var a = await db.Attachments.SingleAsync(x => x.Id == attachmentId);

            Assert.Null(q.CourseId);
            Assert.Null(q.LearningTopicId);
            Assert.Equal(curriculumId, q.LearningCurriculumId);
            Assert.Equal("diagnostic", q.Purpose);
            Assert.Equal(sessionId, q.LearnSessionId);

            Assert.Null(d.CourseId);
            Assert.Null(d.LearningTopicId);
            Assert.Equal(curriculumId, d.LearningCurriculumId);

            Assert.Null(e.LearningTopicId);
            Assert.Equal(curriculumId, e.LearningCurriculumId);

            Assert.Null(n.LearningTopicId);
            Assert.Equal(curriculumId, n.LearningCurriculumId);

            Assert.Null(a.LearningTopicId);
            Assert.Equal(curriculumId, a.LearningCurriculumId);
        }

        // Delete curriculum -> cascades to module & remaining topic2, SetNulls LearningCurriculumId on dependents
        await using (var db = new AppDbContext(options))
        {
            var c = await db.LearningCurriculums.SingleAsync(x => x.Id == curriculumId);
            db.LearningCurriculums.Remove(c);
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            Assert.Empty(await db.LearningModules.ToListAsync());
            Assert.Empty(await db.LearningTopics.ToListAsync());

            Assert.Null((await db.UniversityQuizzes.SingleAsync(x => x.Id == quizId)).LearningCurriculumId);
            Assert.Null((await db.UniversityFlashcardDecks.SingleAsync(x => x.Id == deckId)).LearningCurriculumId);
            Assert.Null((await db.UniversityExplainers.SingleAsync(x => x.Id == explainerId)).LearningCurriculumId);
            Assert.Null((await db.Notes.SingleAsync(x => x.Id == noteId)).LearningCurriculumId);
            Assert.Null((await db.Attachments.SingleAsync(x => x.Id == attachmentId)).LearningCurriculumId);
        }

        // Delete quiz -> cascades to QuizAttempt -> QuizQuestionAttempt
        await using (var db = new AppDbContext(options))
        {
            var q = await db.UniversityQuizzes.SingleAsync(x => x.Id == quizId);
            db.UniversityQuizzes.Remove(q);
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            Assert.Empty(await db.QuizAttempts.ToListAsync());
            Assert.Empty(await db.QuizQuestionAttempts.ToListAsync());
        }
    }

    [Fact]
    public async Task LearnSessionsSchema_EnforcesUniqueThreadPageIndexAndSafeSetNull()
    {
        await using var conn = new SqliteConnection("DataSource=:memory:");
        await conn.OpenAsync();

        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite(conn)
            .Options;

        var now = DateTimeOffset.UtcNow;
        var userId = Guid.NewGuid();
        var threadId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var page1Id = Guid.NewGuid();
        var noteId = Guid.NewGuid();
        var diagQuizId = Guid.NewGuid();
        var verifyQuizId = Guid.NewGuid();
        var deckId = Guid.NewGuid();
        var explainerId = Guid.NewGuid();
        var attemptId = Guid.NewGuid();
        var msgId = Guid.NewGuid();

        await using (var db = new AppDbContext(options))
        {
            await db.Database.EnsureCreatedAsync();

            db.Users.Add(new User
            {
                Id = userId,
                Username = "learnuser",
                Email = "learnuser@atrium.local",
                DisplayName = "Learn User",
                PasswordHash = "hash",
                PasswordUpdatedAt = now,
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.ChatThreads.Add(new ChatThread
            {
                Id = threadId,
                UserId = userId,
                Title = "Thermodynamics",
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.Notes.Add(new Note
            {
                Id = noteId,
                UserId = userId,
                Title = "Thermodynamics Reference",
                Content = "# Entropy",
                ContentHash = "hash1",
                CreatedAt = now,
                UpdatedAt = now,
            });

            var session = new LearnSession
            {
                Id = sessionId,
                UserId = userId,
                ChatThreadId = threadId,
                Title = "Thermodynamics",
                SavedReferenceNoteId = noteId,
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.LearnSessions.Add(session);
            await db.SaveChangesAsync();

            db.UniversityQuizzes.AddRange(
                new UniversityQuiz
                {
                    Id = diagQuizId,
                    UserId = userId,
                    LearnSessionId = sessionId,
                    Purpose = "diagnostic",
                    Title = "Diagnostic",
                    QuestionsJson = "[]",
                    QuestionCount = 1,
                    CreatedAt = now,
                    UpdatedAt = now,
                },
                new UniversityQuiz
                {
                    Id = verifyQuizId,
                    UserId = userId,
                    LearnSessionId = sessionId,
                    Purpose = "verification",
                    Title = "Verification",
                    QuestionsJson = "[]",
                    QuestionCount = 1,
                    CreatedAt = now,
                    UpdatedAt = now,
                });

            db.UniversityFlashcardDecks.Add(new UniversityFlashcardDeck
            {
                Id = deckId,
                UserId = userId,
                LearnSessionId = sessionId,
                Title = "Missed Cards",
                CardsJson = "[]",
                CardCount = 1,
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.UniversityExplainers.Add(new UniversityExplainer
            {
                Id = explainerId,
                UserId = userId,
                LearnSessionId = sessionId,
                ChatThreadId = threadId,
                Title = "Carnot Cycle",
                HtmlContent = "<p>Cycle</p>",
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.QuizAttempts.Add(new QuizAttempt
            {
                Id = attemptId,
                UserId = userId,
                QuizId = diagQuizId,
                LearnSessionId = sessionId,
                Mode = "exam",
                Score = 1,
                TotalQuestions = 1,
                Percent = 100m,
                CompletedAt = now,
            });

            db.LearnPages.Add(new LearnPage
            {
                Id = page1Id,
                LearnSessionId = sessionId,
                PageIndex = 0,
                Title = "First Law",
                Objective = "Understand energy conservation.",
                UpdatedAt = now,
            });

            db.ChatMessages.Add(new ChatMessageEntity
            {
                Id = msgId,
                ThreadId = threadId,
                UserId = userId,
                Role = "user",
                Content = "Check in answer",
                LearnPageIndex = 0,
                LearnEventKind = "check_in",
                CreatedAt = now,
            });

            session.DiagnosticQuizId = diagQuizId;
            session.VerificationQuizId = verifyQuizId;
            await db.SaveChangesAsync();
        }

        // Verify defaults & unique constraints on ChatThreadId and (LearnSessionId, PageIndex)
        await using (var db = new AppDbContext(options))
        {
            var savedSession = await db.LearnSessions.SingleAsync(s => s.Id == sessionId);
            Assert.Equal("intake", savedSession.Stage);
            Assert.Equal("{}", savedSession.ScopeJson);
            Assert.Equal(0, savedSession.CurrentPageIndex);

            var savedPage = await db.LearnPages.SingleAsync(p => p.Id == page1Id);
            Assert.Equal("pending", savedPage.Status);
            Assert.Equal("[]", savedPage.PrerequisitePageIndicesJson);
            Assert.Equal("[]", savedPage.TargetSourceRefsJson);
            Assert.Equal("[]", savedPage.AnalogyConceptIdsJson);
            Assert.Equal("[]", savedPage.CitationsJson);

            var savedMsg = await db.ChatMessages.SingleAsync(m => m.Id == msgId);
            Assert.Equal(0, savedMsg.LearnPageIndex);
            Assert.Equal("check_in", savedMsg.LearnEventKind);

            db.LearnSessions.Add(new LearnSession
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                ChatThreadId = threadId,
                Title = "Duplicate Thread",
                CreatedAt = now,
                UpdatedAt = now,
            });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }

        await using (var db = new AppDbContext(options))
        {
            db.LearnPages.Add(new LearnPage
            {
                Id = Guid.NewGuid(),
                LearnSessionId = sessionId,
                PageIndex = 0,
                Title = "Duplicate PageIndex",
                Objective = "Fail unique index",
                UpdatedAt = now,
            });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }

        // Verify deleting Note/DiagnosticQuiz SetNulls LearnSession pointers without deleting session
        await using (var db = new AppDbContext(options))
        {
            var note = await db.Notes.SingleAsync(n => n.Id == noteId);
            db.Notes.Remove(note);
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            var savedSession = await db.LearnSessions.SingleAsync(s => s.Id == sessionId);
            Assert.Null(savedSession.SavedReferenceNoteId);
        }

        // Deleting a quiz pointed to by VerificationQuizId sets VerificationQuizId to null without deleting session
        var disposableVerifyQuizId = Guid.NewGuid();
        await using (var db = new AppDbContext(options))
        {
            db.UniversityQuizzes.Add(new UniversityQuiz
            {
                Id = disposableVerifyQuizId,
                UserId = userId,
                Purpose = "verification",
                Title = "Disposable Verification",
                QuestionsJson = "[]",
                QuestionCount = 1,
                CreatedAt = now,
                UpdatedAt = now,
            });
            var s = await db.LearnSessions.SingleAsync(x => x.Id == sessionId);
            s.VerificationQuizId = disposableVerifyQuizId;
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            var vq = await db.UniversityQuizzes.SingleAsync(q => q.Id == disposableVerifyQuizId);
            db.UniversityQuizzes.Remove(vq);
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            var savedSession = await db.LearnSessions.SingleAsync(s => s.Id == sessionId);
            Assert.Null(savedSession.VerificationQuizId);
            savedSession.VerificationQuizId = verifyQuizId;
            await db.SaveChangesAsync();
        }

        // Re-create a note and delete LearnSession -> cascades LearnPage, SetNulls Quizzes/Deck/Explainer/Attempt
        var preservedNoteId = Guid.NewGuid();
        await using (var db = new AppDbContext(options))
        {
            db.Notes.Add(new Note
            {
                Id = preservedNoteId,
                UserId = userId,
                Title = "Preserved Reference Note",
                Content = "# Saved",
                ContentHash = "hash2",
                CreatedAt = now,
                UpdatedAt = now,
            });
            var s = await db.LearnSessions.SingleAsync(x => x.Id == sessionId);
            s.SavedReferenceNoteId = preservedNoteId;
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            var s = await db.LearnSessions.SingleAsync(x => x.Id == sessionId);
            db.LearnSessions.Remove(s);
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            Assert.Empty(await db.LearnSessions.ToListAsync());
            Assert.Empty(await db.LearnPages.ToListAsync());

            Assert.NotNull(await db.Notes.SingleOrDefaultAsync(n => n.Id == preservedNoteId));
            var q1 = await db.UniversityQuizzes.SingleAsync(q => q.Id == diagQuizId);
            var q2 = await db.UniversityQuizzes.SingleAsync(q => q.Id == verifyQuizId);
            var deck = await db.UniversityFlashcardDecks.SingleAsync(d => d.Id == deckId);
            var exp = await db.UniversityExplainers.SingleAsync(e => e.Id == explainerId);
            var att = await db.QuizAttempts.SingleAsync(a => a.Id == attemptId);

            Assert.Null(q1.LearnSessionId);
            Assert.Null(q2.LearnSessionId);
            Assert.Null(deck.LearnSessionId);
            Assert.Null(exp.LearnSessionId);
            Assert.Null(att.LearnSessionId);
        }
    }

    [Fact]
    public async Task KnowledgeGraphSchema_EnforcesUniqueConstraintsCascadeAndDefaults()
    {
        await using var conn = new SqliteConnection("DataSource=:memory:");
        await conn.OpenAsync();

        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite(conn)
            .Options;

        var now = DateTimeOffset.UtcNow;
        var userId = Guid.NewGuid();
        var providerId = Guid.NewGuid();
        var modelId = Guid.NewGuid();
        var conceptAId = Guid.NewGuid();
        var conceptBId = Guid.NewGuid();
        var noteLinkId = Guid.NewGuid();

        await using (var db = new AppDbContext(options))
        {
            await db.Database.EnsureCreatedAsync();

            db.Users.Add(new User
            {
                Id = userId,
                Username = "graphuser",
                Email = "graphuser@atrium.local",
                DisplayName = "Graph User",
                PasswordHash = "hash",
                PasswordUpdatedAt = now,
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.AiProviders.Add(new AiProvider
            {
                Id = providerId,
                UserId = userId,
                Name = "Provider",
                BaseUrl = "https://example.test/v1",
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.AiModels.Add(new AiModel
            {
                Id = modelId,
                UserId = userId,
                ProviderId = providerId,
                ModelId = "mini",
                DisplayName = "Mini",
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.UserPreferences.Add(new UserPreferences
            {
                UserId = userId,
                DefaultFastModelId = modelId,
            });

            db.KnowledgeConcepts.AddRange(
                new KnowledgeConcept
                {
                    Id = conceptAId,
                    UserId = userId,
                    CanonicalName = "Alpha",
                    Slug = "alpha",
                    CreatedAt = now,
                    UpdatedAt = now,
                },
                new KnowledgeConcept
                {
                    Id = conceptBId,
                    UserId = userId,
                    CanonicalName = "Beta",
                    Slug = "beta",
                    CreatedAt = now,
                    UpdatedAt = now,
                });

            db.KnowledgeEdges.Add(new KnowledgeEdge
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                SourceConceptId = conceptAId,
                TargetConceptId = conceptBId,
                RelationType = "related",
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.KnowledgeSourceLinks.Add(new KnowledgeSourceLink
            {
                Id = noteLinkId,
                UserId = userId,
                ConceptId = conceptAId,
                SourceKind = "note",
                SourceId = Guid.NewGuid(),
                SourceLabel = "Alpha note",
                CreatedAt = now,
            });

            await db.SaveChangesAsync();
        }

        // Verify non-zero defaults and SetNull on DefaultFastModelId when the AiModel is deleted.
        await using (var db = new AppDbContext(options))
        {
            var alpha = await db.KnowledgeConcepts.SingleAsync(c => c.Id == conceptAId);
            Assert.Equal("General", alpha.Domain);
            Assert.Equal("[]", alpha.AliasesJson);
            Assert.Equal(0.500m, alpha.Confidence);
            Assert.Equal(1, alpha.ExposureCount);
            Assert.Equal(0m, alpha.MasteryScore);

            var edge = await db.KnowledgeEdges.SingleAsync();
            Assert.Equal(1.00m, edge.Weight);

            var model = await db.AiModels.SingleAsync(m => m.Id == modelId);
            db.AiModels.Remove(model);
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            var prefs = await db.UserPreferences.SingleAsync(p => p.UserId == userId);
            Assert.Null(prefs.DefaultFastModelId);
        }

        // Unique (UserId, Slug) constraint is enforced.
        await using (var db = new AppDbContext(options))
        {
            db.KnowledgeConcepts.Add(new KnowledgeConcept
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                CanonicalName = "Alpha Duplicate",
                Slug = "alpha",
                CreatedAt = now,
                UpdatedAt = now,
            });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }

        // Unique (UserId, SourceConceptId, TargetConceptId, RelationType) constraint is enforced.
        await using (var db = new AppDbContext(options))
        {
            db.KnowledgeEdges.Add(new KnowledgeEdge
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                SourceConceptId = conceptAId,
                TargetConceptId = conceptBId,
                RelationType = "related",
                CreatedAt = now,
                UpdatedAt = now,
            });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }

        // Deleting a concept cascades to its edges and source links.
        await using (var db = new AppDbContext(options))
        {
            var alpha = await db.KnowledgeConcepts.SingleAsync(c => c.Id == conceptAId);
            db.KnowledgeConcepts.Remove(alpha);
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            Assert.False(await db.KnowledgeConcepts.AnyAsync(c => c.Id == conceptAId));
            Assert.Empty(await db.KnowledgeEdges.ToListAsync());
            Assert.Empty(await db.KnowledgeSourceLinks.ToListAsync());
            Assert.Single(await db.KnowledgeConcepts.ToListAsync());
        }
    }

    [Fact]
    public async Task NoteSketchSchema_EnforcesDefaultsRelationshipsAndDeleteBehaviors()
    {
        Assert.Equal("markdown", NoteKinds.Markdown);
        Assert.Equal("handwritten", NoteKinds.Handwritten);

        await using var conn = new SqliteConnection("DataSource=:memory:");
        await conn.OpenAsync();

        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite(conn)
            .Options;

        var now = DateTimeOffset.UtcNow;
        var userId = Guid.NewGuid();
        var threadId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var markdownNoteId = Guid.NewGuid();
        var handwrittenNoteId = Guid.NewGuid();
        var attachmentId = Guid.NewGuid();
        var embeddedSketch1Id = Guid.NewGuid();
        var embeddedSketch2Id = Guid.NewGuid();
        var primarySketchId = Guid.NewGuid();
        var scratchpadSketchId = Guid.NewGuid();

        await using (var db = new AppDbContext(options))
        {
            await db.Database.EnsureCreatedAsync();

            db.Users.Add(new User
            {
                Id = userId,
                Username = "sketcher",
                Email = "sketcher@atrium.local",
                DisplayName = "Sketcher",
                PasswordHash = "hash",
                PasswordUpdatedAt = now,
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.ChatThreads.Add(new ChatThread
            {
                Id = threadId,
                UserId = userId,
                Title = "Sketch Learn",
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.LearnSessions.Add(new LearnSession
            {
                Id = sessionId,
                UserId = userId,
                ChatThreadId = threadId,
                Title = "Calculus",
                CreatedAt = now,
                UpdatedAt = now,
            });

            db.Notes.AddRange(
                new Note
                {
                    Id = markdownNoteId,
                    UserId = userId,
                    Title = "Markdown Note",
                    Content = "Body",
                    ContentHash = "h1",
                    CreatedAt = now,
                    UpdatedAt = now,
                },
                new Note
                {
                    Id = handwrittenNoteId,
                    UserId = userId,
                    Title = "Handwritten Note",
                    Content = string.Empty,
                    ContentHash = "h2",
                    NoteKind = NoteKinds.Handwritten,
                    CreatedAt = now,
                    UpdatedAt = now,
                });

            db.Attachments.Add(new Attachment
            {
                Id = attachmentId,
                UserId = userId,
                Kind = "sketch_preview",
                FileName = "preview.png",
                ContentType = "image/png",
                SizeBytes = 100,
                Sha256 = "abc",
                StorageKey = "sketches/preview.png",
                CreatedAt = now,
            });

            await db.SaveChangesAsync();

            db.NoteSketches.AddRange(
                new NoteSketch
                {
                    Id = embeddedSketch1Id,
                    UserId = userId,
                    NoteId = markdownNoteId,
                    PreviewAttachmentId = attachmentId,
                    CreatedAt = now,
                    UpdatedAt = now,
                },
                new NoteSketch
                {
                    Id = embeddedSketch2Id,
                    UserId = userId,
                    NoteId = markdownNoteId,
                    Title = "Second Sketch",
                    StrokeJson = "{\"version\":1}",
                    PageCount = 2,
                    CreatedAt = now,
                    UpdatedAt = now,
                },
                new NoteSketch
                {
                    Id = primarySketchId,
                    UserId = userId,
                    NoteId = handwrittenNoteId,
                    Title = "Primary Sketch",
                    StrokeJson = "{\"version\":1,\"pages\":[]}",
                    PageCount = 3,
                    CreatedAt = now,
                    UpdatedAt = now,
                },
                new NoteSketch
                {
                    Id = scratchpadSketchId,
                    UserId = userId,
                    LearnSessionId = sessionId,
                    Title = "Scratchpad",
                    PageCount = 4,
                    CreatedAt = now,
                    UpdatedAt = now,
                });

            await db.SaveChangesAsync();

            var hwNote = await db.Notes.SingleAsync(n => n.Id == handwrittenNoteId);
            hwNote.PrimarySketchId = primarySketchId;
            await db.SaveChangesAsync();
        }

        // Verify defaults and explicit non-default values are preserved
        await using (var db = new AppDbContext(options))
        {
            var md = await db.Notes.SingleAsync(n => n.Id == markdownNoteId);
            Assert.Equal(NoteKinds.Markdown, md.NoteKind);
            Assert.Null(md.PrimarySketchId);

            var hw = await db.Notes.SingleAsync(n => n.Id == handwrittenNoteId);
            Assert.Equal(NoteKinds.Handwritten, hw.NoteKind);
            Assert.Equal(primarySketchId, hw.PrimarySketchId);

            var s1 = await db.NoteSketches.SingleAsync(s => s.Id == embeddedSketch1Id);
            Assert.Equal("Sketch", s1.Title);
            Assert.Equal("{}", s1.StrokeJson);
            Assert.Equal(1, s1.PageCount);

            var s2 = await db.NoteSketches.SingleAsync(s => s.Id == embeddedSketch2Id);
            Assert.Equal("Second Sketch", s2.Title);
            Assert.Equal("{\"version\":1}", s2.StrokeJson);
            Assert.Equal(2, s2.PageCount);

            // Unique LearnSessionId prevents duplicate scratchpad rows for the same session
            db.NoteSketches.Add(new NoteSketch
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                LearnSessionId = sessionId,
                CreatedAt = now,
                UpdatedAt = now,
            });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }

        // Deleting PreviewAttachment sets PreviewAttachmentId to null without deleting NoteSketch
        await using (var db = new AppDbContext(options))
        {
            var att = await db.Attachments.SingleAsync(a => a.Id == attachmentId);
            db.Attachments.Remove(att);
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            var s1 = await db.NoteSketches.SingleAsync(s => s.Id == embeddedSketch1Id);
            Assert.Null(s1.PreviewAttachmentId);
        }

        // Deleting primary sketch sets Note.PrimarySketchId to null without deleting Note
        await using (var db = new AppDbContext(options))
        {
            var primary = await db.NoteSketches.SingleAsync(s => s.Id == primarySketchId);
            db.NoteSketches.Remove(primary);
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            var hw = await db.Notes.SingleAsync(n => n.Id == handwrittenNoteId);
            Assert.Null(hw.PrimarySketchId);
        }

        // Deleting Note cascades its NoteSketches; deleting LearnSession cascades its Scratchpad
        await using (var db = new AppDbContext(options))
        {
            var md = await db.Notes.SingleAsync(n => n.Id == markdownNoteId);
            db.Notes.Remove(md);
            var session = await db.LearnSessions.SingleAsync(s => s.Id == sessionId);
            db.LearnSessions.Remove(session);
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            Assert.Empty(await db.NoteSketches.ToListAsync());
        }
    }

    [Fact]
    public async Task CalendarEventAlerts_DefaultToFalseAndThirtyMinutes_AndPersistExplicitValues()
    {
        await using var conn = new SqliteConnection("DataSource=:memory:");
        await conn.OpenAsync();

        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite(conn)
            .Options;

        var now = new DateTimeOffset(2026, 5, 10, 9, 0, 0, TimeSpan.Zero);
        var userId = Guid.NewGuid();
        var calendarId = Guid.NewGuid();
        var defaultEventId = Guid.NewGuid();
        var explicitEventId = Guid.NewGuid();

        await using (var db = new AppDbContext(options))
        {
            await db.Database.EnsureCreatedAsync();

            db.Users.Add(new User
            {
                Id = userId,
                Username = "alertuser",
                Email = "alertuser@atrium.local",
                DisplayName = "Alert User",
                PasswordHash = "hash",
                PasswordUpdatedAt = now,
                CreatedAt = now,
                UpdatedAt = now,
            });
            db.Calendars.Add(new UserCalendar
            {
                Id = calendarId,
                UserId = userId,
                Name = "Personal",
                CreatedAt = now,
                UpdatedAt = now,
            });
            db.CalendarEvents.AddRange(
                new CalendarEvent
                {
                    Id = defaultEventId,
                    CalendarId = calendarId,
                    UserId = userId,
                    Title = "Default Alert Event",
                    StartAt = now,
                    EndAt = now.AddHours(1),
                    CreatedAt = now,
                    UpdatedAt = now,
                },
                new CalendarEvent
                {
                    Id = explicitEventId,
                    CalendarId = calendarId,
                    UserId = userId,
                    Title = "Explicit Alert Event",
                    StartAt = now,
                    EndAt = now.AddHours(1),
                    Alert = true,
                    AlertLeadTime = 15,
                    CreatedAt = now,
                    UpdatedAt = now,
                });
            await db.SaveChangesAsync();
        }

        await using (var db = new AppDbContext(options))
        {
            var defaultEvent = await db.CalendarEvents.SingleAsync(e => e.Id == defaultEventId);
            Assert.False(defaultEvent.Alert);
            Assert.Equal(30, defaultEvent.AlertLeadTime);

            var explicitEvent = await db.CalendarEvents.SingleAsync(e => e.Id == explicitEventId);
            Assert.True(explicitEvent.Alert);
            Assert.Equal(15, explicitEvent.AlertLeadTime);
        }
    }
}
