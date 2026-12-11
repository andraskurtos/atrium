using Atrium.Api.Attachments;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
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
    }

    [Fact]
    public async Task StructuredLearningSchema_EnforcesDeleteBehaviorsDefaultsAndUniqueConstraints()
    {
        Assert.Equal("generated_plot", AttachmentKinds.GeneratedPlot);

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
}
