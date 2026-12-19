using Atrium.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<UserPreferences> UserPreferences => Set<UserPreferences>();
    public DbSet<RefreshSession> RefreshSessions => Set<RefreshSession>();
    public DbSet<Invite> Invites => Set<Invite>();
    public DbSet<AgentToken> AgentTokens => Set<AgentToken>();
    public DbSet<EmailMailbox> EmailMailboxes => Set<EmailMailbox>();
    public DbSet<EmailDigest> EmailDigests => Set<EmailDigest>();
    public DbSet<EmailSettings> EmailSettings => Set<EmailSettings>();
    public DbSet<AgentProposal> AgentProposals => Set<AgentProposal>();
    public DbSet<PushSubscription> PushSubscriptions => Set<PushSubscription>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<UserCalendar> Calendars => Set<UserCalendar>();
    public DbSet<CalendarEvent> CalendarEvents => Set<CalendarEvent>();
    public DbSet<UniversityCourse> UniversityCourses => Set<UniversityCourse>();
    public DbSet<UniversityCourseActivity> UniversityCourseActivities => Set<UniversityCourseActivity>();
    public DbSet<UniversityActivityItem> UniversityActivityItems => Set<UniversityActivityItem>();
    public DbSet<UniversityQuiz> UniversityQuizzes => Set<UniversityQuiz>();
    public DbSet<UniversityFlashcardDeck> UniversityFlashcardDecks => Set<UniversityFlashcardDeck>();
    public DbSet<UniversityExplainer> UniversityExplainers => Set<UniversityExplainer>();
    public DbSet<LearningCurriculum> LearningCurriculums => Set<LearningCurriculum>();
    public DbSet<LearningModule> LearningModules => Set<LearningModule>();
    public DbSet<LearningTopic> LearningTopics => Set<LearningTopic>();
    public DbSet<LearnSession> LearnSessions => Set<LearnSession>();
    public DbSet<LearnPage> LearnPages => Set<LearnPage>();
    public DbSet<QuizAttempt> QuizAttempts => Set<QuizAttempt>();
    public DbSet<QuizQuestionAttempt> QuizQuestionAttempts => Set<QuizQuestionAttempt>();
    public DbSet<TopicMasteryState> TopicMasteryStates => Set<TopicMasteryState>();
    public DbSet<FsrsReviewLog> FsrsReviewLogs => Set<FsrsReviewLog>();
    public DbSet<DailyCheckItem> DailyCheckItems => Set<DailyCheckItem>();
    public DbSet<DailyNote> DailyNotes => Set<DailyNote>();
    public DbSet<NoteFolder> NoteFolders => Set<NoteFolder>();
    public DbSet<Note> Notes => Set<Note>();
    public DbSet<NoteSketch> NoteSketches => Set<NoteSketch>();
    public DbSet<NoteTag> NoteTags => Set<NoteTag>();
    public DbSet<Attachment> Attachments => Set<Attachment>();
    public DbSet<AttachmentTextChunk> AttachmentTextChunks => Set<AttachmentTextChunk>();
    public DbSet<ChatThread> ChatThreads => Set<ChatThread>();
    public DbSet<ChatMessageEntity> ChatMessages => Set<ChatMessageEntity>();
    public DbSet<ChatAttachment> ChatAttachments => Set<ChatAttachment>();
    public DbSet<AiProvider> AiProviders => Set<AiProvider>();
    public DbSet<AiModel> AiModels => Set<AiModel>();
    public DbSet<KnowledgeConcept> KnowledgeConcepts => Set<KnowledgeConcept>();
    public DbSet<KnowledgeConceptTombstone> KnowledgeConceptTombstones => Set<KnowledgeConceptTombstone>();
    public DbSet<KnowledgeEdge> KnowledgeEdges => Set<KnowledgeEdge>();
    public DbSet<KnowledgeSourceLink> KnowledgeSourceLinks => Set<KnowledgeSourceLink>();
    public DbSet<KnowledgeExtractionJob> KnowledgeExtractionJobs => Set<KnowledgeExtractionJob>();
    public DbSet<Ingredient> Ingredients => Set<Ingredient>();
    public DbSet<Recipe> Recipes => Set<Recipe>();
    public DbSet<RecipeIngredient> RecipeIngredients => Set<RecipeIngredient>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);

        modelBuilder.Entity<User>(entity =>
        {
            entity.ToTable("users");
            entity.HasKey(u => u.Id);
            entity.Property(u => u.Id).HasColumnName("id");
            entity.Property(u => u.Username).HasColumnName("username").HasMaxLength(32).IsRequired();
            entity.Property(u => u.Email).HasColumnName("email").HasMaxLength(254).IsRequired();
            entity.Property(u => u.DisplayName).HasColumnName("display_name").HasMaxLength(50).IsRequired();
            entity.Property(u => u.Bio).HasColumnName("bio").HasMaxLength(120).IsRequired();
            entity.Property(u => u.Timezone).HasColumnName("timezone").HasMaxLength(64).IsRequired();
            entity.Property(u => u.AvatarDataUrl).HasColumnName("avatar_data_url");
            entity.Property(u => u.Role).HasColumnName("role").HasMaxLength(16).IsRequired();
            entity.Property(u => u.IsActive).HasColumnName("is_active").HasDefaultValue(true);
            entity.Property(u => u.PasswordHash).HasColumnName("password_hash").IsRequired();
            entity.Property(u => u.PasswordUpdatedAt).HasColumnName("password_updated_at");
            entity.Property(u => u.CreatedAt).HasColumnName("created_at");
            entity.Property(u => u.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(u => u.Username).IsUnique();
            entity.HasIndex(u => u.Email).IsUnique();
            entity.HasIndex(u => u.Role)
                .IsUnique()
                .HasDatabaseName("ix_users_single_owner")
                .HasFilter("\"role\" = 'Owner'");
        });

        modelBuilder.Entity<UserPreferences>(entity =>
        {
            entity.ToTable("user_preferences");
            entity.HasKey(p => p.UserId);
            entity.Property(p => p.UserId).HasColumnName("user_id");
            entity.Property(p => p.Theme).HasColumnName("theme").HasMaxLength(16).IsRequired();
            entity.Property(p => p.WeekStartsOn).HasColumnName("week_starts_on").HasMaxLength(16).IsRequired();
            entity.Property(p => p.TimeFormat).HasColumnName("time_format").HasMaxLength(8).IsRequired();
            entity.Property(p => p.RequireAgentApproval).HasColumnName("require_agent_approval");
            entity.Property(p => p.DefaultAllowAgentRead).HasColumnName("default_allow_agent_read").HasDefaultValue(true);
            entity.Property(p => p.MorningBrief).HasColumnName("morning_brief");
            entity.Property(p => p.EventReminders).HasColumnName("event_reminders");
            entity.Property(p => p.AiInferenceUrl).HasColumnName("ai_inference_url").HasMaxLength(500);
            entity.Property(p => p.AiModel).HasColumnName("ai_model").HasMaxLength(120);
            entity.Property(p => p.AiApiKeyEncrypted).HasColumnName("ai_api_key_encrypted").HasColumnType("text");
            entity.Property(p => p.DefaultAiModelId).HasColumnName("default_ai_model_id");
            entity.Property(p => p.DefaultVisionModelId).HasColumnName("default_vision_model_id");
            entity.Property(p => p.DefaultFastModelId).HasColumnName("default_fast_model_id");
            entity.Property(p => p.AutoExtractNotesToGraph).HasColumnName("auto_extract_notes_to_graph").HasDefaultValue(false);
            entity.Property(p => p.WebSearchProvider).HasColumnName("web_search_provider").HasMaxLength(32);
            entity.Property(p => p.WebSearchUrl).HasColumnName("web_search_url").HasMaxLength(500);
            entity.Property(p => p.WebSearchApiKeyEncrypted).HasColumnName("web_search_api_key_encrypted").HasColumnType("text");
            entity.Property(p => p.ShareAiConfigWithHousehold).HasColumnName("share_ai_config_with_household").HasDefaultValue(false);
            entity.Property(p => p.UseOwnerAiConfig).HasColumnName("use_owner_ai_config");
            entity.Property(p => p.TtsProvider).HasColumnName("tts_provider").HasMaxLength(32).HasDefaultValue("browser").ValueGeneratedNever().IsRequired();
            entity.Property(p => p.TtsBaseUrl).HasColumnName("tts_base_url").HasMaxLength(500);
            entity.Property(p => p.TtsApiKeyEncrypted).HasColumnName("tts_api_key_encrypted").HasColumnType("text");
            entity.Property(p => p.TtsModel).HasColumnName("tts_model").HasMaxLength(120);
            entity.Property(p => p.TtsVoice).HasColumnName("tts_voice").HasMaxLength(160);
            entity.Property(p => p.TtsRate).HasColumnName("tts_rate").HasPrecision(3, 2).HasDefaultValue(1.00m).ValueGeneratedNever();
            entity.Property(p => p.SttProvider).HasColumnName("stt_provider").HasMaxLength(32).HasDefaultValue("browser").ValueGeneratedNever().IsRequired();
            entity.Property(p => p.SttBaseUrl).HasColumnName("stt_base_url").HasMaxLength(500);
            entity.Property(p => p.SttApiKeyEncrypted).HasColumnName("stt_api_key_encrypted").HasColumnType("text");
            entity.Property(p => p.SttModel).HasColumnName("stt_model").HasMaxLength(120);
            entity.Property(p => p.SttLanguage).HasColumnName("stt_language").HasMaxLength(24);
            entity.Property(p => p.EnablePushNotifications).HasColumnName("enable_push_notifications").HasDefaultValue(false).ValueGeneratedNever();
            entity.Property(p => p.NotifyExamRisk).HasColumnName("notify_exam_risk").HasDefaultValue(false).ValueGeneratedNever();
            entity.Property(p => p.NotifyStudyNext).HasColumnName("notify_study_next").HasDefaultValue(false).ValueGeneratedNever();
            entity.Property(p => p.NotifyEmailDigest).HasColumnName("notify_email_digest").HasDefaultValue(false).ValueGeneratedNever();
            entity.Property(p => p.NotifyProposals).HasColumnName("notify_proposals").HasDefaultValue(false).ValueGeneratedNever();
            entity.Property(p => p.NotifyEvents).HasColumnName("notify_events").HasDefaultValue(false).ValueGeneratedNever();
            entity.Property(p => p.NotifyDeadlines).HasColumnName("notify_deadlines").HasDefaultValue(false).ValueGeneratedNever();
            entity.Property(p => p.NotifyIntervalHours).HasColumnName("notify_interval_hours").HasDefaultValue(24).ValueGeneratedNever();
            entity.Property(p => p.NotifyWindowStart).HasColumnName("notify_window_start").HasColumnType("time").HasDefaultValue(new TimeOnly(8, 0)).ValueGeneratedNever();
            entity.Property(p => p.NotifyWindowEnd).HasColumnName("notify_window_end").HasColumnType("time").HasDefaultValue(new TimeOnly(22, 0)).ValueGeneratedNever();
            entity.Property(p => p.NotifyExamHorizonDays).HasColumnName("notify_exam_horizon_days").HasDefaultValue(14).ValueGeneratedNever();
            entity.Property(p => p.NotifyDeadlineHorizonDays).HasColumnName("notify_deadline_horizon_days").HasDefaultValue(7).ValueGeneratedNever();

            entity.HasOne(p => p.User)
                .WithOne(u => u.Preferences)
                .HasForeignKey<UserPreferences>(p => p.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(p => p.DefaultAiModel)
                .WithMany()
                .HasForeignKey(p => p.DefaultAiModelId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(p => p.DefaultVisionModel)
                .WithMany()
                .HasForeignKey(p => p.DefaultVisionModelId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(p => p.DefaultFastModel)
                .WithMany()
                .HasForeignKey(p => p.DefaultFastModelId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<RefreshSession>(entity =>
        {
            entity.ToTable("refresh_sessions");
            entity.HasKey(s => s.Id);
            entity.Property(s => s.Id).HasColumnName("id");
            entity.Property(s => s.UserId).HasColumnName("user_id");
            entity.Property(s => s.FamilyId).HasColumnName("family_id");
            entity.Property(s => s.FamilyCreatedAt).HasColumnName("family_created_at");
            entity.Property(s => s.TokenHash).HasColumnName("token_hash").HasMaxLength(64).IsRequired();
            entity.Property(s => s.DeviceLabel).HasColumnName("device_label").HasMaxLength(120).IsRequired();
            entity.Property(s => s.IpAddress).HasColumnName("ip_address").HasMaxLength(64).IsRequired();
            entity.Property(s => s.CreatedAt).HasColumnName("created_at");
            entity.Property(s => s.LastActiveAt).HasColumnName("last_active_at");
            entity.Property(s => s.ExpiresAt).HasColumnName("expires_at");
            entity.Property(s => s.RevokedAt).HasColumnName("revoked_at");
            entity.Property(s => s.ReplacedBySessionId).HasColumnName("replaced_by_session_id");

            entity.HasIndex(s => s.UserId);
            entity.HasIndex(s => s.FamilyId);
            entity.HasIndex(s => s.TokenHash).IsUnique();

            entity.HasOne(s => s.User)
                .WithMany(u => u.RefreshSessions)
                .HasForeignKey(s => s.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Invite>(entity =>
        {
            entity.ToTable("invites");
            entity.HasKey(i => i.Id);
            entity.Property(i => i.Id).HasColumnName("id");
            entity.Property(i => i.CreatedByUserId).HasColumnName("created_by_user_id");
            entity.Property(i => i.CodePrefix).HasColumnName("code_prefix").HasMaxLength(16).IsRequired();
            entity.Property(i => i.CodeHash).HasColumnName("code_hash").HasMaxLength(64).IsRequired();
            entity.Property(i => i.Label).HasColumnName("label").HasMaxLength(80);
            entity.Property(i => i.ExpiresAt).HasColumnName("expires_at");
            entity.Property(i => i.UsedAt).HasColumnName("used_at");
            entity.Property(i => i.UsedByUserId).HasColumnName("used_by_user_id");
            entity.Property(i => i.RevokedAt).HasColumnName("revoked_at");
            entity.Property(i => i.CreatedAt).HasColumnName("created_at");

            entity.HasIndex(i => i.CodeHash).IsUnique();

            entity.HasOne(i => i.CreatedByUser)
                .WithMany()
                .HasForeignKey(i => i.CreatedByUserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(i => i.UsedByUser)
                .WithMany()
                .HasForeignKey(i => i.UsedByUserId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<AgentToken>(entity =>
        {
            entity.ToTable("agent_tokens");
            entity.HasKey(t => t.Id);
            entity.Property(t => t.Id).HasColumnName("id");
            entity.Property(t => t.UserId).HasColumnName("user_id");
            entity.Property(t => t.Name).HasColumnName("name").HasMaxLength(80).IsRequired();
            entity.Property(t => t.Prefix).HasColumnName("prefix").HasMaxLength(20).IsRequired();
            entity.Property(t => t.TokenHash).HasColumnName("token_hash").HasMaxLength(64).IsRequired();
            entity.Property(t => t.Scopes).HasColumnName("scopes").HasMaxLength(256).IsRequired();
            entity.Property(t => t.CreatedAt).HasColumnName("created_at");
            entity.Property(t => t.LastUsedAt).HasColumnName("last_used_at");
            entity.Property(t => t.RevokedAt).HasColumnName("revoked_at");

            entity.HasIndex(t => t.UserId);
            entity.HasIndex(t => t.TokenHash).IsUnique();

            entity.HasOne(t => t.User)
                .WithMany(u => u.AgentTokens)
                .HasForeignKey(t => t.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<EmailMailbox>(entity =>
        {
            entity.ToTable("email_mailboxes");
            entity.HasKey(m => m.Id);
            entity.Property(m => m.Id).HasColumnName("id");
            entity.Property(m => m.UserId).HasColumnName("user_id");
            entity.Property(m => m.Label).HasColumnName("label").HasMaxLength(80).IsRequired();
            entity.Property(m => m.Host).HasColumnName("host").HasMaxLength(255).IsRequired();
            entity.Property(m => m.Port).HasColumnName("port");
            entity.Property(m => m.Username).HasColumnName("username").HasMaxLength(255).IsRequired();
            entity.Property(m => m.PasswordEncrypted).HasColumnName("password_encrypted").HasColumnType("text").IsRequired();
            entity.Property(m => m.UseSsl).HasColumnName("use_ssl").HasDefaultValue(true);
            entity.Property(m => m.SummariesEnabled).HasColumnName("summaries_enabled").HasDefaultValue(true);
            entity.Property(m => m.SuggestionsEnabled).HasColumnName("suggestions_enabled").HasDefaultValue(true);
            entity.Property(m => m.LastSyncAt).HasColumnName("last_sync_at");
            entity.Property(m => m.CreatedAt).HasColumnName("created_at");
            entity.Property(m => m.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(m => m.UserId);

            entity.HasOne(m => m.User)
                .WithMany()
                .HasForeignKey(m => m.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<EmailDigest>(entity =>
        {
            entity.ToTable("email_digests");
            entity.HasKey(d => d.Id);
            entity.Property(d => d.Id).HasColumnName("id");
            entity.Property(d => d.UserId).HasColumnName("user_id");
            entity.Property(d => d.DateKey).HasColumnName("date_key").HasColumnType("date");
            entity.Property(d => d.OverallSummary).HasColumnName("overall_summary").HasColumnType("text").IsRequired();
            entity.Property(d => d.ItemsJson).HasColumnName("items_json").HasColumnType("text").IsRequired();
            entity.Property(d => d.Trigger).HasColumnName("trigger").HasMaxLength(16).IsRequired();
            entity.Property(d => d.GeneratedAt).HasColumnName("generated_at");
            entity.Property(d => d.CreatedAt).HasColumnName("created_at");
            entity.Property(d => d.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(d => d.UserId);
            entity.HasIndex(d => new { d.UserId, d.DateKey })
                .IsUnique()
                .HasDatabaseName("ix_email_digests_user_date_key");

            entity.HasOne(d => d.User)
                .WithMany()
                .HasForeignKey(d => d.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<EmailSettings>(entity =>
        {
            entity.ToTable("email_settings");
            entity.HasKey(s => s.Id);
            entity.Property(s => s.Id).HasColumnName("id");
            entity.Property(s => s.UserId).HasColumnName("user_id");
            entity.Property(s => s.DigestEnabled).HasColumnName("digest_enabled");
            entity.Property(s => s.DigestFrequency).HasColumnName("digest_frequency").HasMaxLength(16).IsRequired();
            entity.Property(s => s.DigestIntervalHours).HasColumnName("digest_interval_hours");
            entity.Property(s => s.DigestTime).HasColumnName("digest_time").HasColumnType("time");
            entity.Property(s => s.DigestLastRunAt).HasColumnName("digest_last_run_at");
            entity.Property(s => s.ExtractionEnabled).HasColumnName("extraction_enabled");
            entity.Property(s => s.ExtractionFrequency).HasColumnName("extraction_frequency").HasMaxLength(16).IsRequired();
            entity.Property(s => s.ExtractionIntervalHours).HasColumnName("extraction_interval_hours");
            entity.Property(s => s.ExtractionTime).HasColumnName("extraction_time").HasColumnType("time");
            entity.Property(s => s.ExtractionLastRunAt).HasColumnName("extraction_last_run_at");
            entity.Property(s => s.ImportanceWindowDays).HasColumnName("importance_window_days");
            entity.Property(s => s.ExcludedCategoriesJson).HasColumnName("excluded_categories_json").HasColumnType("text").IsRequired();
            entity.Property(s => s.CreatedAt).HasColumnName("created_at");
            entity.Property(s => s.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(s => s.UserId)
                .IsUnique()
                .HasDatabaseName("ix_email_settings_user_id");

            entity.HasOne(s => s.User)
                .WithMany()
                .HasForeignKey(s => s.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<AgentProposal>(entity =>
        {
            entity.ToTable("agent_proposals");
            entity.HasKey(p => p.Id);
            entity.Property(p => p.Id).HasColumnName("id");
            entity.Property(p => p.UserId).HasColumnName("user_id");
            entity.Property(p => p.SourceType).HasColumnName("source_type").HasMaxLength(16).IsRequired();
            entity.Property(p => p.SourceMailboxId).HasColumnName("source_mailbox_id");
            entity.Property(p => p.SourceSender).HasColumnName("source_sender").HasMaxLength(255);
            entity.Property(p => p.SourceSubject).HasColumnName("source_subject").HasMaxLength(300);
            entity.Property(p => p.SourceSnippet).HasColumnName("source_snippet").HasMaxLength(500);
            entity.Property(p => p.TargetType).HasColumnName("target_type").HasMaxLength(16).IsRequired();
            entity.Property(p => p.TargetId).HasColumnName("target_id");
            entity.Property(p => p.ChangesJson).HasColumnName("changes_json").HasColumnType("text").IsRequired();
            entity.Property(p => p.Status).HasColumnName("status").HasMaxLength(16).HasDefaultValue("pending").IsRequired();
            entity.Property(p => p.CreatedAt).HasColumnName("created_at");
            entity.Property(p => p.ResolvedAt).HasColumnName("resolved_at");

            entity.HasIndex(p => p.UserId);
            entity.HasIndex(p => new { p.UserId, p.Status });

            entity.HasOne(p => p.User)
                .WithMany()
                .HasForeignKey(p => p.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<PushSubscription>(entity =>
        {
            entity.ToTable("push_subscriptions");
            entity.HasKey(s => s.Id);
            entity.Property(s => s.Id).HasColumnName("id");
            entity.Property(s => s.UserId).HasColumnName("user_id");
            entity.Property(s => s.Endpoint).HasColumnName("endpoint").HasColumnType("text").IsRequired();
            entity.Property(s => s.P256dh).HasColumnName("p256dh").HasMaxLength(255).IsRequired();
            entity.Property(s => s.Auth).HasColumnName("auth").HasMaxLength(255).IsRequired();
            entity.Property(s => s.DeviceLabel).HasColumnName("device_label").HasMaxLength(100).IsRequired();
            entity.Property(s => s.CreatedAt).HasColumnName("created_at");
            entity.Property(s => s.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(s => s.UserId)
                .HasDatabaseName("ix_push_subscriptions_user_id");

            entity.HasIndex(s => new { s.UserId, s.Endpoint })
                .IsUnique()
                .HasDatabaseName("ix_push_subscriptions_user_id_endpoint");

            entity.HasOne(s => s.User)
                .WithMany()
                .HasForeignKey(s => s.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Notification>(entity =>
        {
            entity.ToTable("notifications");
            entity.HasKey(n => n.Id);
            entity.Property(n => n.Id).HasColumnName("id");
            entity.Property(n => n.UserId).HasColumnName("user_id");
            entity.Property(n => n.TriggerType).HasColumnName("trigger_type").HasMaxLength(64).IsRequired();
            entity.Property(n => n.DedupKey).HasColumnName("dedup_key").HasMaxLength(200).IsRequired();
            entity.Property(n => n.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(n => n.Body).HasColumnName("body").HasMaxLength(1000).IsRequired();
            entity.Property(n => n.TargetUrl).HasColumnName("target_url").HasMaxLength(500);
            entity.Property(n => n.DeliveryState).HasColumnName("delivery_state").HasMaxLength(16).IsRequired();
            entity.Property(n => n.CreatedAt).HasColumnName("created_at");
            entity.Property(n => n.DeliveredAt).HasColumnName("delivered_at");

            entity.HasIndex(n => n.UserId)
                .HasDatabaseName("ix_notifications_user_id");

            entity.HasIndex(n => new { n.UserId, n.DedupKey })
                .IsUnique()
                .HasDatabaseName("ix_notifications_user_id_dedup_key");

            entity.HasOne(n => n.User)
                .WithMany()
                .HasForeignKey(n => n.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<UserCalendar>(entity =>
        {
            entity.ToTable("calendars");
            entity.HasKey(c => c.Id);
            entity.Property(c => c.Id).HasColumnName("id");
            entity.Property(c => c.UserId).HasColumnName("user_id");
            entity.Property(c => c.Name).HasColumnName("name").HasMaxLength(80).IsRequired();
            entity.Property(c => c.Description).HasColumnName("description").HasMaxLength(280).IsRequired();
            entity.Property(c => c.Color).HasColumnName("color").HasMaxLength(16).IsRequired();
            entity.Property(c => c.Timezone).HasColumnName("timezone").HasMaxLength(64).IsRequired();
            entity.Property(c => c.IsDefault).HasColumnName("is_default").HasDefaultValue(false);
            entity.Property(c => c.IsVisible).HasColumnName("is_visible").HasDefaultValue(true);
            entity.Property(c => c.Module).HasColumnName("module").HasMaxLength(32);
            entity.Property(c => c.CreatedAt).HasColumnName("created_at");
            entity.Property(c => c.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(c => c.UserId);
            entity.HasIndex(c => new { c.UserId, c.Module })
                .IsUnique()
                .HasDatabaseName("ix_calendars_user_module")
                .HasFilter("\"module\" IS NOT NULL");

            entity.HasOne(c => c.User)
                .WithMany(u => u.Calendars)
                .HasForeignKey(c => c.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<CalendarEvent>(entity =>
        {
            entity.ToTable("calendar_events");
            entity.HasKey(e => e.Id);
            entity.Property(e => e.Id).HasColumnName("id");
            entity.Property(e => e.CalendarId).HasColumnName("calendar_id");
            entity.Property(e => e.UserId).HasColumnName("user_id");
            entity.Property(e => e.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(e => e.Description).HasColumnName("description");
            entity.Property(e => e.Location).HasColumnName("location").HasMaxLength(280);
            entity.Property(e => e.StartAt).HasColumnName("start_at");
            entity.Property(e => e.EndAt).HasColumnName("end_at");
            entity.Property(e => e.IsAllDay).HasColumnName("is_all_day").HasDefaultValue(false);
            entity.Property(e => e.Alert).HasColumnName("alert").HasDefaultValue(false);
            entity.Property(e => e.AlertLeadTime).HasColumnName("alert_lead_time").HasDefaultValue(30);
            entity.Property(e => e.Timezone).HasColumnName("timezone").HasMaxLength(64);
            entity.Property(e => e.Status).HasColumnName("status").HasMaxLength(16).IsRequired();
            entity.Property(e => e.ExternalUid).HasColumnName("external_uid").HasMaxLength(255);
            entity.Property(e => e.RecurrenceRule).HasColumnName("recurrence_rule").HasMaxLength(255);
            entity.Property(e => e.RecurrenceMasterId).HasColumnName("recurrence_master_id");
            entity.Property(e => e.RecurrenceOriginalStartAt).HasColumnName("recurrence_original_start_at");
            entity.Property(e => e.IsRecurrenceExceptionDeleted).HasColumnName("is_recurrence_exception_deleted").HasDefaultValue(false);
            entity.Property(e => e.Source).HasColumnName("source").HasMaxLength(80);
            entity.Property(e => e.CreatedAt).HasColumnName("created_at");
            entity.Property(e => e.UpdatedAt).HasColumnName("updated_at");
            entity.Property(e => e.DeletedAt).HasColumnName("deleted_at");
            entity.Property(e => e.Version).HasColumnName("version").HasDefaultValue(1).IsConcurrencyToken();

            entity.HasIndex(e => new { e.UserId, e.StartAt, e.EndAt });
            entity.HasIndex(e => new { e.CalendarId, e.StartAt });
            entity.HasIndex(e => new { e.CalendarId, e.ExternalUid })
                .IsUnique()
                .HasDatabaseName("ix_calendar_events_calendar_external_uid")
                .HasFilter("\"external_uid\" IS NOT NULL");
            entity.HasIndex(e => new { e.RecurrenceMasterId, e.RecurrenceOriginalStartAt })
                .IsUnique()
                .HasDatabaseName("ix_calendar_events_master_original_start")
                .HasFilter("\"recurrence_master_id\" IS NOT NULL");

            entity.HasOne(e => e.Calendar)
                .WithMany(c => c.Events)
                .HasForeignKey(e => e.CalendarId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.User)
                .WithMany()
                .HasForeignKey(e => e.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.RecurrenceMaster)
                .WithMany(m => m.RecurrenceOverrides)
                .HasForeignKey(e => e.RecurrenceMasterId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<UniversityCourse>(entity =>
        {
            entity.ToTable("university_courses");
            entity.HasKey(c => c.Id);
            entity.Property(c => c.Id).HasColumnName("id");
            entity.Property(c => c.UserId).HasColumnName("user_id");
            entity.Property(c => c.Name).HasColumnName("name").HasMaxLength(140).IsRequired();
            entity.Property(c => c.Code).HasColumnName("code").HasMaxLength(32);
            entity.Property(c => c.Semester).HasColumnName("semester").HasMaxLength(64);
            entity.Property(c => c.Description).HasColumnName("description");
            entity.Property(c => c.Instructor).HasColumnName("instructor").HasMaxLength(120);
            entity.Property(c => c.Credits).HasColumnName("credits").HasPrecision(5, 2);
            entity.Property(c => c.Color).HasColumnName("color").HasMaxLength(16).IsRequired();
            entity.Property(c => c.Status).HasColumnName("status").HasMaxLength(16).HasDefaultValue("active").IsRequired();
            entity.Property(c => c.FinalGradeEquation).HasColumnName("final_grade_equation").HasMaxLength(1000);
            entity.Property(c => c.GradeScaleJson).HasColumnName("grade_scale_json").HasColumnType("text");
            entity.Property(c => c.TargetGradeLabel).HasColumnName("target_grade_label").HasMaxLength(64);
            entity.Property(c => c.TargetMasteryPercent).HasColumnName("target_mastery_percent");
            entity.Property(c => c.MetadataJson).HasColumnName("metadata_json");
            entity.Property(c => c.CreatedAt).HasColumnName("created_at");
            entity.Property(c => c.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(c => new { c.UserId, c.Semester });
            entity.HasIndex(c => new { c.UserId, c.Status });

            entity.HasOne(c => c.User)
                .WithMany(u => u.UniversityCourses)
                .HasForeignKey(c => c.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<UniversityCourseActivity>(entity =>
        {
            entity.ToTable("university_course_activities");
            entity.HasKey(a => a.Id);
            entity.Property(a => a.Id).HasColumnName("id");
            entity.Property(a => a.CourseId).HasColumnName("course_id");
            entity.Property(a => a.UserId).HasColumnName("user_id");
            entity.Property(a => a.ActivityType).HasColumnName("activity_type").HasMaxLength(32).IsRequired();
            entity.Property(a => a.Title).HasColumnName("title").HasMaxLength(120);
            entity.Property(a => a.Description).HasColumnName("description");
            entity.Property(a => a.DefaultLocation).HasColumnName("default_location").HasMaxLength(280);
            entity.Property(a => a.MinAttendanceCount).HasColumnName("min_attendance_count");
            entity.Property(a => a.MinAttendancePercent).HasColumnName("min_attendance_percent").HasPrecision(5, 2);
            entity.Property(a => a.PlannedTotalCount).HasColumnName("planned_total_count");
            entity.Property(a => a.SortOrder).HasColumnName("sort_order").HasDefaultValue(0);
            entity.Property(a => a.RequiredForSignature).HasColumnName("required_for_signature").HasDefaultValue(true).ValueGeneratedNever();
            entity.Property(a => a.DefaultPassingGradePercent).HasColumnName("default_passing_grade_percent").HasPrecision(5, 2);
            entity.Property(a => a.MetadataJson).HasColumnName("metadata_json");
            entity.Property(a => a.CreatedAt).HasColumnName("created_at");
            entity.Property(a => a.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(a => new { a.CourseId, a.SortOrder });
            entity.HasIndex(a => a.UserId);

            entity.HasOne(a => a.Course)
                .WithMany(c => c.Activities)
                .HasForeignKey(a => a.CourseId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(a => a.User)
                .WithMany()
                .HasForeignKey(a => a.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<UniversityActivityItem>(entity =>
        {
            entity.ToTable("university_activity_items");
            entity.HasKey(i => i.Id);
            entity.Property(i => i.Id).HasColumnName("id");
            entity.Property(i => i.ActivityId).HasColumnName("activity_id");
            entity.Property(i => i.CourseId).HasColumnName("course_id");
            entity.Property(i => i.UserId).HasColumnName("user_id");
            entity.Property(i => i.CalendarEventId).HasColumnName("calendar_event_id");
            entity.Property(i => i.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(i => i.Theme).HasColumnName("theme");
            entity.Property(i => i.Notes).HasColumnName("notes");
            entity.Property(i => i.SequenceNumber).HasColumnName("sequence_number");
            entity.Property(i => i.AttendanceStatus).HasColumnName("attendance_status").HasMaxLength(16).HasDefaultValue("pending").IsRequired();
            entity.Property(i => i.GradePercent).HasColumnName("grade_percent").HasPrecision(6, 2);
            entity.Property(i => i.GradeScore).HasColumnName("grade_score").HasPrecision(8, 2);
            entity.Property(i => i.GradeMaxScore).HasColumnName("grade_max_score").HasPrecision(8, 2);
            entity.Property(i => i.PassingGradePercent).HasColumnName("passing_grade_percent").HasPrecision(5, 2);
            entity.Property(i => i.RequiredForSignature).HasColumnName("required_for_signature");
            entity.Property(i => i.IsCompleted).HasColumnName("is_completed").HasDefaultValue(false);
            entity.Property(i => i.ExamScopeItemIdsJson).HasColumnName("exam_scope_item_ids_json");
            entity.Property(i => i.ExamTargetMasteryPercent).HasColumnName("exam_target_mastery_percent");
            entity.Property(i => i.MetadataJson).HasColumnName("metadata_json");
            entity.Property(i => i.CreatedAt).HasColumnName("created_at");
            entity.Property(i => i.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(i => new { i.ActivityId, i.SequenceNumber });
            entity.HasIndex(i => i.CourseId);
            entity.HasIndex(i => i.UserId);
            entity.HasIndex(i => i.CalendarEventId)
                .IsUnique()
                .HasDatabaseName("ix_university_activity_items_calendar_event")
                .HasFilter("\"calendar_event_id\" IS NOT NULL");

            entity.HasOne(i => i.Activity)
                .WithMany(a => a.Items)
                .HasForeignKey(i => i.ActivityId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(i => i.Course)
                .WithMany()
                .HasForeignKey(i => i.CourseId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(i => i.User)
                .WithMany()
                .HasForeignKey(i => i.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(i => i.CalendarEvent)
                .WithMany()
                .HasForeignKey(i => i.CalendarEventId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<DailyCheckItem>(entity =>
        {
            entity.ToTable("daily_check_items");
            entity.HasKey(i => i.Id);
            entity.Property(i => i.Id).HasColumnName("id");
            entity.Property(i => i.UserId).HasColumnName("user_id");
            entity.Property(i => i.Date).HasColumnName("date").HasColumnType("date");
            entity.Property(i => i.Title).HasColumnName("title").HasMaxLength(280).IsRequired();
            entity.Property(i => i.IsCompleted).HasColumnName("is_completed").HasDefaultValue(false);
            entity.Property(i => i.CompletedAt).HasColumnName("completed_at");
            entity.Property(i => i.DueTime).HasColumnName("due_time").HasMaxLength(5);
            entity.Property(i => i.SortOrder).HasColumnName("sort_order").HasDefaultValue(0);
            entity.Property(i => i.CreatedAt).HasColumnName("created_at");
            entity.Property(i => i.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(i => new { i.UserId, i.Date, i.SortOrder, i.CreatedAt })
                .HasDatabaseName("ix_daily_check_items_user_date_sort");

            entity.HasOne(i => i.User)
                .WithMany()
                .HasForeignKey(i => i.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<DailyNote>(entity =>
        {
            entity.ToTable("daily_notes");
            entity.HasKey(n => n.Id);
            entity.Property(n => n.Id).HasColumnName("id");
            entity.Property(n => n.UserId).HasColumnName("user_id");
            entity.Property(n => n.Date).HasColumnName("date").HasColumnType("date");
            entity.Property(n => n.Content).HasColumnName("content").HasMaxLength(10000).IsRequired();
            entity.Property(n => n.CreatedAt).HasColumnName("created_at");
            entity.Property(n => n.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(n => new { n.UserId, n.Date })
                .IsUnique()
                .HasDatabaseName("ix_daily_notes_user_date");

            entity.HasOne(n => n.User)
                .WithMany()
                .HasForeignKey(n => n.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<NoteFolder>(entity =>
        {
            entity.ToTable("note_folders");
            entity.HasKey(f => f.Id);
            entity.Property(f => f.Id).HasColumnName("id");
            entity.Property(f => f.UserId).HasColumnName("user_id");
            entity.Property(f => f.ParentFolderId).HasColumnName("parent_folder_id");
            entity.Property(f => f.Name).HasColumnName("name").HasMaxLength(120).IsRequired();
            entity.Property(f => f.AllowAgentRead).HasColumnName("allow_agent_read").HasDefaultValue(true);
            entity.Property(f => f.SyncToKnowledgeGraph).HasColumnName("sync_to_knowledge_graph");
            entity.Property(f => f.SortOrder).HasColumnName("sort_order").HasDefaultValue(0);
            entity.Property(f => f.Version).HasColumnName("version").HasDefaultValue(1).IsConcurrencyToken();
            entity.Property(f => f.CreatedAt).HasColumnName("created_at");
            entity.Property(f => f.UpdatedAt).HasColumnName("updated_at");
            entity.Property(f => f.DeletedAt).HasColumnName("deleted_at");

            entity.HasIndex(f => f.ParentFolderId);
            entity.HasIndex(f => new { f.UserId, f.ParentFolderId, f.DeletedAt })
                .HasDatabaseName("ix_note_folders_user_parent");

            entity.HasOne(f => f.User)
                .WithMany()
                .HasForeignKey(f => f.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(f => f.ParentFolder)
                .WithMany(f => f.ChildFolders)
                .HasForeignKey(f => f.ParentFolderId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Note>(entity =>
        {
            entity.ToTable("notes");
            entity.HasKey(n => n.Id);
            entity.Property(n => n.Id).HasColumnName("id");
            entity.Property(n => n.UserId).HasColumnName("user_id");
            entity.Property(n => n.FolderId).HasColumnName("folder_id");
            entity.Property(n => n.UniversityCourseId).HasColumnName("university_course_id");
            entity.Property(n => n.UniversityActivityItemId).HasColumnName("university_activity_item_id");
            entity.Property(n => n.LearningCurriculumId).HasColumnName("learning_curriculum_id");
            entity.Property(n => n.LearningTopicId).HasColumnName("learning_topic_id");
            entity.Property(n => n.CalendarEventId).HasColumnName("calendar_event_id");
            entity.Property(n => n.CalendarOccurrenceStartAt).HasColumnName("calendar_occurrence_start_at");
            entity.Property(n => n.DailyDate).HasColumnName("daily_date").HasColumnType("date");
            entity.Property(n => n.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(n => n.Content).HasColumnName("content").IsRequired();
            entity.Property(n => n.ReadAloudScript).HasColumnName("read_aloud_script").HasColumnType("text");
            entity.Property(n => n.ContentHash).HasColumnName("content_hash").HasMaxLength(64).IsRequired();
            entity.Property(n => n.Version).HasColumnName("version").HasDefaultValue(1).IsConcurrencyToken();
            entity.Property(n => n.AllowAgentRead).HasColumnName("allow_agent_read").HasDefaultValue(true);
            entity.Property(n => n.SyncToKnowledgeGraph).HasColumnName("sync_to_knowledge_graph");
            entity.Property(n => n.NoteKind).HasColumnName("note_kind").HasMaxLength(24).HasDefaultValue("markdown").ValueGeneratedNever().IsRequired();
            entity.Property(n => n.PrimarySketchId).HasColumnName("primary_sketch_id");
            entity.Property(n => n.CreatedAt).HasColumnName("created_at");
            entity.Property(n => n.UpdatedAt).HasColumnName("updated_at");
            entity.Property(n => n.DeletedAt).HasColumnName("deleted_at");

            entity.HasIndex(n => n.FolderId);
            entity.HasIndex(n => new { n.UserId, n.FolderId, n.DeletedAt })
                .HasDatabaseName("ix_notes_user_folder_deleted");
            entity.HasIndex(n => new { n.UserId, n.UpdatedAt })
                .HasDatabaseName("ix_notes_user_updated");
            entity.HasIndex(n => new { n.UserId, n.UniversityCourseId, n.DeletedAt })
                .HasDatabaseName("ix_notes_user_uni_course");
            entity.HasIndex(n => new { n.UserId, n.CalendarEventId, n.DeletedAt })
                .HasDatabaseName("ix_notes_user_calendar_event");
            entity.HasIndex(n => new { n.UserId, n.UniversityActivityItemId, n.DeletedAt })
                .HasDatabaseName("ix_notes_user_uni_item");
            entity.HasIndex(n => new { n.UserId, n.LearningTopicId, n.DeletedAt })
                .HasDatabaseName("ix_notes_user_learning_topic");
            entity.HasIndex(n => new { n.CalendarEventId, n.CalendarOccurrenceStartAt })
                .IsUnique()
                .HasDatabaseName("ix_notes_event_occurrence_unique")
                .HasFilter("\"calendar_event_id\" IS NOT NULL AND \"calendar_occurrence_start_at\" IS NOT NULL AND \"deleted_at\" IS NULL");
            entity.HasIndex(n => n.CalendarEventId)
                .IsUnique()
                .HasDatabaseName("ix_notes_event_shared_unique")
                .HasFilter("\"calendar_event_id\" IS NOT NULL AND \"calendar_occurrence_start_at\" IS NULL AND \"deleted_at\" IS NULL");
            entity.HasIndex(n => new { n.UserId, n.DailyDate })
                .IsUnique()
                .HasDatabaseName("ix_notes_daily_date_unique")
                .HasFilter("\"daily_date\" IS NOT NULL AND \"deleted_at\" IS NULL");

            entity.HasOne(n => n.User)
                .WithMany()
                .HasForeignKey(n => n.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(n => n.Folder)
                .WithMany(f => f.Notes)
                .HasForeignKey(n => n.FolderId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(n => n.UniversityCourse)
                .WithMany()
                .HasForeignKey(n => n.UniversityCourseId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(n => n.UniversityActivityItem)
                .WithMany()
                .HasForeignKey(n => n.UniversityActivityItemId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(n => n.LearningCurriculum)
                .WithMany()
                .HasForeignKey(n => n.LearningCurriculumId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(n => n.LearningTopic)
                .WithMany()
                .HasForeignKey(n => n.LearningTopicId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(n => n.CalendarEvent)
                .WithMany()
                .HasForeignKey(n => n.CalendarEventId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(n => n.PrimarySketch)
                .WithMany()
                .HasForeignKey(n => n.PrimarySketchId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<NoteSketch>(entity =>
        {
            entity.ToTable("note_sketches");
            entity.HasKey(s => s.Id);
            entity.Property(s => s.Id).HasColumnName("id");
            entity.Property(s => s.UserId).HasColumnName("user_id");
            entity.Property(s => s.NoteId).HasColumnName("note_id");
            entity.Property(s => s.LearnSessionId).HasColumnName("learn_session_id");
            entity.Property(s => s.Title).HasColumnName("title").HasMaxLength(160).HasDefaultValue("Sketch").ValueGeneratedNever().IsRequired();
            entity.Property(s => s.StrokeJson).HasColumnName("stroke_json").HasColumnType("text").HasDefaultValue("{}").ValueGeneratedNever().IsRequired();
            entity.Property(s => s.PreviewAttachmentId).HasColumnName("preview_attachment_id");
            entity.Property(s => s.PageCount).HasColumnName("page_count").HasDefaultValue(1).ValueGeneratedNever();
            entity.Property(s => s.CreatedAt).HasColumnName("created_at");
            entity.Property(s => s.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(s => new { s.UserId, s.NoteId })
                .HasDatabaseName("ix_note_sketches_user_note");
            entity.HasIndex(s => new { s.UserId, s.LearnSessionId })
                .HasDatabaseName("ix_note_sketches_user_learn_session");

            entity.HasOne(s => s.User)
                .WithMany()
                .HasForeignKey(s => s.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(s => s.Note)
                .WithMany(n => n.Sketches)
                .HasForeignKey(s => s.NoteId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(s => s.LearnSession)
                .WithOne(l => l.Scratchpad)
                .HasForeignKey<NoteSketch>(s => s.LearnSessionId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(s => s.PreviewAttachment)
                .WithMany()
                .HasForeignKey(s => s.PreviewAttachmentId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<Attachment>(entity =>
        {
            entity.ToTable("attachments");
            entity.HasKey(a => a.Id);
            entity.Property(a => a.Id).HasColumnName("id");
            entity.Property(a => a.UserId).HasColumnName("user_id");
            entity.Property(a => a.Kind).HasColumnName("kind").HasMaxLength(24).IsRequired();
            entity.Property(a => a.FileName).HasColumnName("file_name").HasMaxLength(255).IsRequired();
            entity.Property(a => a.ContentType).HasColumnName("content_type").HasMaxLength(127).IsRequired();
            entity.Property(a => a.SizeBytes).HasColumnName("size_bytes");
            entity.Property(a => a.Sha256).HasColumnName("sha256").HasMaxLength(64).IsRequired();
            entity.Property(a => a.StorageKey).HasColumnName("storage_key").HasMaxLength(255).IsRequired();
            entity.Property(a => a.NoteId).HasColumnName("note_id");
            entity.Property(a => a.UniversityCourseId).HasColumnName("university_course_id");
            entity.Property(a => a.UniversityActivityItemId).HasColumnName("university_activity_item_id");
            entity.Property(a => a.LearningCurriculumId).HasColumnName("learning_curriculum_id");
            entity.Property(a => a.LearningTopicId).HasColumnName("learning_topic_id");
            entity.Property(a => a.CalendarEventId).HasColumnName("calendar_event_id");
            entity.Property(a => a.CalendarOccurrenceStartAt).HasColumnName("calendar_occurrence_start_at");
            entity.Property(a => a.AllowAgentRead).HasColumnName("allow_agent_read").HasDefaultValue(true);
            entity.Property(a => a.TextExtractionStatus).HasColumnName("text_extraction_status").HasMaxLength(24).HasDefaultValue("pending").IsRequired();
            entity.Property(a => a.ExtractedPageCount).HasColumnName("extracted_page_count");
            entity.Property(a => a.TextExtractedAt).HasColumnName("text_extracted_at");
            entity.Property(a => a.CreatedAt).HasColumnName("created_at");
            entity.Property(a => a.DeletedAt).HasColumnName("deleted_at");

            entity.HasIndex(a => new { a.UserId, a.NoteId, a.DeletedAt })
                .HasDatabaseName("ix_attachments_user_note");
            entity.HasIndex(a => new { a.UserId, a.UniversityCourseId, a.DeletedAt })
                .HasDatabaseName("ix_attachments_user_uni_course");
            entity.HasIndex(a => new { a.UserId, a.UniversityActivityItemId, a.DeletedAt })
                .HasDatabaseName("ix_attachments_user_uni_item");
            entity.HasIndex(a => new { a.UserId, a.LearningTopicId, a.DeletedAt })
                .HasDatabaseName("ix_attachments_user_learning_topic");
            entity.HasIndex(a => new { a.UserId, a.CalendarEventId, a.DeletedAt })
                .HasDatabaseName("ix_attachments_user_calendar_event");

            entity.HasOne(a => a.User)
                .WithMany()
                .HasForeignKey(a => a.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(a => a.Note)
                .WithMany()
                .HasForeignKey(a => a.NoteId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(a => a.UniversityCourse)
                .WithMany()
                .HasForeignKey(a => a.UniversityCourseId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(a => a.UniversityActivityItem)
                .WithMany()
                .HasForeignKey(a => a.UniversityActivityItemId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(a => a.LearningCurriculum)
                .WithMany()
                .HasForeignKey(a => a.LearningCurriculumId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(a => a.LearningTopic)
                .WithMany()
                .HasForeignKey(a => a.LearningTopicId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(a => a.CalendarEvent)
                .WithMany()
                .HasForeignKey(a => a.CalendarEventId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<AttachmentTextChunk>(entity =>
        {
            entity.ToTable("attachment_text_chunks");
            entity.HasKey(c => c.Id);
            entity.Property(c => c.Id).HasColumnName("id");
            entity.Property(c => c.AttachmentId).HasColumnName("attachment_id");
            entity.Property(c => c.UserId).HasColumnName("user_id");
            entity.Property(c => c.ChunkIndex).HasColumnName("chunk_index");
            entity.Property(c => c.PageLabel).HasColumnName("page_label").HasMaxLength(64).IsRequired();
            entity.Property(c => c.Content).HasColumnName("content").IsRequired();
            entity.Property(c => c.CharCount).HasColumnName("char_count");
            entity.Property(c => c.CreatedAt).HasColumnName("created_at");

            entity.HasIndex(c => new { c.AttachmentId, c.ChunkIndex })
                .IsUnique()
                .HasDatabaseName("ix_attachment_text_chunks_attachment_chunk");
            entity.HasIndex(c => new { c.UserId, c.AttachmentId })
                .HasDatabaseName("ix_attachment_text_chunks_user_attachment");

            entity.HasOne(c => c.Attachment)
                .WithMany(a => a.TextChunks)
                .HasForeignKey(c => c.AttachmentId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(c => c.User)
                .WithMany()
                .HasForeignKey(c => c.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<NoteTag>(entity =>
        {
            entity.ToTable("note_tags");
            entity.HasKey(t => new { t.NoteId, t.Tag });
            entity.Property(t => t.NoteId).HasColumnName("note_id");
            entity.Property(t => t.UserId).HasColumnName("user_id");
            entity.Property(t => t.Tag).HasColumnName("tag").HasMaxLength(40).IsRequired();

            entity.HasIndex(t => new { t.UserId, t.Tag })
                .HasDatabaseName("ix_note_tags_user_tag");

            entity.HasOne(t => t.Note)
                .WithMany(n => n.Tags)
                .HasForeignKey(t => t.NoteId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(t => t.User)
                .WithMany()
                .HasForeignKey(t => t.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ChatThread>(entity =>
        {
            entity.ToTable("chat_threads");
            entity.HasKey(t => t.Id);
            entity.Property(t => t.Id).HasColumnName("id");
            entity.Property(t => t.UserId).HasColumnName("user_id");
            entity.Property(t => t.CourseId).HasColumnName("course_id");
            entity.Property(t => t.Title).HasColumnName("title").HasMaxLength(160).IsRequired();
            entity.Property(t => t.CreatedAt).HasColumnName("created_at");
            entity.Property(t => t.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(t => new { t.UserId, t.UpdatedAt })
                .HasDatabaseName("ix_chat_threads_user_updated");

            entity.HasOne(t => t.User)
                .WithMany()
                .HasForeignKey(t => t.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(t => t.Course)
                .WithMany()
                .HasForeignKey(t => t.CourseId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.Property(t => t.LastModelId).HasColumnName("last_model_id");
            entity.HasOne(t => t.LastModel)
                .WithMany()
                .HasForeignKey(t => t.LastModelId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<AiProvider>(entity =>
        {
            entity.ToTable("ai_providers");
            entity.HasKey(p => p.Id);
            entity.Property(p => p.Id).HasColumnName("id");
            entity.Property(p => p.UserId).HasColumnName("user_id");
            entity.Property(p => p.Name).HasColumnName("name").HasMaxLength(80).IsRequired();
            entity.Property(p => p.BaseUrl).HasColumnName("base_url").HasMaxLength(500).IsRequired();
            entity.Property(p => p.ApiKeyEncrypted).HasColumnName("api_key_encrypted").HasColumnType("text");
            entity.Property(p => p.CreatedAt).HasColumnName("created_at");
            entity.Property(p => p.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(p => p.UserId).HasDatabaseName("ix_ai_providers_user");

            entity.HasOne(p => p.User)
                .WithMany()
                .HasForeignKey(p => p.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<AiModel>(entity =>
        {
            entity.ToTable("ai_models");
            entity.HasKey(m => m.Id);
            entity.Property(m => m.Id).HasColumnName("id");
            entity.Property(m => m.UserId).HasColumnName("user_id");
            entity.Property(m => m.ProviderId).HasColumnName("provider_id");
            entity.Property(m => m.ModelId).HasColumnName("model_id").HasMaxLength(160).IsRequired();
            entity.Property(m => m.DisplayName).HasColumnName("display_name").HasMaxLength(120).IsRequired();
            entity.Property(m => m.SupportsVision).HasColumnName("supports_vision").HasDefaultValue(false);
            entity.Property(m => m.SortOrder).HasColumnName("sort_order").HasDefaultValue(0);
            entity.Property(m => m.CreatedAt).HasColumnName("created_at");
            entity.Property(m => m.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(m => new { m.UserId, m.ProviderId }).HasDatabaseName("ix_ai_models_user_provider");

            entity.HasOne(m => m.User)
                .WithMany()
                .HasForeignKey(m => m.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(m => m.Provider)
                .WithMany(p => p.Models)
                .HasForeignKey(m => m.ProviderId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ChatMessageEntity>(entity =>
        {
            entity.ToTable("chat_messages");
            entity.HasKey(m => m.Id);
            entity.Property(m => m.Id).HasColumnName("id");
            entity.Property(m => m.ThreadId).HasColumnName("thread_id");
            entity.Property(m => m.UserId).HasColumnName("user_id");
            entity.Property(m => m.Role).HasColumnName("role").HasMaxLength(16).IsRequired();
            entity.Property(m => m.Content).HasColumnName("content").HasColumnType("text").IsRequired();
            entity.Property(m => m.Reasoning).HasColumnName("reasoning").HasColumnType("text");
            entity.Property(m => m.CitationsJson).HasColumnName("citations_json").HasColumnType("text");
            entity.Property(m => m.LearnPageIndex).HasColumnName("learn_page_index");
            entity.Property(m => m.LearnEventKind).HasColumnName("learn_event_kind").HasMaxLength(32);
            entity.Property(m => m.CreatedAt).HasColumnName("created_at");

            entity.HasIndex(m => new { m.ThreadId, m.CreatedAt })
                .HasDatabaseName("ix_chat_messages_thread_created");

            entity.HasOne(m => m.Thread)
                .WithMany(t => t.Messages)
                .HasForeignKey(m => m.ThreadId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(m => m.User)
                .WithMany()
                .HasForeignKey(m => m.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<FsrsReviewLog>(entity =>
        {
            entity.ToTable("fsrs_review_logs");
            entity.HasKey(r => r.Id);
            entity.Property(r => r.Id).HasColumnName("id");
            entity.Property(r => r.UserId).HasColumnName("user_id");
            entity.Property(r => r.TargetKind).HasColumnName("target_kind").HasMaxLength(32).IsRequired();
            entity.Property(r => r.TargetId).HasColumnName("target_id");
            entity.Property(r => r.ReviewedAt).HasColumnName("reviewed_at");
            entity.Property(r => r.Rating).HasColumnName("rating");
            entity.Property(r => r.ElapsedDays).HasColumnName("elapsed_days");
            entity.Property(r => r.ScheduledDays).HasColumnName("scheduled_days");
            entity.Property(r => r.StabilityBefore).HasColumnName("stability_before");
            entity.Property(r => r.StabilityAfter).HasColumnName("stability_after");
            entity.Property(r => r.DifficultyBefore).HasColumnName("difficulty_before");
            entity.Property(r => r.DifficultyAfter).HasColumnName("difficulty_after");
            entity.Property(r => r.SourceKind).HasColumnName("source_kind").HasMaxLength(32).IsRequired();
            entity.Property(r => r.SourceId).HasColumnName("source_id");

            entity.HasIndex(r => new { r.UserId, r.TargetKind, r.TargetId, r.ReviewedAt })
                .HasDatabaseName("ix_fsrs_review_logs_user_target_reviewed");

            entity.HasIndex(r => new { r.UserId, r.ReviewedAt })
                .HasDatabaseName("ix_fsrs_review_logs_user_reviewed");

            entity.HasOne(r => r.User)
                .WithMany()
                .HasForeignKey(r => r.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<LearnSession>(entity =>
        {
            entity.ToTable("learn_sessions");
            entity.HasKey(s => s.Id);
            entity.Property(s => s.Id).HasColumnName("id");
            entity.Property(s => s.UserId).HasColumnName("user_id");
            entity.Property(s => s.ChatThreadId).HasColumnName("chat_thread_id");
            entity.Property(s => s.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(s => s.Stage).HasColumnName("stage").HasMaxLength(24).HasDefaultValue("intake").IsRequired();
            entity.Property(s => s.GoalKind).HasColumnName("goal_kind").HasMaxLength(24);
            entity.Property(s => s.GoalDescription).HasColumnName("goal_description").HasColumnType("text");
            entity.Property(s => s.ExamFormat).HasColumnName("exam_format").HasMaxLength(24);
            entity.Property(s => s.TargetMasteryPercent).HasColumnName("target_mastery_percent");
            entity.Property(s => s.ScopeJson).HasColumnName("scope_json").HasColumnType("text").HasDefaultValue("{}").IsRequired();
            entity.Property(s => s.DiagnosticSummary).HasColumnName("diagnostic_summary").HasColumnType("text");
            entity.Property(s => s.DiagnosticQuizId).HasColumnName("diagnostic_quiz_id");
            entity.Property(s => s.VerificationQuizId).HasColumnName("verification_quiz_id");
            entity.Property(s => s.SavedReferenceNoteId).HasColumnName("saved_reference_note_id");
            entity.Property(s => s.CurrentPageIndex).HasColumnName("current_page_index").HasDefaultValue(0).ValueGeneratedNever();
            entity.Property(s => s.CreatedAt).HasColumnName("created_at");
            entity.Property(s => s.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(s => s.ChatThreadId)
                .IsUnique()
                .HasDatabaseName("ix_learn_sessions_chat_thread");
            entity.HasIndex(s => new { s.UserId, s.UpdatedAt })
                .HasDatabaseName("ix_learn_sessions_user_updated");
            entity.HasIndex(s => new { s.UserId, s.Stage })
                .HasDatabaseName("ix_learn_sessions_user_stage");

            entity.HasOne(s => s.User)
                .WithMany()
                .HasForeignKey(s => s.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(s => s.ChatThread)
                .WithOne()
                .HasForeignKey<LearnSession>(s => s.ChatThreadId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(s => s.DiagnosticQuiz)
                .WithMany()
                .HasForeignKey(s => s.DiagnosticQuizId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(s => s.VerificationQuiz)
                .WithMany()
                .HasForeignKey(s => s.VerificationQuizId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(s => s.SavedReferenceNote)
                .WithMany()
                .HasForeignKey(s => s.SavedReferenceNoteId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<LearnPage>(entity =>
        {
            entity.ToTable("learn_pages");
            entity.HasKey(p => p.Id);
            entity.Property(p => p.Id).HasColumnName("id");
            entity.Property(p => p.LearnSessionId).HasColumnName("learn_session_id");
            entity.Property(p => p.PageIndex).HasColumnName("page_index");
            entity.Property(p => p.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(p => p.Objective).HasColumnName("objective").HasColumnType("text").HasDefaultValue("").IsRequired();
            entity.Property(p => p.PrerequisitePageIndicesJson).HasColumnName("prerequisite_page_indices_json").HasColumnType("text").HasDefaultValue("[]").IsRequired();
            entity.Property(p => p.TargetSourceRefsJson).HasColumnName("target_source_refs_json").HasColumnType("text").HasDefaultValue("[]").IsRequired();
            entity.Property(p => p.Status).HasColumnName("status").HasMaxLength(24).HasDefaultValue("pending").IsRequired();
            entity.Property(p => p.MarkdownContent).HasColumnName("markdown_content").HasColumnType("text");
            entity.Property(p => p.ReadAloudScript).HasColumnName("read_aloud_script").HasColumnType("text");
            entity.Property(p => p.CheckInPrompt).HasColumnName("check_in_prompt").HasColumnType("text");
            entity.Property(p => p.AnalogyConceptIdsJson).HasColumnName("analogy_concept_ids_json").HasColumnType("text").HasDefaultValue("[]").IsRequired();
            entity.Property(p => p.CitationsJson).HasColumnName("citations_json").HasColumnType("text").HasDefaultValue("[]").IsRequired();
            entity.Property(p => p.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(p => new { p.LearnSessionId, p.PageIndex })
                .IsUnique()
                .HasDatabaseName("ix_learn_pages_session_index");

            entity.HasOne(p => p.LearnSession)
                .WithMany(s => s.Pages)
                .HasForeignKey(p => p.LearnSessionId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ChatAttachment>(entity =>
        {
            entity.ToTable("chat_attachments");
            entity.HasKey(a => a.Id);
            entity.Property(a => a.Id).HasColumnName("id");
            entity.Property(a => a.UserId).HasColumnName("user_id");
            entity.Property(a => a.ThreadId).HasColumnName("thread_id");
            entity.Property(a => a.MessageId).HasColumnName("message_id");
            entity.Property(a => a.FileName).HasColumnName("file_name").HasMaxLength(255).IsRequired();
            entity.Property(a => a.ContentType).HasColumnName("content_type").HasMaxLength(120).IsRequired();
            entity.Property(a => a.Kind).HasColumnName("kind").HasMaxLength(24).IsRequired();
            entity.Property(a => a.SizeBytes).HasColumnName("size_bytes");
            entity.Property(a => a.StorageKey).HasColumnName("storage_key").HasMaxLength(500).IsRequired();
            entity.Property(a => a.ExtractedText).HasColumnName("extracted_text").HasColumnType("text");
            entity.Property(a => a.MetadataJson).HasColumnName("metadata_json").HasColumnType("text");
            entity.Property(a => a.CreatedAt).HasColumnName("created_at");

            entity.HasIndex(a => new { a.UserId, a.ThreadId })
                .HasDatabaseName("ix_chat_attachments_user_thread");
            entity.HasIndex(a => a.MessageId)
                .HasDatabaseName("ix_chat_attachments_message");

            entity.HasOne(a => a.User)
                .WithMany()
                .HasForeignKey(a => a.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(a => a.Thread)
                .WithMany(t => t.Attachments)
                .HasForeignKey(a => a.ThreadId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(a => a.Message)
                .WithMany(m => m.Attachments)
                .HasForeignKey(a => a.MessageId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<UniversityQuiz>(entity =>
        {
            entity.ToTable("university_quizzes");
            entity.HasKey(q => q.Id);
            entity.Property(q => q.Id).HasColumnName("id");
            entity.Property(q => q.UserId).HasColumnName("user_id");
            entity.Property(q => q.CourseId).HasColumnName("course_id");
            entity.Property(q => q.UniversityActivityItemId).HasColumnName("university_activity_item_id");
            entity.Property(q => q.LearningCurriculumId).HasColumnName("learning_curriculum_id");
            entity.Property(q => q.LearningTopicId).HasColumnName("learning_topic_id");
            entity.Property(q => q.LearnSessionId).HasColumnName("learn_session_id");
            entity.Property(q => q.Purpose).HasColumnName("purpose").HasMaxLength(24).HasDefaultValue("practice").IsRequired();
            entity.Property(q => q.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(q => q.Description).HasColumnName("description").HasMaxLength(500);
            entity.Property(q => q.QuestionsJson).HasColumnName("questions_json").HasColumnType("text").IsRequired();
            entity.Property(q => q.QuestionCount).HasColumnName("question_count");
            entity.Property(q => q.AttemptCount).HasColumnName("attempt_count").HasDefaultValue(0);
            entity.Property(q => q.LastScore).HasColumnName("last_score");
            entity.Property(q => q.BestScore).HasColumnName("best_score");
            entity.Property(q => q.LastPlayedAt).HasColumnName("last_played_at");
            entity.Property(q => q.CreatedAt).HasColumnName("created_at");
            entity.Property(q => q.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(q => new { q.UserId, q.CourseId, q.UniversityActivityItemId })
                .HasDatabaseName("ix_university_quizzes_user_course_item");
            entity.HasIndex(q => q.LearnSessionId);

            entity.HasOne(q => q.User)
                .WithMany()
                .HasForeignKey(q => q.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(q => q.Course)
                .WithMany()
                .HasForeignKey(q => q.CourseId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(q => q.ActivityItem)
                .WithMany()
                .HasForeignKey(q => q.UniversityActivityItemId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(q => q.LearningCurriculum)
                .WithMany()
                .HasForeignKey(q => q.LearningCurriculumId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(q => q.LearningTopic)
                .WithMany()
                .HasForeignKey(q => q.LearningTopicId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(q => q.LearnSession)
                .WithMany()
                .HasForeignKey(q => q.LearnSessionId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<UniversityFlashcardDeck>(entity =>
        {
            entity.ToTable("university_flashcard_decks");
            entity.HasKey(d => d.Id);
            entity.Property(d => d.Id).HasColumnName("id");
            entity.Property(d => d.UserId).HasColumnName("user_id");
            entity.Property(d => d.CourseId).HasColumnName("course_id");
            entity.Property(d => d.UniversityActivityItemId).HasColumnName("university_activity_item_id");
            entity.Property(d => d.LearningCurriculumId).HasColumnName("learning_curriculum_id");
            entity.Property(d => d.LearningTopicId).HasColumnName("learning_topic_id");
            entity.Property(d => d.LearnSessionId).HasColumnName("learn_session_id");
            entity.Property(d => d.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(d => d.Description).HasColumnName("description").HasMaxLength(500);
            entity.Property(d => d.CardsJson).HasColumnName("cards_json").HasColumnType("text").IsRequired();
            entity.Property(d => d.CardCount).HasColumnName("card_count");
            entity.Property(d => d.AttemptCount).HasColumnName("attempt_count").HasDefaultValue(0);
            entity.Property(d => d.LastMasteredCount).HasColumnName("last_mastered_count");
            entity.Property(d => d.BestMasteredCount).HasColumnName("best_mastered_count");
            entity.Property(d => d.LastPlayedAt).HasColumnName("last_played_at");
            entity.Property(d => d.CreatedAt).HasColumnName("created_at");
            entity.Property(d => d.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(d => new { d.UserId, d.CourseId, d.UniversityActivityItemId })
                .HasDatabaseName("ix_university_flashcard_decks_user_course_item");
            entity.HasIndex(d => d.LearnSessionId);

            entity.HasOne(d => d.User)
                .WithMany()
                .HasForeignKey(d => d.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(d => d.Course)
                .WithMany()
                .HasForeignKey(d => d.CourseId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(d => d.ActivityItem)
                .WithMany()
                .HasForeignKey(d => d.UniversityActivityItemId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(d => d.LearningCurriculum)
                .WithMany()
                .HasForeignKey(d => d.LearningCurriculumId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(d => d.LearningTopic)
                .WithMany()
                .HasForeignKey(d => d.LearningTopicId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(d => d.LearnSession)
                .WithMany()
                .HasForeignKey(d => d.LearnSessionId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<UniversityExplainer>(entity =>
        {
            entity.ToTable("university_explainers");
            entity.HasKey(e => e.Id);
            entity.Property(e => e.Id).HasColumnName("id");
            entity.Property(e => e.UserId).HasColumnName("user_id");
            entity.Property(e => e.CourseId).HasColumnName("course_id");
            entity.Property(e => e.UniversityActivityItemId).HasColumnName("university_activity_item_id");
            entity.Property(e => e.LearningCurriculumId).HasColumnName("learning_curriculum_id");
            entity.Property(e => e.LearningTopicId).HasColumnName("learning_topic_id");
            entity.Property(e => e.LearnSessionId).HasColumnName("learn_session_id");
            entity.Property(e => e.ChatThreadId).HasColumnName("chat_thread_id");
            entity.Property(e => e.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(e => e.Description).HasColumnName("description").HasMaxLength(500);
            entity.Property(e => e.HtmlContent).HasColumnName("html_content").HasColumnType("text").IsRequired();
            entity.Property(e => e.Version).HasColumnName("version").HasDefaultValue(1);
            entity.Property(e => e.RevisionsJson).HasColumnName("revisions_json").HasColumnType("text").HasDefaultValue("[]").IsRequired();
            entity.Property(e => e.CreatedAt).HasColumnName("created_at");
            entity.Property(e => e.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(e => new { e.UserId, e.CourseId, e.UniversityActivityItemId })
                .HasDatabaseName("ix_university_explainers_user_course_item");
            entity.HasIndex(e => e.LearnSessionId);

            entity.HasOne(e => e.User)
                .WithMany()
                .HasForeignKey(e => e.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.Course)
                .WithMany()
                .HasForeignKey(e => e.CourseId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.ActivityItem)
                .WithMany()
                .HasForeignKey(e => e.UniversityActivityItemId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(e => e.LearningCurriculum)
                .WithMany()
                .HasForeignKey(e => e.LearningCurriculumId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(e => e.LearningTopic)
                .WithMany()
                .HasForeignKey(e => e.LearningTopicId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(e => e.ChatThread)
                .WithMany()
                .HasForeignKey(e => e.ChatThreadId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(e => e.LearnSession)
                .WithMany()
                .HasForeignKey(e => e.LearnSessionId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<Ingredient>(entity =>
        {
            entity.ToTable("ingredients");
            entity.HasKey(i => i.Id);
            entity.Property(i => i.Id).HasColumnName("id");
            entity.Property(i => i.Name).HasColumnName("name").HasMaxLength(120).IsRequired();
            entity.Property(i => i.NormalizedName).HasColumnName("normalized_name").HasMaxLength(120).IsRequired();
            entity.Property(i => i.Category).HasColumnName("category").HasMaxLength(60);
            entity.Property(i => i.DefaultUnit).HasColumnName("default_unit").HasMaxLength(32);
            entity.Property(i => i.CreatedByUserId).HasColumnName("created_by_user_id");
            entity.Property(i => i.CreatedAt).HasColumnName("created_at");
            entity.Property(i => i.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(i => i.NormalizedName)
                .IsUnique()
                .HasDatabaseName("ix_ingredients_normalized_name");

            entity.HasOne(i => i.CreatedByUser)
                .WithMany()
                .HasForeignKey(i => i.CreatedByUserId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<Recipe>(entity =>
        {
            entity.ToTable("recipes");
            entity.HasKey(r => r.Id);
            entity.Property(r => r.Id).HasColumnName("id");
            entity.Property(r => r.UserId).HasColumnName("user_id");
            entity.Property(r => r.NoteId).HasColumnName("note_id");
            entity.Property(r => r.IsShared).HasColumnName("is_shared").HasDefaultValue(false);
            entity.Property(r => r.Servings).HasColumnName("servings");
            entity.Property(r => r.PrepMinutes).HasColumnName("prep_minutes");
            entity.Property(r => r.CookMinutes).HasColumnName("cook_minutes");
            entity.Property(r => r.SourceUrl).HasColumnName("source_url").HasMaxLength(500);
            entity.Property(r => r.CreatedAt).HasColumnName("created_at");
            entity.Property(r => r.UpdatedAt).HasColumnName("updated_at");
            entity.Property(r => r.DeletedAt).HasColumnName("deleted_at");

            entity.HasIndex(r => r.NoteId)
                .IsUnique()
                .HasDatabaseName("ix_recipes_note_id");
            entity.HasIndex(r => new { r.UserId, r.DeletedAt })
                .HasDatabaseName("ix_recipes_user_deleted");
            entity.HasIndex(r => new { r.IsShared, r.DeletedAt })
                .HasDatabaseName("ix_recipes_shared_deleted");

            entity.HasOne(r => r.User)
                .WithMany()
                .HasForeignKey(r => r.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(r => r.Note)
                .WithOne(n => n.Recipe)
                .HasForeignKey<Recipe>(r => r.NoteId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<RecipeIngredient>(entity =>
        {
            entity.ToTable("recipe_ingredients");
            entity.HasKey(ri => ri.Id);
            entity.Property(ri => ri.Id).HasColumnName("id");
            entity.Property(ri => ri.RecipeId).HasColumnName("recipe_id");
            entity.Property(ri => ri.IngredientId).HasColumnName("ingredient_id");
            entity.Property(ri => ri.Quantity).HasColumnName("quantity").HasPrecision(10, 3);
            entity.Property(ri => ri.Unit).HasColumnName("unit").HasMaxLength(32);
            entity.Property(ri => ri.Preparation).HasColumnName("preparation").HasMaxLength(160);
            entity.Property(ri => ri.GroupName).HasColumnName("group_name").HasMaxLength(80);
            entity.Property(ri => ri.SortOrder).HasColumnName("sort_order").HasDefaultValue(0);

            entity.HasIndex(ri => new { ri.RecipeId, ri.SortOrder })
                .HasDatabaseName("ix_recipe_ingredients_recipe_sort");
            entity.HasIndex(ri => ri.IngredientId)
                .HasDatabaseName("ix_recipe_ingredients_ingredient");

            entity.HasOne(ri => ri.Recipe)
                .WithMany(r => r.Ingredients)
                .HasForeignKey(ri => ri.RecipeId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(ri => ri.Ingredient)
                .WithMany(i => i.RecipeIngredients)
                .HasForeignKey(ri => ri.IngredientId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<LearningCurriculum>(entity =>
        {
            entity.ToTable("learning_curriculums");
            entity.HasKey(c => c.Id);
            entity.Property(c => c.Id).HasColumnName("id");
            entity.Property(c => c.UserId).HasColumnName("user_id");
            entity.Property(c => c.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(c => c.Description).HasColumnName("description").HasColumnType("text");
            entity.Property(c => c.Goal).HasColumnName("goal").HasColumnType("text");
            entity.Property(c => c.Color).HasColumnName("color").HasMaxLength(16).HasDefaultValue("#2f7d6d").IsRequired();
            entity.Property(c => c.Status).HasColumnName("status").HasMaxLength(16).HasDefaultValue("active").IsRequired();
            entity.Property(c => c.CreatedAt).HasColumnName("created_at");
            entity.Property(c => c.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(c => new { c.UserId, c.Status });

            entity.HasOne(c => c.User)
                .WithMany()
                .HasForeignKey(c => c.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<LearningModule>(entity =>
        {
            entity.ToTable("learning_modules");
            entity.HasKey(m => m.Id);
            entity.Property(m => m.Id).HasColumnName("id");
            entity.Property(m => m.UserId).HasColumnName("user_id");
            entity.Property(m => m.CurriculumId).HasColumnName("curriculum_id");
            entity.Property(m => m.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(m => m.Description).HasColumnName("description").HasColumnType("text");
            entity.Property(m => m.SortOrder).HasColumnName("sort_order").HasDefaultValue(0);
            entity.Property(m => m.CreatedAt).HasColumnName("created_at");
            entity.Property(m => m.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(m => new { m.CurriculumId, m.SortOrder });
            entity.HasIndex(m => m.UserId);

            entity.HasOne(m => m.User)
                .WithMany()
                .HasForeignKey(m => m.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(m => m.Curriculum)
                .WithMany(c => c.Modules)
                .HasForeignKey(m => m.CurriculumId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<LearningTopic>(entity =>
        {
            entity.ToTable("learning_topics");
            entity.HasKey(t => t.Id);
            entity.Property(t => t.Id).HasColumnName("id");
            entity.Property(t => t.UserId).HasColumnName("user_id");
            entity.Property(t => t.CurriculumId).HasColumnName("curriculum_id");
            entity.Property(t => t.ModuleId).HasColumnName("module_id");
            entity.Property(t => t.Title).HasColumnName("title").HasMaxLength(200).IsRequired();
            entity.Property(t => t.Description).HasColumnName("description").HasColumnType("text");
            entity.Property(t => t.SortOrder).HasColumnName("sort_order").HasDefaultValue(0);
            entity.Property(t => t.Status).HasColumnName("status").HasMaxLength(24).HasDefaultValue("not_started").IsRequired();
            entity.Property(t => t.PrerequisiteTopicIdsJson).HasColumnName("prerequisite_topic_ids_json").HasColumnType("text").HasDefaultValue("[]").IsRequired();
            entity.Property(t => t.ExternalLinksJson).HasColumnName("external_links_json").HasColumnType("text").HasDefaultValue("[]").IsRequired();
            entity.Property(t => t.TargetMasteryPercent).HasColumnName("target_mastery_percent").HasDefaultValue(80).ValueGeneratedNever();
            entity.Property(t => t.CreatedAt).HasColumnName("created_at");
            entity.Property(t => t.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(t => new { t.ModuleId, t.SortOrder });
            entity.HasIndex(t => new { t.CurriculumId, t.SortOrder });
            entity.HasIndex(t => t.UserId);

            entity.HasOne(t => t.User)
                .WithMany()
                .HasForeignKey(t => t.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(t => t.Curriculum)
                .WithMany()
                .HasForeignKey(t => t.CurriculumId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(t => t.Module)
                .WithMany(m => m.Topics)
                .HasForeignKey(t => t.ModuleId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<QuizAttempt>(entity =>
        {
            entity.ToTable("quiz_attempts");
            entity.HasKey(a => a.Id);
            entity.Property(a => a.Id).HasColumnName("id");
            entity.Property(a => a.UserId).HasColumnName("user_id");
            entity.Property(a => a.QuizId).HasColumnName("quiz_id");
            entity.Property(a => a.LearnSessionId).HasColumnName("learn_session_id");
            entity.Property(a => a.Mode).HasColumnName("mode").HasMaxLength(24).HasDefaultValue("study").IsRequired();
            entity.Property(a => a.Score).HasColumnName("score");
            entity.Property(a => a.TotalQuestions).HasColumnName("total_questions");
            entity.Property(a => a.Percent).HasColumnName("percent").HasPrecision(5, 2);
            entity.Property(a => a.DurationSeconds).HasColumnName("duration_seconds");
            entity.Property(a => a.CompletedAt).HasColumnName("completed_at");

            entity.HasIndex(a => new { a.UserId, a.QuizId, a.CompletedAt })
                .HasDatabaseName("ix_quiz_attempts_user_quiz_completed");
            entity.HasIndex(a => a.QuizId);
            entity.HasIndex(a => a.LearnSessionId);

            entity.HasOne(a => a.User)
                .WithMany()
                .HasForeignKey(a => a.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(a => a.Quiz)
                .WithMany()
                .HasForeignKey(a => a.QuizId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(a => a.LearnSession)
                .WithMany()
                .HasForeignKey(a => a.LearnSessionId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<QuizQuestionAttempt>(entity =>
        {
            entity.ToTable("quiz_question_attempts");
            entity.HasKey(q => q.Id);
            entity.Property(q => q.Id).HasColumnName("id");
            entity.Property(q => q.QuizAttemptId).HasColumnName("quiz_attempt_id");
            entity.Property(q => q.QuestionIndex).HasColumnName("question_index");
            entity.Property(q => q.SelectedOptionIndex).HasColumnName("selected_option_index");
            entity.Property(q => q.CorrectOptionIndex).HasColumnName("correct_option_index");
            entity.Property(q => q.IsCorrect).HasColumnName("is_correct");
            entity.Property(q => q.ConceptLabelsJson).HasColumnName("concept_labels_json").HasColumnType("text").HasDefaultValue("[]").IsRequired();
            entity.Property(q => q.TargetKind).HasColumnName("target_kind").HasMaxLength(32);
            entity.Property(q => q.TargetId).HasColumnName("target_id");

            entity.HasIndex(q => q.QuizAttemptId);

            entity.HasOne(q => q.QuizAttempt)
                .WithMany(a => a.QuestionAttempts)
                .HasForeignKey(q => q.QuizAttemptId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TopicMasteryState>(entity =>
        {
            entity.ToTable("topic_mastery_states");
            entity.HasKey(m => m.Id);
            entity.Property(m => m.Id).HasColumnName("id");
            entity.Property(m => m.UserId).HasColumnName("user_id");
            entity.Property(m => m.TargetKind).HasColumnName("target_kind").HasMaxLength(32).IsRequired();
            entity.Property(m => m.TargetId).HasColumnName("target_id");
            entity.Property(m => m.MasteryPercent).HasColumnName("mastery_percent").HasPrecision(5, 2);
            entity.Property(m => m.AttemptCount).HasColumnName("attempt_count").HasDefaultValue(0);
            entity.Property(m => m.LastAssessedAt).HasColumnName("last_assessed_at");
            entity.Property(m => m.NextReviewAt).HasColumnName("next_review_at");
            entity.Property(m => m.IntervalDays).HasColumnName("interval_days").HasPrecision(6, 2);
            entity.Property(m => m.EaseFactor).HasColumnName("ease_factor").HasPrecision(4, 2).HasDefaultValue(2.50m).ValueGeneratedNever();
            entity.Property(m => m.FsrsStability).HasColumnName("fsrs_stability").HasDefaultValue(0d);
            entity.Property(m => m.FsrsDifficulty).HasColumnName("fsrs_difficulty").HasDefaultValue(0d);
            entity.Property(m => m.FsrsState).HasColumnName("fsrs_state").HasMaxLength(16).HasDefaultValue("new").IsRequired();
            entity.Property(m => m.FsrsReps).HasColumnName("fsrs_reps").HasDefaultValue(0);
            entity.Property(m => m.FsrsLapses).HasColumnName("fsrs_lapses").HasDefaultValue(0);
            entity.Property(m => m.FsrsLastReviewAt).HasColumnName("fsrs_last_review_at");
            entity.Property(m => m.WeakConceptsJson).HasColumnName("weak_concepts_json").HasColumnType("text").HasDefaultValue("[]").IsRequired();
            entity.Property(m => m.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(m => new { m.UserId, m.TargetKind, m.TargetId })
                .IsUnique()
                .HasDatabaseName("ix_topic_mastery_states_user_target");

            entity.HasOne(m => m.User)
                .WithMany()
                .HasForeignKey(m => m.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<FsrsReviewLog>(entity =>
        {
            entity.ToTable("fsrs_review_logs");
            entity.HasKey(r => r.Id);
            entity.Property(r => r.Id).HasColumnName("id");
            entity.Property(r => r.UserId).HasColumnName("user_id");
            entity.Property(r => r.TargetKind).HasColumnName("target_kind").HasMaxLength(32).IsRequired();
            entity.Property(r => r.TargetId).HasColumnName("target_id");
            entity.Property(r => r.ReviewedAt).HasColumnName("reviewed_at");
            entity.Property(r => r.Rating).HasColumnName("rating");
            entity.Property(r => r.ElapsedDays).HasColumnName("elapsed_days");
            entity.Property(r => r.ScheduledDays).HasColumnName("scheduled_days");
            entity.Property(r => r.StabilityBefore).HasColumnName("stability_before");
            entity.Property(r => r.StabilityAfter).HasColumnName("stability_after");
            entity.Property(r => r.DifficultyBefore).HasColumnName("difficulty_before");
            entity.Property(r => r.DifficultyAfter).HasColumnName("difficulty_after");
            entity.Property(r => r.SourceKind).HasColumnName("source_kind").HasMaxLength(32).IsRequired();
            entity.Property(r => r.SourceId).HasColumnName("source_id");

            entity.HasIndex(r => new { r.UserId, r.TargetKind, r.TargetId, r.ReviewedAt })
                .HasDatabaseName("ix_fsrs_review_logs_user_target_reviewed");

            entity.HasIndex(r => new { r.UserId, r.ReviewedAt })
                .HasDatabaseName("ix_fsrs_review_logs_user_reviewed");

            entity.HasOne(r => r.User)
                .WithMany()
                .HasForeignKey(r => r.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<KnowledgeConcept>(entity =>
        {
            entity.ToTable("knowledge_concepts");
            entity.HasKey(c => c.Id);
            entity.Property(c => c.Id).HasColumnName("id");
            entity.Property(c => c.UserId).HasColumnName("user_id");
            entity.Property(c => c.CanonicalName).HasColumnName("canonical_name").HasMaxLength(160).IsRequired();
            entity.Property(c => c.Slug).HasColumnName("slug").HasMaxLength(160).IsRequired();
            entity.Property(c => c.AliasesJson).HasColumnName("aliases_json").HasColumnType("text").HasDefaultValue("[]").IsRequired();
            entity.Property(c => c.Domain).HasColumnName("domain").HasMaxLength(120).HasDefaultValue("General").IsRequired();
            entity.Property(c => c.Summary).HasColumnName("summary").HasColumnType("text").HasDefaultValue("").IsRequired();
            entity.Property(c => c.MasteryScore).HasColumnName("mastery_score").HasPrecision(5, 2).HasDefaultValue(0m);
            entity.Property(c => c.MasteryOverride).HasColumnName("mastery_override").HasPrecision(5, 2);
            entity.Property(c => c.Confidence).HasColumnName("confidence").HasPrecision(4, 3).HasDefaultValue(0.500m).ValueGeneratedNever();
            entity.Property(c => c.ExposureCount).HasColumnName("exposure_count").HasDefaultValue(1).ValueGeneratedNever();
            entity.Property(c => c.IsManuallyEdited).HasColumnName("is_manually_edited").HasDefaultValue(false);
            entity.Property(c => c.IsManual).HasColumnName("is_manual").HasDefaultValue(false);
            entity.Property(c => c.LastReviewedAt).HasColumnName("last_reviewed_at");
            entity.Property(c => c.NextReviewAt).HasColumnName("next_review_at");
            entity.Property(c => c.CreatedAt).HasColumnName("created_at");
            entity.Property(c => c.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(c => new { c.UserId, c.Slug })
                .IsUnique()
                .HasDatabaseName("ix_knowledge_concepts_user_slug");
            entity.HasIndex(c => new { c.UserId, c.Domain })
                .HasDatabaseName("ix_knowledge_concepts_user_domain");

            entity.HasOne(c => c.User)
                .WithMany()
                .HasForeignKey(c => c.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasMany(c => c.OutgoingEdges)
                .WithOne(e => e.SourceConcept)
                .HasForeignKey(e => e.SourceConceptId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasMany(c => c.IncomingEdges)
                .WithOne(e => e.TargetConcept)
                .HasForeignKey(e => e.TargetConceptId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasMany(c => c.SourceLinks)
                .WithOne(l => l.Concept)
                .HasForeignKey(l => l.ConceptId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<KnowledgeConceptTombstone>(entity =>
        {
            entity.ToTable("knowledge_concept_tombstones");
            entity.HasKey(t => t.Id);
            entity.Property(t => t.Id).HasColumnName("id");
            entity.Property(t => t.UserId).HasColumnName("user_id");
            entity.Property(t => t.Slug).HasColumnName("slug").HasMaxLength(160).IsRequired();
            entity.Property(t => t.CanonicalName).HasColumnName("canonical_name").HasMaxLength(160).IsRequired();
            entity.Property(t => t.DeletedAt).HasColumnName("deleted_at");

            entity.HasIndex(t => new { t.UserId, t.Slug })
                .IsUnique()
                .HasDatabaseName("ix_knowledge_concept_tombstones_user_slug");

            entity.HasOne(t => t.User)
                .WithMany()
                .HasForeignKey(t => t.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<KnowledgeEdge>(entity =>
        {
            entity.ToTable("knowledge_edges");
            entity.HasKey(e => e.Id);
            entity.Property(e => e.Id).HasColumnName("id");
            entity.Property(e => e.UserId).HasColumnName("user_id");
            entity.Property(e => e.SourceConceptId).HasColumnName("source_concept_id");
            entity.Property(e => e.TargetConceptId).HasColumnName("target_concept_id");
            entity.Property(e => e.RelationType).HasColumnName("relation_type").HasMaxLength(32).IsRequired();
            entity.Property(e => e.Rationale).HasColumnName("rationale").HasColumnType("text");
            entity.Property(e => e.Weight).HasColumnName("weight").HasPrecision(4, 2).HasDefaultValue(1.00m).ValueGeneratedNever();
            entity.Property(e => e.IsManual).HasColumnName("is_manual").HasDefaultValue(false);
            entity.Property(e => e.IsSuppressed).HasColumnName("is_suppressed").HasDefaultValue(false);
            entity.Property(e => e.CreatedAt).HasColumnName("created_at");
            entity.Property(e => e.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(e => new { e.UserId, e.SourceConceptId, e.TargetConceptId, e.RelationType })
                .IsUnique()
                .HasDatabaseName("ix_knowledge_edges_user_src_tgt_type");

            entity.HasOne(e => e.User)
                .WithMany()
                .HasForeignKey(e => e.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.SourceConcept)
                .WithMany(c => c.OutgoingEdges)
                .HasForeignKey(e => e.SourceConceptId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(e => e.TargetConcept)
                .WithMany(c => c.IncomingEdges)
                .HasForeignKey(e => e.TargetConceptId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<KnowledgeSourceLink>(entity =>
        {
            entity.ToTable("knowledge_source_links");
            entity.HasKey(l => l.Id);
            entity.Property(l => l.Id).HasColumnName("id");
            entity.Property(l => l.UserId).HasColumnName("user_id");
            entity.Property(l => l.ConceptId).HasColumnName("concept_id");
            entity.Property(l => l.SourceKind).HasColumnName("source_kind").HasMaxLength(32).IsRequired();
            entity.Property(l => l.SourceId).HasColumnName("source_id");
            entity.Property(l => l.SourceLabel).HasColumnName("source_label").HasMaxLength(240).IsRequired();
            entity.Property(l => l.CreatedAt).HasColumnName("created_at");

            entity.HasIndex(l => new { l.UserId, l.ConceptId, l.SourceKind, l.SourceId })
                .IsUnique()
                .HasDatabaseName("ix_knowledge_source_links_user_concept_source");
            entity.HasIndex(l => new { l.UserId, l.SourceKind, l.SourceId })
                .HasDatabaseName("ix_knowledge_source_links_user_source");

            entity.HasOne(l => l.User)
                .WithMany()
                .HasForeignKey(l => l.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(l => l.Concept)
                .WithMany(c => c.SourceLinks)
                .HasForeignKey(l => l.ConceptId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<KnowledgeExtractionJob>(entity =>
        {
            entity.ToTable("knowledge_extraction_jobs");
            entity.HasKey(j => j.Id);
            entity.Property(j => j.Id).HasColumnName("id");
            entity.Property(j => j.UserId).HasColumnName("user_id");
            entity.Property(j => j.SourceKind).HasColumnName("source_kind").HasMaxLength(32).IsRequired();
            entity.Property(j => j.SourceId).HasColumnName("source_id");
            entity.Property(j => j.ContentHash).HasColumnName("content_hash").HasMaxLength(64).IsRequired();
            entity.Property(j => j.Status).HasColumnName("status").HasMaxLength(24).HasDefaultValue("pending").IsRequired();
            entity.Property(j => j.Attempts).HasColumnName("attempts").HasDefaultValue(0);
            entity.Property(j => j.LastError).HasColumnName("last_error").HasColumnType("text");
            entity.Property(j => j.NextRetryAt).HasColumnName("next_retry_at");
            entity.Property(j => j.CreatedAt).HasColumnName("created_at");
            entity.Property(j => j.UpdatedAt).HasColumnName("updated_at");

            entity.HasIndex(j => new { j.Status, j.NextRetryAt, j.CreatedAt })
                .HasDatabaseName("ix_knowledge_extraction_jobs_status_retry");
            entity.HasIndex(j => new { j.UserId, j.SourceKind, j.SourceId })
                .HasDatabaseName("ix_knowledge_extraction_jobs_user_source");

            entity.HasOne(j => j.User)
                .WithMany()
                .HasForeignKey(j => j.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        if (string.Equals(Database.ProviderName, "Microsoft.EntityFrameworkCore.Sqlite", StringComparison.Ordinal))
        {
            modelBuilder.Entity<CalendarEvent>(entity =>
            {
                entity.Property(e => e.StartAt)
                    .HasConversion(
                        v => v.UtcTicks,
                        ticks => new DateTimeOffset(ticks, TimeSpan.Zero));
                entity.Property(e => e.EndAt)
                    .HasConversion(
                        v => v.UtcTicks,
                        ticks => new DateTimeOffset(ticks, TimeSpan.Zero));
                entity.Property(e => e.RecurrenceOriginalStartAt)
                    .HasConversion(
                        v => v.HasValue ? v.Value.UtcTicks : (long?)null,
                        ticks => ticks.HasValue ? new DateTimeOffset(ticks.Value, TimeSpan.Zero) : (DateTimeOffset?)null);
            });

            modelBuilder.Entity<Note>(entity =>
            {
                entity.Property(n => n.CalendarOccurrenceStartAt)
                    .HasConversion(
                        v => v.HasValue ? v.Value.UtcTicks : (long?)null,
                        ticks => ticks.HasValue ? new DateTimeOffset(ticks.Value, TimeSpan.Zero) : (DateTimeOffset?)null);
            });

            modelBuilder.Entity<Attachment>(entity =>
            {
                entity.Property(a => a.CalendarOccurrenceStartAt)
                    .HasConversion(
                        v => v.HasValue ? v.Value.UtcTicks : (long?)null,
                        ticks => ticks.HasValue ? new DateTimeOffset(ticks.Value, TimeSpan.Zero) : (DateTimeOffset?)null);
            });
        }
    }
}
