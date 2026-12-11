using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
public sealed class AppDbContextModelSnapshot : ModelSnapshot
{
    protected override void BuildModel(ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);

        modelBuilder
            .HasAnnotation("ProductVersion", "10.0.0")
            .HasAnnotation("Relational:MaxIdentifierLength", 63);

        NpgsqlModelBuilderExtensions.UseIdentityByDefaultColumns(modelBuilder);

        modelBuilder.Entity("Atrium.Api.Data.Entities.AgentToken", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<DateTimeOffset?>("LastUsedAt").HasColumnType("timestamp with time zone").HasColumnName("last_used_at");
            b.Property<string>("Name").IsRequired().HasMaxLength(80).HasColumnType("character varying(80)").HasColumnName("name");
            b.Property<string>("Prefix").IsRequired().HasMaxLength(20).HasColumnType("character varying(20)").HasColumnName("prefix");
            b.Property<DateTimeOffset?>("RevokedAt").HasColumnType("timestamp with time zone").HasColumnName("revoked_at");
            b.Property<string>("Scopes").IsRequired().HasMaxLength(256).HasColumnType("character varying(256)").HasColumnName("scopes");
            b.Property<string>("TokenHash").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("token_hash");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("TokenHash").IsUnique();
            b.HasIndex("UserId");
            b.ToTable("agent_tokens", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Invite", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("CodeHash").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("code_hash");
            b.Property<string>("CodePrefix").IsRequired().HasMaxLength(16).HasColumnType("character varying(16)").HasColumnName("code_prefix");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<Guid>("CreatedByUserId").HasColumnType("uuid").HasColumnName("created_by_user_id");
            b.Property<DateTimeOffset>("ExpiresAt").HasColumnType("timestamp with time zone").HasColumnName("expires_at");
            b.Property<string>("Label").HasMaxLength(80).HasColumnType("character varying(80)").HasColumnName("label");
            b.Property<DateTimeOffset?>("RevokedAt").HasColumnType("timestamp with time zone").HasColumnName("revoked_at");
            b.Property<DateTimeOffset?>("UsedAt").HasColumnType("timestamp with time zone").HasColumnName("used_at");
            b.Property<Guid?>("UsedByUserId").HasColumnType("uuid").HasColumnName("used_by_user_id");

            b.HasKey("Id");
            b.HasIndex("CodeHash").IsUnique();
            b.HasIndex("CreatedByUserId");
            b.HasIndex("UsedByUserId");
            b.ToTable("invites", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.RefreshSession", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("DeviceLabel").IsRequired().HasMaxLength(120).HasColumnType("character varying(120)").HasColumnName("device_label");
            b.Property<DateTimeOffset>("ExpiresAt").HasColumnType("timestamp with time zone").HasColumnName("expires_at");
            b.Property<DateTimeOffset>("FamilyCreatedAt").HasColumnType("timestamp with time zone").HasColumnName("family_created_at");
            b.Property<Guid>("FamilyId").HasColumnType("uuid").HasColumnName("family_id");
            b.Property<string>("IpAddress").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("ip_address");
            b.Property<DateTimeOffset>("LastActiveAt").HasColumnType("timestamp with time zone").HasColumnName("last_active_at");
            b.Property<Guid?>("ReplacedBySessionId").HasColumnType("uuid").HasColumnName("replaced_by_session_id");
            b.Property<DateTimeOffset?>("RevokedAt").HasColumnType("timestamp with time zone").HasColumnName("revoked_at");
            b.Property<string>("TokenHash").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("token_hash");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("FamilyId");
            b.HasIndex("TokenHash").IsUnique();
            b.HasIndex("UserId");
            b.ToTable("refresh_sessions", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.User", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("AvatarDataUrl").HasColumnType("text").HasColumnName("avatar_data_url");
            b.Property<string>("Bio").IsRequired().HasMaxLength(120).HasColumnType("character varying(120)").HasColumnName("bio");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("DisplayName").IsRequired().HasMaxLength(50).HasColumnType("character varying(50)").HasColumnName("display_name");
            b.Property<string>("Email").IsRequired().HasMaxLength(254).HasColumnType("character varying(254)").HasColumnName("email");
            b.Property<bool>("IsActive").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(true).HasColumnName("is_active");
            b.Property<string>("PasswordHash").IsRequired().HasColumnType("text").HasColumnName("password_hash");
            b.Property<DateTimeOffset>("PasswordUpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("password_updated_at");
            b.Property<string>("Role").IsRequired().HasMaxLength(16).HasColumnType("character varying(16)").HasColumnName("role");
            b.Property<string>("Timezone").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("timezone");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<string>("Username").IsRequired().HasMaxLength(32).HasColumnType("character varying(32)").HasColumnName("username");

            b.HasKey("Id");
            b.HasIndex("Email").IsUnique();
            b.HasIndex("Role").IsUnique().HasDatabaseName("ix_users_single_owner").HasFilter("\"role\" = 'Owner'");
            b.HasIndex("Username").IsUnique();
            b.ToTable("users", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.CalendarEvent", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<Guid>("CalendarId").HasColumnType("uuid").HasColumnName("calendar_id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("Description").HasColumnType("text").HasColumnName("description");
            b.Property<DateTimeOffset>("EndAt").HasColumnType("timestamp with time zone").HasColumnName("end_at");
            b.Property<string>("ExternalUid").HasMaxLength(255).HasColumnType("character varying(255)").HasColumnName("external_uid");
            b.Property<bool>("IsAllDay").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(false).HasColumnName("is_all_day");
            b.Property<bool>("IsRecurrenceExceptionDeleted").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(false).HasColumnName("is_recurrence_exception_deleted");
            b.Property<string>("Location").HasMaxLength(280).HasColumnType("character varying(280)").HasColumnName("location");
            b.Property<Guid?>("RecurrenceMasterId").HasColumnType("uuid").HasColumnName("recurrence_master_id");
            b.Property<DateTimeOffset?>("RecurrenceOriginalStartAt").HasColumnType("timestamp with time zone").HasColumnName("recurrence_original_start_at");
            b.Property<string>("RecurrenceRule").HasMaxLength(255).HasColumnType("character varying(255)").HasColumnName("recurrence_rule");
            b.Property<string>("Source").HasMaxLength(80).HasColumnType("character varying(80)").HasColumnName("source");
            b.Property<DateTimeOffset>("StartAt").HasColumnType("timestamp with time zone").HasColumnName("start_at");
            b.Property<string>("Status").IsRequired().HasMaxLength(16).HasColumnType("character varying(16)").HasColumnName("status");
            b.Property<string>("Timezone").HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("timezone");
            b.Property<string>("Title").IsRequired().HasMaxLength(200).HasColumnType("character varying(200)").HasColumnName("title");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("CalendarId", "ExternalUid").IsUnique().HasDatabaseName("ix_calendar_events_calendar_external_uid").HasFilter("\"external_uid\" IS NOT NULL");
            b.HasIndex("CalendarId", "StartAt");
            b.HasIndex("RecurrenceMasterId", "RecurrenceOriginalStartAt").IsUnique().HasDatabaseName("ix_calendar_events_master_original_start").HasFilter("\"recurrence_master_id\" IS NOT NULL");
            b.HasIndex("UserId", "StartAt", "EndAt");
            b.ToTable("calendar_events", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityActivityItem", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<Guid>("ActivityId").HasColumnType("uuid").HasColumnName("activity_id");
            b.Property<string>("AttendanceStatus").IsRequired().ValueGeneratedOnAdd().HasMaxLength(16).HasColumnType("character varying(16)").HasDefaultValue("pending").HasColumnName("attendance_status");
            b.Property<Guid?>("CalendarEventId").HasColumnType("uuid").HasColumnName("calendar_event_id");
            b.Property<Guid>("CourseId").HasColumnType("uuid").HasColumnName("course_id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<decimal?>("GradeMaxScore").HasPrecision(8, 2).HasColumnType("numeric(8,2)").HasColumnName("grade_max_score");
            b.Property<decimal?>("GradePercent").HasPrecision(6, 2).HasColumnType("numeric(6,2)").HasColumnName("grade_percent");
            b.Property<decimal?>("GradeScore").HasPrecision(8, 2).HasColumnType("numeric(8,2)").HasColumnName("grade_score");
            b.Property<string>("MetadataJson").HasColumnType("text").HasColumnName("metadata_json");
            b.Property<string>("Notes").HasColumnType("text").HasColumnName("notes");
            b.Property<decimal?>("PassingGradePercent").HasPrecision(5, 2).HasColumnType("numeric(5,2)").HasColumnName("passing_grade_percent");
            b.Property<bool?>("RequiredForSignature").HasColumnType("boolean").HasColumnName("required_for_signature");
            b.Property<int?>("SequenceNumber").HasColumnType("integer").HasColumnName("sequence_number");
            b.Property<string>("Theme").HasColumnType("text").HasColumnName("theme");
            b.Property<string>("Title").IsRequired().HasMaxLength(200).HasColumnType("character varying(200)").HasColumnName("title");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("ActivityId", "SequenceNumber");
            b.HasIndex("CalendarEventId").IsUnique().HasDatabaseName("ix_university_activity_items_calendar_event").HasFilter("\"calendar_event_id\" IS NOT NULL");
            b.HasIndex("CourseId");
            b.HasIndex("UserId");
            b.ToTable("university_activity_items", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityCourse", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("Code").HasMaxLength(32).HasColumnType("character varying(32)").HasColumnName("code");
            b.Property<string>("Color").IsRequired().HasMaxLength(16).HasColumnType("character varying(16)").HasColumnName("color");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<decimal?>("Credits").HasPrecision(5, 2).HasColumnType("numeric(5,2)").HasColumnName("credits");
            b.Property<string>("Description").HasColumnType("text").HasColumnName("description");
            b.Property<string>("FinalGradeEquation").HasMaxLength(1000).HasColumnType("character varying(1000)").HasColumnName("final_grade_equation");
            b.Property<string>("GradeScaleJson").HasColumnType("text").HasColumnName("grade_scale_json");
            b.Property<string>("Instructor").HasMaxLength(120).HasColumnType("character varying(120)").HasColumnName("instructor");
            b.Property<string>("MetadataJson").HasColumnType("text").HasColumnName("metadata_json");
            b.Property<string>("Name").IsRequired().HasMaxLength(140).HasColumnType("character varying(140)").HasColumnName("name");
            b.Property<string>("Semester").HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("semester");
            b.Property<string>("Status").IsRequired().ValueGeneratedOnAdd().HasMaxLength(16).HasColumnType("character varying(16)").HasDefaultValue("active").HasColumnName("status");
            b.Property<string>("TargetGradeLabel").HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("target_grade_label");
            b.Property<int?>("TargetMasteryPercent").HasColumnType("integer").HasColumnName("target_mastery_percent");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("UserId", "Semester");
            b.HasIndex("UserId", "Status");
            b.ToTable("university_courses", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityCourseActivity", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("ActivityType").IsRequired().HasMaxLength(32).HasColumnType("character varying(32)").HasColumnName("activity_type");
            b.Property<Guid>("CourseId").HasColumnType("uuid").HasColumnName("course_id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("DefaultLocation").HasMaxLength(280).HasColumnType("character varying(280)").HasColumnName("default_location");
            b.Property<decimal?>("DefaultPassingGradePercent").HasPrecision(5, 2).HasColumnType("numeric(5,2)").HasColumnName("default_passing_grade_percent");
            b.Property<string>("Description").HasColumnType("text").HasColumnName("description");
            b.Property<string>("MetadataJson").HasColumnType("text").HasColumnName("metadata_json");
            b.Property<int?>("MinAttendanceCount").HasColumnType("integer").HasColumnName("min_attendance_count");
            b.Property<decimal?>("MinAttendancePercent").HasPrecision(5, 2).HasColumnType("numeric(5,2)").HasColumnName("min_attendance_percent");
            b.Property<int?>("PlannedTotalCount").HasColumnType("integer").HasColumnName("planned_total_count");
            b.Property<bool>("RequiredForSignature").HasColumnType("boolean").HasDefaultValue(true).HasColumnName("required_for_signature");
            b.Property<int>("SortOrder").ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(0).HasColumnName("sort_order");
            b.Property<string>("Title").HasMaxLength(120).HasColumnType("character varying(120)").HasColumnName("title");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("CourseId", "SortOrder");
            b.HasIndex("UserId");
            b.ToTable("university_course_activities", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UserCalendar", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("Color").IsRequired().HasMaxLength(16).HasColumnType("character varying(16)").HasColumnName("color");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("Description").IsRequired().HasMaxLength(280).HasColumnType("character varying(280)").HasColumnName("description");
            b.Property<bool>("IsDefault").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(false).HasColumnName("is_default");
            b.Property<bool>("IsVisible").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(true).HasColumnName("is_visible");
            b.Property<string>("Module").HasMaxLength(32).HasColumnType("character varying(32)").HasColumnName("module");
            b.Property<string>("Name").IsRequired().HasMaxLength(80).HasColumnType("character varying(80)").HasColumnName("name");
            b.Property<string>("Timezone").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("timezone");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("UserId");
            b.HasIndex("UserId", "Module").IsUnique().HasDatabaseName("ix_calendars_user_module").HasFilter("\"module\" IS NOT NULL");
            b.ToTable("calendars", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UserPreferences", b =>
        {
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");
            b.Property<string>("AiApiKeyEncrypted").HasColumnType("text").HasColumnName("ai_api_key_encrypted");
            b.Property<string>("AiInferenceUrl").HasMaxLength(500).HasColumnType("character varying(500)").HasColumnName("ai_inference_url");
            b.Property<string>("AiModel").HasMaxLength(120).HasColumnType("character varying(120)").HasColumnName("ai_model");
            b.Property<Guid?>("DefaultAiModelId").HasColumnType("uuid").HasColumnName("default_ai_model_id");
            b.Property<Guid?>("DefaultVisionModelId").HasColumnType("uuid").HasColumnName("default_vision_model_id");
            b.Property<bool>("EventReminders").HasColumnType("boolean").HasColumnName("event_reminders");
            b.Property<bool>("MorningBrief").HasColumnType("boolean").HasColumnName("morning_brief");
            b.Property<bool>("RequireAgentApproval").HasColumnType("boolean").HasColumnName("require_agent_approval");
            b.Property<bool>("ShareAiConfigWithHousehold").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(false).HasColumnName("share_ai_config_with_household");
            b.Property<string>("Theme").IsRequired().HasMaxLength(16).HasColumnType("character varying(16)").HasColumnName("theme");
            b.Property<string>("TimeFormat").IsRequired().HasMaxLength(8).HasColumnType("character varying(8)").HasColumnName("time_format");
            b.Property<bool?>("UseOwnerAiConfig").HasColumnType("boolean").HasColumnName("use_owner_ai_config");
            b.Property<string>("WebSearchApiKeyEncrypted").HasColumnType("text").HasColumnName("web_search_api_key_encrypted");
            b.Property<string>("WebSearchProvider").HasMaxLength(32).HasColumnType("character varying(32)").HasColumnName("web_search_provider");
            b.Property<string>("WebSearchUrl").HasMaxLength(500).HasColumnType("character varying(500)").HasColumnName("web_search_url");
            b.Property<string>("WeekStartsOn").IsRequired().HasMaxLength(16).HasColumnType("character varying(16)").HasColumnName("week_starts_on");

            b.HasKey("UserId");
            b.HasIndex("DefaultAiModelId");
            b.HasIndex("DefaultVisionModelId");
            b.ToTable("user_preferences", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.DailyCheckItem", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<DateTimeOffset?>("CompletedAt").HasColumnType("timestamp with time zone").HasColumnName("completed_at");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<DateOnly>("Date").HasColumnType("date").HasColumnName("date");
            b.Property<string>("DueTime").HasMaxLength(5).HasColumnType("character varying(5)").HasColumnName("due_time");
            b.Property<bool>("IsCompleted").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(false).HasColumnName("is_completed");
            b.Property<int>("SortOrder").ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(0).HasColumnName("sort_order");
            b.Property<string>("Title").IsRequired().HasMaxLength(280).HasColumnType("character varying(280)").HasColumnName("title");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("UserId", "Date", "SortOrder", "CreatedAt").HasDatabaseName("ix_daily_check_items_user_date_sort");
            b.ToTable("daily_check_items", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.DailyNote", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("Content").IsRequired().HasMaxLength(10000).HasColumnType("character varying(10000)").HasColumnName("content");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<DateOnly>("Date").HasColumnType("date").HasColumnName("date");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("UserId", "Date").IsUnique().HasDatabaseName("ix_daily_notes_user_date");
            b.ToTable("daily_notes", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Attachment", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<bool>("AllowAgentRead").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(true).HasColumnName("allow_agent_read");
            b.Property<Guid?>("CalendarEventId").HasColumnType("uuid").HasColumnName("calendar_event_id");
            b.Property<DateTimeOffset?>("CalendarOccurrenceStartAt").HasColumnType("timestamp with time zone").HasColumnName("calendar_occurrence_start_at");
            b.Property<string>("ContentType").IsRequired().HasMaxLength(127).HasColumnType("character varying(127)").HasColumnName("content_type");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<DateTimeOffset?>("DeletedAt").HasColumnType("timestamp with time zone").HasColumnName("deleted_at");
            b.Property<int?>("ExtractedPageCount").HasColumnType("integer").HasColumnName("extracted_page_count");
            b.Property<string>("FileName").IsRequired().HasMaxLength(255).HasColumnType("character varying(255)").HasColumnName("file_name");
            b.Property<string>("Kind").IsRequired().HasMaxLength(24).HasColumnType("character varying(24)").HasColumnName("kind");
            b.Property<Guid?>("LearningCurriculumId").HasColumnType("uuid").HasColumnName("learning_curriculum_id");
            b.Property<Guid?>("LearningTopicId").HasColumnType("uuid").HasColumnName("learning_topic_id");
            b.Property<Guid?>("NoteId").HasColumnType("uuid").HasColumnName("note_id");
            b.Property<string>("Sha256").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("sha256");
            b.Property<long>("SizeBytes").HasColumnType("bigint").HasColumnName("size_bytes");
            b.Property<string>("StorageKey").IsRequired().HasMaxLength(255).HasColumnType("character varying(255)").HasColumnName("storage_key");
            b.Property<DateTimeOffset?>("TextExtractedAt").HasColumnType("timestamp with time zone").HasColumnName("text_extracted_at");
            b.Property<string>("TextExtractionStatus").IsRequired().ValueGeneratedOnAdd().HasMaxLength(24).HasColumnType("character varying(24)").HasDefaultValue("pending").HasColumnName("text_extraction_status");
            b.Property<Guid?>("UniversityActivityItemId").HasColumnType("uuid").HasColumnName("university_activity_item_id");
            b.Property<Guid?>("UniversityCourseId").HasColumnType("uuid").HasColumnName("university_course_id");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("CalendarEventId");
            b.HasIndex("LearningCurriculumId");
            b.HasIndex("LearningTopicId");
            b.HasIndex("NoteId");
            b.HasIndex("UniversityActivityItemId");
            b.HasIndex("UniversityCourseId");
            b.HasIndex("UserId", "CalendarEventId", "DeletedAt").HasDatabaseName("ix_attachments_user_calendar_event");
            b.HasIndex("UserId", "LearningTopicId", "DeletedAt").HasDatabaseName("ix_attachments_user_learning_topic");
            b.HasIndex("UserId", "NoteId", "DeletedAt").HasDatabaseName("ix_attachments_user_note");
            b.HasIndex("UserId", "UniversityActivityItemId", "DeletedAt").HasDatabaseName("ix_attachments_user_uni_item");
            b.HasIndex("UserId", "UniversityCourseId", "DeletedAt").HasDatabaseName("ix_attachments_user_uni_course");
            b.ToTable("attachments", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.AttachmentTextChunk", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<Guid>("AttachmentId").HasColumnType("uuid").HasColumnName("attachment_id");
            b.Property<int>("CharCount").HasColumnType("integer").HasColumnName("char_count");
            b.Property<int>("ChunkIndex").HasColumnType("integer").HasColumnName("chunk_index");
            b.Property<string>("Content").IsRequired().HasColumnType("text").HasColumnName("content");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("PageLabel").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("page_label");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("AttachmentId", "ChunkIndex").IsUnique().HasDatabaseName("ix_attachment_text_chunks_attachment_chunk");
            b.HasIndex("UserId", "AttachmentId").HasDatabaseName("ix_attachment_text_chunks_user_attachment");
            b.ToTable("attachment_text_chunks", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Note", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<bool>("AllowAgentRead").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(true).HasColumnName("allow_agent_read");
            b.Property<Guid?>("CalendarEventId").HasColumnType("uuid").HasColumnName("calendar_event_id");
            b.Property<DateTimeOffset?>("CalendarOccurrenceStartAt").HasColumnType("timestamp with time zone").HasColumnName("calendar_occurrence_start_at");
            b.Property<string>("Content").IsRequired().HasColumnType("text").HasColumnName("content");
            b.Property<string>("ContentHash").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)").HasColumnName("content_hash");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<DateOnly?>("DailyDate").HasColumnType("date").HasColumnName("daily_date");
            b.Property<DateTimeOffset?>("DeletedAt").HasColumnType("timestamp with time zone").HasColumnName("deleted_at");
            b.Property<Guid?>("FolderId").HasColumnType("uuid").HasColumnName("folder_id");
            b.Property<Guid?>("LearningCurriculumId").HasColumnType("uuid").HasColumnName("learning_curriculum_id");
            b.Property<Guid?>("LearningTopicId").HasColumnType("uuid").HasColumnName("learning_topic_id");
            b.Property<string>("Title").IsRequired().HasMaxLength(200).HasColumnType("character varying(200)").HasColumnName("title");
            b.Property<Guid?>("UniversityActivityItemId").HasColumnType("uuid").HasColumnName("university_activity_item_id");
            b.Property<Guid?>("UniversityCourseId").HasColumnType("uuid").HasColumnName("university_course_id");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");
            b.Property<int>("Version").IsConcurrencyToken().ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(1).HasColumnName("version");

            b.HasKey("Id");
            b.HasIndex("CalendarEventId")
                .IsUnique()
                .HasDatabaseName("ix_notes_event_shared_unique")
                .HasFilter("\"calendar_event_id\" IS NOT NULL AND \"calendar_occurrence_start_at\" IS NULL AND \"deleted_at\" IS NULL");
            b.HasIndex("FolderId");
            b.HasIndex("LearningCurriculumId");
            b.HasIndex("LearningTopicId");
            b.HasIndex("UniversityActivityItemId");
            b.HasIndex("UniversityCourseId");
            b.HasIndex("CalendarEventId", "CalendarOccurrenceStartAt")
                .IsUnique()
                .HasDatabaseName("ix_notes_event_occurrence_unique")
                .HasFilter("\"calendar_event_id\" IS NOT NULL AND \"calendar_occurrence_start_at\" IS NOT NULL AND \"deleted_at\" IS NULL");
            b.HasIndex("UserId", "UpdatedAt").HasDatabaseName("ix_notes_user_updated");
            b.HasIndex("UserId", "CalendarEventId", "DeletedAt").HasDatabaseName("ix_notes_user_calendar_event");
            b.HasIndex("UserId", "DailyDate")
                .IsUnique()
                .HasDatabaseName("ix_notes_daily_date_unique")
                .HasFilter("\"daily_date\" IS NOT NULL AND \"deleted_at\" IS NULL");
            b.HasIndex("UserId", "FolderId", "DeletedAt").HasDatabaseName("ix_notes_user_folder_deleted");
            b.HasIndex("UserId", "LearningTopicId", "DeletedAt").HasDatabaseName("ix_notes_user_learning_topic");
            b.HasIndex("UserId", "UniversityActivityItemId", "DeletedAt").HasDatabaseName("ix_notes_user_uni_item");
            b.HasIndex("UserId", "UniversityCourseId", "DeletedAt").HasDatabaseName("ix_notes_user_uni_course");
            b.ToTable("notes", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.NoteFolder", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<bool>("AllowAgentRead").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(true).HasColumnName("allow_agent_read");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<DateTimeOffset?>("DeletedAt").HasColumnType("timestamp with time zone").HasColumnName("deleted_at");
            b.Property<string>("Name").IsRequired().HasMaxLength(120).HasColumnType("character varying(120)").HasColumnName("name");
            b.Property<Guid?>("ParentFolderId").HasColumnType("uuid").HasColumnName("parent_folder_id");
            b.Property<int>("SortOrder").ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(0).HasColumnName("sort_order");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("ParentFolderId");
            b.HasIndex("UserId", "ParentFolderId", "DeletedAt").HasDatabaseName("ix_note_folders_user_parent");
            b.ToTable("note_folders", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.NoteTag", b =>
        {
            b.Property<Guid>("NoteId").HasColumnType("uuid").HasColumnName("note_id");
            b.Property<string>("Tag").HasMaxLength(40).HasColumnType("character varying(40)").HasColumnName("tag");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("NoteId", "Tag");
            b.HasIndex("UserId", "Tag").HasDatabaseName("ix_note_tags_user_tag");
            b.ToTable("note_tags", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.AgentToken", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany("AgentTokens")
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.CalendarEvent", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.UserCalendar", "Calendar")
                .WithMany("Events")
                .HasForeignKey("CalendarId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.CalendarEvent", "RecurrenceMaster")
                .WithMany("RecurrenceOverrides")
                .HasForeignKey("RecurrenceMasterId")
                .OnDelete(DeleteBehavior.Cascade);
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Calendar");
            b.Navigation("RecurrenceMaster");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.DailyCheckItem", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.DailyNote", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Attachment", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.CalendarEvent", "CalendarEvent")
                .WithMany()
                .HasForeignKey("CalendarEventId")
                .OnDelete(DeleteBehavior.Cascade);
            b.HasOne("Atrium.Api.Data.Entities.LearningCurriculum", "LearningCurriculum")
                .WithMany()
                .HasForeignKey("LearningCurriculumId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.LearningTopic", "LearningTopic")
                .WithMany()
                .HasForeignKey("LearningTopicId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.Note", "Note")
                .WithMany()
                .HasForeignKey("NoteId")
                .OnDelete(DeleteBehavior.Cascade);
            b.HasOne("Atrium.Api.Data.Entities.UniversityActivityItem", "UniversityActivityItem")
                .WithMany()
                .HasForeignKey("UniversityActivityItemId")
                .OnDelete(DeleteBehavior.Cascade);
            b.HasOne("Atrium.Api.Data.Entities.UniversityCourse", "UniversityCourse")
                .WithMany()
                .HasForeignKey("UniversityCourseId")
                .OnDelete(DeleteBehavior.Cascade);
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("CalendarEvent");
            b.Navigation("LearningCurriculum");
            b.Navigation("LearningTopic");
            b.Navigation("Note");
            b.Navigation("UniversityActivityItem");
            b.Navigation("UniversityCourse");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.AttachmentTextChunk", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.Attachment", "Attachment")
                .WithMany("TextChunks")
                .HasForeignKey("AttachmentId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Attachment");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Note", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.CalendarEvent", "CalendarEvent")
                .WithMany()
                .HasForeignKey("CalendarEventId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.NoteFolder", "Folder")
                .WithMany("Notes")
                .HasForeignKey("FolderId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.LearningCurriculum", "LearningCurriculum")
                .WithMany()
                .HasForeignKey("LearningCurriculumId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.LearningTopic", "LearningTopic")
                .WithMany()
                .HasForeignKey("LearningTopicId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.UniversityActivityItem", "UniversityActivityItem")
                .WithMany()
                .HasForeignKey("UniversityActivityItemId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.UniversityCourse", "UniversityCourse")
                .WithMany()
                .HasForeignKey("UniversityCourseId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("CalendarEvent");
            b.Navigation("Folder");
            b.Navigation("LearningCurriculum");
            b.Navigation("LearningTopic");
            b.Navigation("UniversityActivityItem");
            b.Navigation("UniversityCourse");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.NoteFolder", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.NoteFolder", "ParentFolder")
                .WithMany("ChildFolders")
                .HasForeignKey("ParentFolderId")
                .OnDelete(DeleteBehavior.Restrict);
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("ParentFolder");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.NoteTag", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.Note", "Note")
                .WithMany("Tags")
                .HasForeignKey("NoteId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Note");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Invite", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.User", "CreatedByUser")
                .WithMany()
                .HasForeignKey("CreatedByUserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.User", "UsedByUser")
                .WithMany()
                .HasForeignKey("UsedByUserId")
                .OnDelete(DeleteBehavior.SetNull);
            b.Navigation("CreatedByUser");
            b.Navigation("UsedByUser");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.RefreshSession", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany("RefreshSessions")
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityActivityItem", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.UniversityCourseActivity", "Activity")
                .WithMany("Items")
                .HasForeignKey("ActivityId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.CalendarEvent", "CalendarEvent")
                .WithMany()
                .HasForeignKey("CalendarEventId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.UniversityCourse", "Course")
                .WithMany()
                .HasForeignKey("CourseId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Activity");
            b.Navigation("CalendarEvent");
            b.Navigation("Course");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityCourse", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany("UniversityCourses")
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityCourseActivity", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.UniversityCourse", "Course")
                .WithMany("Activities")
                .HasForeignKey("CourseId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Course");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UserCalendar", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany("Calendars")
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.ChatMessageEntity", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("CitationsJson").HasColumnType("text").HasColumnName("citations_json");
            b.Property<string>("Content").IsRequired().HasColumnType("text").HasColumnName("content");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("LearnEventKind").HasMaxLength(32).HasColumnType("character varying(32)").HasColumnName("learn_event_kind");
            b.Property<int?>("LearnPageIndex").HasColumnType("integer").HasColumnName("learn_page_index");
            b.Property<string>("Reasoning").HasColumnType("text").HasColumnName("reasoning");
            b.Property<string>("Role").IsRequired().HasMaxLength(16).HasColumnType("character varying(16)").HasColumnName("role");
            b.Property<Guid>("ThreadId").HasColumnType("uuid").HasColumnName("thread_id");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("UserId");
            b.HasIndex("ThreadId", "CreatedAt").HasDatabaseName("ix_chat_messages_thread_created");
            b.ToTable("chat_messages", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.ChatThread", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<Guid?>("CourseId").HasColumnType("uuid").HasColumnName("course_id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<Guid?>("LastModelId").HasColumnType("uuid").HasColumnName("last_model_id");
            b.Property<string>("Title").IsRequired().HasMaxLength(160).HasColumnType("character varying(160)").HasColumnName("title");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("CourseId");
            b.HasIndex("LastModelId");
            b.HasIndex("UserId", "UpdatedAt").HasDatabaseName("ix_chat_threads_user_updated");
            b.ToTable("chat_threads", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.AiProvider", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("ApiKeyEncrypted").HasColumnType("text").HasColumnName("api_key_encrypted");
            b.Property<string>("BaseUrl").IsRequired().HasMaxLength(500).HasColumnType("character varying(500)").HasColumnName("base_url");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("Name").IsRequired().HasMaxLength(80).HasColumnType("character varying(80)").HasColumnName("name");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("UserId").HasDatabaseName("ix_ai_providers_user");
            b.ToTable("ai_providers", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.AiModel", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("DisplayName").IsRequired().HasMaxLength(120).HasColumnType("character varying(120)").HasColumnName("display_name");
            b.Property<string>("ModelId").IsRequired().HasMaxLength(160).HasColumnType("character varying(160)").HasColumnName("model_id");
            b.Property<Guid>("ProviderId").HasColumnType("uuid").HasColumnName("provider_id");
            b.Property<int>("SortOrder").ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(0).HasColumnName("sort_order");
            b.Property<bool>("SupportsVision").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(false).HasColumnName("supports_vision");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("ProviderId");
            b.HasIndex("UserId", "ProviderId").HasDatabaseName("ix_ai_models_user_provider");
            b.ToTable("ai_models", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.ChatAttachment", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("ContentType").IsRequired().HasMaxLength(120).HasColumnType("character varying(120)").HasColumnName("content_type");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("ExtractedText").HasColumnType("text").HasColumnName("extracted_text");
            b.Property<string>("FileName").IsRequired().HasMaxLength(255).HasColumnType("character varying(255)").HasColumnName("file_name");
            b.Property<string>("Kind").IsRequired().HasMaxLength(24).HasColumnType("character varying(24)").HasColumnName("kind");
            b.Property<Guid?>("MessageId").HasColumnType("uuid").HasColumnName("message_id");
            b.Property<string>("MetadataJson").HasColumnType("text").HasColumnName("metadata_json");
            b.Property<long>("SizeBytes").HasColumnType("bigint").HasColumnName("size_bytes");
            b.Property<string>("StorageKey").IsRequired().HasMaxLength(500).HasColumnType("character varying(500)").HasColumnName("storage_key");
            b.Property<Guid?>("ThreadId").HasColumnType("uuid").HasColumnName("thread_id");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("MessageId").HasDatabaseName("ix_chat_attachments_message");
            b.HasIndex("ThreadId");
            b.HasIndex("UserId", "ThreadId").HasDatabaseName("ix_chat_attachments_user_thread");
            b.ToTable("chat_attachments", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityQuiz", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<int>("AttemptCount").ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(0).HasColumnName("attempt_count");
            b.Property<int?>("BestScore").HasColumnType("integer").HasColumnName("best_score");
            b.Property<Guid?>("CourseId").HasColumnType("uuid").HasColumnName("course_id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("Description").HasMaxLength(500).HasColumnType("character varying(500)").HasColumnName("description");
            b.Property<DateTimeOffset?>("LastPlayedAt").HasColumnType("timestamp with time zone").HasColumnName("last_played_at");
            b.Property<int?>("LastScore").HasColumnType("integer").HasColumnName("last_score");
            b.Property<Guid?>("LearnSessionId").HasColumnType("uuid").HasColumnName("learn_session_id");
            b.Property<Guid?>("LearningCurriculumId").HasColumnType("uuid").HasColumnName("learning_curriculum_id");
            b.Property<Guid?>("LearningTopicId").HasColumnType("uuid").HasColumnName("learning_topic_id");
            b.Property<string>("Purpose").IsRequired().ValueGeneratedOnAdd().HasMaxLength(24).HasColumnType("character varying(24)").HasDefaultValue("practice").HasColumnName("purpose");
            b.Property<int>("QuestionCount").HasColumnType("integer").HasColumnName("question_count");
            b.Property<string>("QuestionsJson").IsRequired().HasColumnType("text").HasColumnName("questions_json");
            b.Property<string>("Title").IsRequired().HasMaxLength(200).HasColumnType("character varying(200)").HasColumnName("title");
            b.Property<Guid?>("UniversityActivityItemId").HasColumnType("uuid").HasColumnName("university_activity_item_id");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("CourseId");
            b.HasIndex("LearnSessionId");
            b.HasIndex("LearningCurriculumId");
            b.HasIndex("LearningTopicId");
            b.HasIndex("UniversityActivityItemId");
            b.HasIndex("UserId", "CourseId", "UniversityActivityItemId").HasDatabaseName("ix_university_quizzes_user_course_item");
            b.ToTable("university_quizzes", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityFlashcardDeck", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<int>("AttemptCount").ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(0).HasColumnName("attempt_count");
            b.Property<int?>("BestMasteredCount").HasColumnType("integer").HasColumnName("best_mastered_count");
            b.Property<int>("CardCount").HasColumnType("integer").HasColumnName("card_count");
            b.Property<string>("CardsJson").IsRequired().HasColumnType("text").HasColumnName("cards_json");
            b.Property<Guid?>("CourseId").HasColumnType("uuid").HasColumnName("course_id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("Description").HasMaxLength(500).HasColumnType("character varying(500)").HasColumnName("description");
            b.Property<int?>("LastMasteredCount").HasColumnType("integer").HasColumnName("last_mastered_count");
            b.Property<DateTimeOffset?>("LastPlayedAt").HasColumnType("timestamp with time zone").HasColumnName("last_played_at");
            b.Property<Guid?>("LearnSessionId").HasColumnType("uuid").HasColumnName("learn_session_id");
            b.Property<Guid?>("LearningCurriculumId").HasColumnType("uuid").HasColumnName("learning_curriculum_id");
            b.Property<Guid?>("LearningTopicId").HasColumnType("uuid").HasColumnName("learning_topic_id");
            b.Property<string>("Title").IsRequired().HasMaxLength(200).HasColumnType("character varying(200)").HasColumnName("title");
            b.Property<Guid?>("UniversityActivityItemId").HasColumnType("uuid").HasColumnName("university_activity_item_id");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("CourseId");
            b.HasIndex("LearnSessionId");
            b.HasIndex("LearningCurriculumId");
            b.HasIndex("LearningTopicId");
            b.HasIndex("UniversityActivityItemId");
            b.HasIndex("UserId", "CourseId", "UniversityActivityItemId").HasDatabaseName("ix_university_flashcard_decks_user_course_item");
            b.ToTable("university_flashcard_decks", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityExplainer", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<Guid?>("ChatThreadId").HasColumnType("uuid").HasColumnName("chat_thread_id");
            b.Property<Guid?>("CourseId").HasColumnType("uuid").HasColumnName("course_id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("Description").HasMaxLength(500).HasColumnType("character varying(500)").HasColumnName("description");
            b.Property<string>("HtmlContent").IsRequired().HasColumnType("text").HasColumnName("html_content");
            b.Property<Guid?>("LearnSessionId").HasColumnType("uuid").HasColumnName("learn_session_id");
            b.Property<Guid?>("LearningCurriculumId").HasColumnType("uuid").HasColumnName("learning_curriculum_id");
            b.Property<Guid?>("LearningTopicId").HasColumnType("uuid").HasColumnName("learning_topic_id");
            b.Property<string>("RevisionsJson").IsRequired().ValueGeneratedOnAdd().HasColumnType("text").HasDefaultValue("[]").HasColumnName("revisions_json");
            b.Property<string>("Title").IsRequired().HasMaxLength(200).HasColumnType("character varying(200)").HasColumnName("title");
            b.Property<Guid?>("UniversityActivityItemId").HasColumnType("uuid").HasColumnName("university_activity_item_id");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");
            b.Property<int>("Version").ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(1).HasColumnName("version");

            b.HasKey("Id");
            b.HasIndex("ChatThreadId");
            b.HasIndex("CourseId");
            b.HasIndex("LearnSessionId");
            b.HasIndex("LearningCurriculumId");
            b.HasIndex("LearningTopicId");
            b.HasIndex("UniversityActivityItemId");
            b.HasIndex("UserId", "CourseId", "UniversityActivityItemId").HasDatabaseName("ix_university_explainers_user_course_item");
            b.ToTable("university_explainers", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Ingredient", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("Category").HasMaxLength(60).HasColumnType("character varying(60)").HasColumnName("category");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<Guid?>("CreatedByUserId").HasColumnType("uuid").HasColumnName("created_by_user_id");
            b.Property<string>("DefaultUnit").HasMaxLength(32).HasColumnType("character varying(32)").HasColumnName("default_unit");
            b.Property<string>("Name").IsRequired().HasMaxLength(120).HasColumnType("character varying(120)").HasColumnName("name");
            b.Property<string>("NormalizedName").IsRequired().HasMaxLength(120).HasColumnType("character varying(120)").HasColumnName("normalized_name");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");

            b.HasKey("Id");
            b.HasIndex("CreatedByUserId");
            b.HasIndex("NormalizedName").IsUnique().HasDatabaseName("ix_ingredients_normalized_name");
            b.ToTable("ingredients", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Recipe", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<int?>("CookMinutes").HasColumnType("integer").HasColumnName("cook_minutes");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<DateTimeOffset?>("DeletedAt").HasColumnType("timestamp with time zone").HasColumnName("deleted_at");
            b.Property<bool>("IsShared").ValueGeneratedOnAdd().HasColumnType("boolean").HasDefaultValue(false).HasColumnName("is_shared");
            b.Property<Guid>("NoteId").HasColumnType("uuid").HasColumnName("note_id");
            b.Property<int?>("PrepMinutes").HasColumnType("integer").HasColumnName("prep_minutes");
            b.Property<int?>("Servings").HasColumnType("integer").HasColumnName("servings");
            b.Property<string>("SourceUrl").HasMaxLength(500).HasColumnType("character varying(500)").HasColumnName("source_url");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("NoteId").IsUnique().HasDatabaseName("ix_recipes_note_id");
            b.HasIndex("IsShared", "DeletedAt").HasDatabaseName("ix_recipes_shared_deleted");
            b.HasIndex("UserId", "DeletedAt").HasDatabaseName("ix_recipes_user_deleted");
            b.ToTable("recipes", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.RecipeIngredient", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("GroupName").HasMaxLength(80).HasColumnType("character varying(80)").HasColumnName("group_name");
            b.Property<Guid>("IngredientId").HasColumnType("uuid").HasColumnName("ingredient_id");
            b.Property<string>("Preparation").HasMaxLength(160).HasColumnType("character varying(160)").HasColumnName("preparation");
            b.Property<decimal?>("Quantity").HasPrecision(10, 3).HasColumnType("numeric(10,3)").HasColumnName("quantity");
            b.Property<Guid>("RecipeId").HasColumnType("uuid").HasColumnName("recipe_id");
            b.Property<int>("SortOrder").ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(0).HasColumnName("sort_order");
            b.Property<string>("Unit").HasMaxLength(32).HasColumnType("character varying(32)").HasColumnName("unit");

            b.HasKey("Id");
            b.HasIndex("IngredientId").HasDatabaseName("ix_recipe_ingredients_ingredient");
            b.HasIndex("RecipeId", "SortOrder").HasDatabaseName("ix_recipe_ingredients_recipe_sort");
            b.ToTable("recipe_ingredients", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearningCurriculum", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("Color").IsRequired().ValueGeneratedOnAdd().HasMaxLength(16).HasColumnType("character varying(16)").HasDefaultValue("#2f7d6d").HasColumnName("color");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<string>("Description").HasColumnType("text").HasColumnName("description");
            b.Property<string>("Goal").HasColumnType("text").HasColumnName("goal");
            b.Property<string>("Status").IsRequired().ValueGeneratedOnAdd().HasMaxLength(16).HasColumnType("character varying(16)").HasDefaultValue("active").HasColumnName("status");
            b.Property<string>("Title").IsRequired().HasMaxLength(200).HasColumnType("character varying(200)").HasColumnName("title");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("UserId", "Status");
            b.ToTable("learning_curriculums", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearningModule", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<Guid>("CurriculumId").HasColumnType("uuid").HasColumnName("curriculum_id");
            b.Property<string>("Description").HasColumnType("text").HasColumnName("description");
            b.Property<int>("SortOrder").ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(0).HasColumnName("sort_order");
            b.Property<string>("Title").IsRequired().HasMaxLength(200).HasColumnType("character varying(200)").HasColumnName("title");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("UserId");
            b.HasIndex("CurriculumId", "SortOrder");
            b.ToTable("learning_modules", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearningTopic", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<Guid>("CurriculumId").HasColumnType("uuid").HasColumnName("curriculum_id");
            b.Property<string>("Description").HasColumnType("text").HasColumnName("description");
            b.Property<string>("ExternalLinksJson").IsRequired().ValueGeneratedOnAdd().HasColumnType("text").HasDefaultValue("[]").HasColumnName("external_links_json");
            b.Property<Guid>("ModuleId").HasColumnType("uuid").HasColumnName("module_id");
            b.Property<string>("PrerequisiteTopicIdsJson").IsRequired().ValueGeneratedOnAdd().HasColumnType("text").HasDefaultValue("[]").HasColumnName("prerequisite_topic_ids_json");
            b.Property<int>("SortOrder").ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(0).HasColumnName("sort_order");
            b.Property<string>("Status").IsRequired().ValueGeneratedOnAdd().HasMaxLength(24).HasColumnType("character varying(24)").HasDefaultValue("not_started").HasColumnName("status");
            b.Property<int>("TargetMasteryPercent").HasColumnType("integer").HasDefaultValue(80).HasColumnName("target_mastery_percent");
            b.Property<string>("Title").IsRequired().HasMaxLength(200).HasColumnType("character varying(200)").HasColumnName("title");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("UserId");
            b.HasIndex("CurriculumId", "SortOrder");
            b.HasIndex("ModuleId", "SortOrder");
            b.ToTable("learning_topics", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.QuizAttempt", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<DateTimeOffset>("CompletedAt").HasColumnType("timestamp with time zone").HasColumnName("completed_at");
            b.Property<int?>("DurationSeconds").HasColumnType("integer").HasColumnName("duration_seconds");
            b.Property<Guid?>("LearnSessionId").HasColumnType("uuid").HasColumnName("learn_session_id");
            b.Property<string>("Mode").IsRequired().ValueGeneratedOnAdd().HasMaxLength(24).HasColumnType("character varying(24)").HasDefaultValue("study").HasColumnName("mode");
            b.Property<decimal>("Percent").HasPrecision(5, 2).HasColumnType("numeric(5,2)").HasColumnName("percent");
            b.Property<Guid>("QuizId").HasColumnType("uuid").HasColumnName("quiz_id");
            b.Property<int>("Score").HasColumnType("integer").HasColumnName("score");
            b.Property<int>("TotalQuestions").HasColumnType("integer").HasColumnName("total_questions");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");

            b.HasKey("Id");
            b.HasIndex("LearnSessionId");
            b.HasIndex("QuizId");
            b.HasIndex("UserId", "QuizId", "CompletedAt").HasDatabaseName("ix_quiz_attempts_user_quiz_completed");
            b.ToTable("quiz_attempts", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.QuizQuestionAttempt", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("ConceptLabelsJson").IsRequired().ValueGeneratedOnAdd().HasColumnType("text").HasDefaultValue("[]").HasColumnName("concept_labels_json");
            b.Property<int>("CorrectOptionIndex").HasColumnType("integer").HasColumnName("correct_option_index");
            b.Property<bool>("IsCorrect").HasColumnType("boolean").HasColumnName("is_correct");
            b.Property<int>("QuestionIndex").HasColumnType("integer").HasColumnName("question_index");
            b.Property<Guid>("QuizAttemptId").HasColumnType("uuid").HasColumnName("quiz_attempt_id");
            b.Property<int>("SelectedOptionIndex").HasColumnType("integer").HasColumnName("selected_option_index");
            b.Property<Guid?>("TargetId").HasColumnType("uuid").HasColumnName("target_id");
            b.Property<string>("TargetKind").HasMaxLength(32).HasColumnType("character varying(32)").HasColumnName("target_kind");

            b.HasKey("Id");
            b.HasIndex("QuizAttemptId");
            b.ToTable("quiz_question_attempts", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.TopicMasteryState", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<int>("AttemptCount").ValueGeneratedOnAdd().HasColumnType("integer").HasDefaultValue(0).HasColumnName("attempt_count");
            b.Property<decimal>("EaseFactor").HasPrecision(4, 2).HasColumnType("numeric(4,2)").HasDefaultValue(2.50m).HasColumnName("ease_factor");
            b.Property<decimal>("IntervalDays").HasPrecision(6, 2).HasColumnType("numeric(6,2)").HasColumnName("interval_days");
            b.Property<DateTimeOffset?>("LastAssessedAt").HasColumnType("timestamp with time zone").HasColumnName("last_assessed_at");
            b.Property<decimal>("MasteryPercent").HasPrecision(5, 2).HasColumnType("numeric(5,2)").HasColumnName("mastery_percent");
            b.Property<DateTimeOffset?>("NextReviewAt").HasColumnType("timestamp with time zone").HasColumnName("next_review_at");
            b.Property<Guid>("TargetId").HasColumnType("uuid").HasColumnName("target_id");
            b.Property<string>("TargetKind").IsRequired().HasMaxLength(32).HasColumnType("character varying(32)").HasColumnName("target_kind");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");
            b.Property<string>("WeakConceptsJson").IsRequired().ValueGeneratedOnAdd().HasColumnType("text").HasDefaultValue("[]").HasColumnName("weak_concepts_json");

            b.HasKey("Id");
            b.HasIndex("UserId", "TargetKind", "TargetId").IsUnique().HasDatabaseName("ix_topic_mastery_states_user_target");
            b.ToTable("topic_mastery_states", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearnSession", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<Guid>("ChatThreadId").HasColumnType("uuid").HasColumnName("chat_thread_id");
            b.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone").HasColumnName("created_at");
            b.Property<int>("CurrentPageIndex").HasColumnType("integer").HasDefaultValue(0).HasColumnName("current_page_index");
            b.Property<Guid?>("DiagnosticQuizId").HasColumnType("uuid").HasColumnName("diagnostic_quiz_id");
            b.Property<string>("DiagnosticSummary").HasColumnType("text").HasColumnName("diagnostic_summary");
            b.Property<string>("ExamFormat").HasMaxLength(24).HasColumnType("character varying(24)").HasColumnName("exam_format");
            b.Property<string>("GoalDescription").HasColumnType("text").HasColumnName("goal_description");
            b.Property<string>("GoalKind").HasMaxLength(24).HasColumnType("character varying(24)").HasColumnName("goal_kind");
            b.Property<Guid?>("SavedReferenceNoteId").HasColumnType("uuid").HasColumnName("saved_reference_note_id");
            b.Property<string>("ScopeJson").IsRequired().ValueGeneratedOnAdd().HasColumnType("text").HasDefaultValue("{}").HasColumnName("scope_json");
            b.Property<string>("Stage").IsRequired().ValueGeneratedOnAdd().HasMaxLength(24).HasColumnType("character varying(24)").HasDefaultValue("intake").HasColumnName("stage");
            b.Property<int?>("TargetMasteryPercent").HasColumnType("integer").HasColumnName("target_mastery_percent");
            b.Property<string>("Title").IsRequired().HasMaxLength(200).HasColumnType("character varying(200)").HasColumnName("title");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");
            b.Property<Guid>("UserId").HasColumnType("uuid").HasColumnName("user_id");
            b.Property<Guid?>("VerificationQuizId").HasColumnType("uuid").HasColumnName("verification_quiz_id");

            b.HasKey("Id");
            b.HasIndex("ChatThreadId").IsUnique().HasDatabaseName("ix_learn_sessions_chat_thread");
            b.HasIndex("DiagnosticQuizId");
            b.HasIndex("SavedReferenceNoteId");
            b.HasIndex("VerificationQuizId");
            b.HasIndex("UserId", "Stage").HasDatabaseName("ix_learn_sessions_user_stage");
            b.HasIndex("UserId", "UpdatedAt").HasDatabaseName("ix_learn_sessions_user_updated");
            b.ToTable("learn_sessions", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearnPage", b =>
        {
            b.Property<Guid>("Id").ValueGeneratedOnAdd().HasColumnType("uuid").HasColumnName("id");
            b.Property<string>("AnalogyConceptIdsJson").IsRequired().ValueGeneratedOnAdd().HasColumnType("text").HasDefaultValue("[]").HasColumnName("analogy_concept_ids_json");
            b.Property<string>("CheckInPrompt").HasColumnType("text").HasColumnName("check_in_prompt");
            b.Property<string>("CitationsJson").IsRequired().ValueGeneratedOnAdd().HasColumnType("text").HasDefaultValue("[]").HasColumnName("citations_json");
            b.Property<Guid>("LearnSessionId").HasColumnType("uuid").HasColumnName("learn_session_id");
            b.Property<string>("MarkdownContent").HasColumnType("text").HasColumnName("markdown_content");
            b.Property<string>("Objective").IsRequired().ValueGeneratedOnAdd().HasColumnType("text").HasDefaultValue("").HasColumnName("objective");
            b.Property<int>("PageIndex").HasColumnType("integer").HasColumnName("page_index");
            b.Property<string>("PrerequisitePageIndicesJson").IsRequired().ValueGeneratedOnAdd().HasColumnType("text").HasDefaultValue("[]").HasColumnName("prerequisite_page_indices_json");
            b.Property<string>("Status").IsRequired().ValueGeneratedOnAdd().HasMaxLength(24).HasColumnType("character varying(24)").HasDefaultValue("pending").HasColumnName("status");
            b.Property<string>("TargetSourceRefsJson").IsRequired().ValueGeneratedOnAdd().HasColumnType("text").HasDefaultValue("[]").HasColumnName("target_source_refs_json");
            b.Property<string>("Title").IsRequired().HasMaxLength(200).HasColumnType("character varying(200)").HasColumnName("title");
            b.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone").HasColumnName("updated_at");

            b.HasKey("Id");
            b.HasIndex("LearnSessionId", "PageIndex").IsUnique().HasDatabaseName("ix_learn_pages_session_index");
            b.ToTable("learn_pages", (string?)null);
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UserPreferences", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.AiModel", "DefaultAiModel")
                .WithMany()
                .HasForeignKey("DefaultAiModelId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.AiModel", "DefaultVisionModel")
                .WithMany()
                .HasForeignKey("DefaultVisionModelId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithOne("Preferences")
                .HasForeignKey("Atrium.Api.Data.Entities.UserPreferences", "UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("DefaultAiModel");
            b.Navigation("DefaultVisionModel");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.AiProvider", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.AiModel", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.AiProvider", "Provider")
                .WithMany("Models")
                .HasForeignKey("ProviderId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Provider");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.ChatAttachment", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.ChatMessageEntity", "Message")
                .WithMany("Attachments")
                .HasForeignKey("MessageId")
                .OnDelete(DeleteBehavior.Cascade);
            b.HasOne("Atrium.Api.Data.Entities.ChatThread", "Thread")
                .WithMany("Attachments")
                .HasForeignKey("ThreadId")
                .OnDelete(DeleteBehavior.Cascade);
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Message");
            b.Navigation("Thread");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityQuiz", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.UniversityCourse", "Course")
                .WithMany()
                .HasForeignKey("CourseId")
                .OnDelete(DeleteBehavior.Cascade);
            b.HasOne("Atrium.Api.Data.Entities.LearnSession", "LearnSession")
                .WithMany()
                .HasForeignKey("LearnSessionId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.LearningCurriculum", "LearningCurriculum")
                .WithMany()
                .HasForeignKey("LearningCurriculumId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.LearningTopic", "LearningTopic")
                .WithMany()
                .HasForeignKey("LearningTopicId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.UniversityActivityItem", "ActivityItem")
                .WithMany()
                .HasForeignKey("UniversityActivityItemId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("ActivityItem");
            b.Navigation("Course");
            b.Navigation("LearnSession");
            b.Navigation("LearningCurriculum");
            b.Navigation("LearningTopic");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityFlashcardDeck", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.UniversityCourse", "Course")
                .WithMany()
                .HasForeignKey("CourseId")
                .OnDelete(DeleteBehavior.Cascade);
            b.HasOne("Atrium.Api.Data.Entities.LearnSession", "LearnSession")
                .WithMany()
                .HasForeignKey("LearnSessionId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.LearningCurriculum", "LearningCurriculum")
                .WithMany()
                .HasForeignKey("LearningCurriculumId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.LearningTopic", "LearningTopic")
                .WithMany()
                .HasForeignKey("LearningTopicId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.UniversityActivityItem", "ActivityItem")
                .WithMany()
                .HasForeignKey("UniversityActivityItemId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("ActivityItem");
            b.Navigation("Course");
            b.Navigation("LearnSession");
            b.Navigation("LearningCurriculum");
            b.Navigation("LearningTopic");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityExplainer", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.ChatThread", "ChatThread")
                .WithMany()
                .HasForeignKey("ChatThreadId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.UniversityCourse", "Course")
                .WithMany()
                .HasForeignKey("CourseId")
                .OnDelete(DeleteBehavior.Cascade);
            b.HasOne("Atrium.Api.Data.Entities.LearnSession", "LearnSession")
                .WithMany()
                .HasForeignKey("LearnSessionId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.LearningCurriculum", "LearningCurriculum")
                .WithMany()
                .HasForeignKey("LearningCurriculumId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.LearningTopic", "LearningTopic")
                .WithMany()
                .HasForeignKey("LearningTopicId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.UniversityActivityItem", "ActivityItem")
                .WithMany()
                .HasForeignKey("UniversityActivityItemId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("ActivityItem");
            b.Navigation("ChatThread");
            b.Navigation("Course");
            b.Navigation("LearnSession");
            b.Navigation("LearningCurriculum");
            b.Navigation("LearningTopic");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearningCurriculum", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearningModule", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.LearningCurriculum", "Curriculum")
                .WithMany("Modules")
                .HasForeignKey("CurriculumId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Curriculum");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearningTopic", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.LearningCurriculum", "Curriculum")
                .WithMany()
                .HasForeignKey("CurriculumId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.LearningModule", "Module")
                .WithMany("Topics")
                .HasForeignKey("ModuleId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Curriculum");
            b.Navigation("Module");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.QuizAttempt", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.LearnSession", "LearnSession")
                .WithMany()
                .HasForeignKey("LearnSessionId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.UniversityQuiz", "Quiz")
                .WithMany()
                .HasForeignKey("QuizId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("LearnSession");
            b.Navigation("Quiz");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.QuizQuestionAttempt", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.QuizAttempt", "QuizAttempt")
                .WithMany("QuestionAttempts")
                .HasForeignKey("QuizAttemptId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("QuizAttempt");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.TopicMasteryState", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearnSession", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.ChatThread", "ChatThread")
                .WithOne()
                .HasForeignKey("Atrium.Api.Data.Entities.LearnSession", "ChatThreadId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.UniversityQuiz", "DiagnosticQuiz")
                .WithMany()
                .HasForeignKey("DiagnosticQuizId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.Note", "SavedReferenceNote")
                .WithMany()
                .HasForeignKey("SavedReferenceNoteId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.UniversityQuiz", "VerificationQuiz")
                .WithMany()
                .HasForeignKey("VerificationQuizId")
                .OnDelete(DeleteBehavior.SetNull);
            b.Navigation("ChatThread");
            b.Navigation("DiagnosticQuiz");
            b.Navigation("SavedReferenceNote");
            b.Navigation("User");
            b.Navigation("VerificationQuiz");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearnPage", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.LearnSession", "LearnSession")
                .WithMany("Pages")
                .HasForeignKey("LearnSessionId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("LearnSession");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.ChatMessageEntity", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.ChatThread", "Thread")
                .WithMany("Messages")
                .HasForeignKey("ThreadId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Thread");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.ChatThread", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.UniversityCourse", "Course")
                .WithMany()
                .HasForeignKey("CourseId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.AiModel", "LastModel")
                .WithMany()
                .HasForeignKey("LastModelId")
                .OnDelete(DeleteBehavior.SetNull);
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Course");
            b.Navigation("LastModel");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.AiProvider", b =>
        {
            b.Navigation("Models");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Attachment", b =>
        {
            b.Navigation("TextChunks");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.ChatMessageEntity", b =>
        {
            b.Navigation("Attachments");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.ChatThread", b =>
        {
            b.Navigation("Attachments");
            b.Navigation("Messages");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.CalendarEvent", b =>
        {
            b.Navigation("RecurrenceOverrides");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Ingredient", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.User", "CreatedByUser")
                .WithMany()
                .HasForeignKey("CreatedByUserId")
                .OnDelete(DeleteBehavior.SetNull);
            b.Navigation("CreatedByUser");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Recipe", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.Note", "Note")
                .WithOne("Recipe")
                .HasForeignKey("Atrium.Api.Data.Entities.Recipe", "NoteId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.User", "User")
                .WithMany()
                .HasForeignKey("UserId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Note");
            b.Navigation("User");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.RecipeIngredient", b =>
        {
            b.HasOne("Atrium.Api.Data.Entities.Ingredient", "Ingredient")
                .WithMany("RecipeIngredients")
                .HasForeignKey("IngredientId")
                .OnDelete(DeleteBehavior.Restrict)
                .IsRequired();
            b.HasOne("Atrium.Api.Data.Entities.Recipe", "Recipe")
                .WithMany("Ingredients")
                .HasForeignKey("RecipeId")
                .OnDelete(DeleteBehavior.Cascade)
                .IsRequired();
            b.Navigation("Ingredient");
            b.Navigation("Recipe");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Ingredient", b =>
        {
            b.Navigation("RecipeIngredients");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Recipe", b =>
        {
            b.Navigation("Ingredients");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.Note", b =>
        {
            b.Navigation("Recipe");
            b.Navigation("Tags");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.NoteFolder", b =>
        {
            b.Navigation("ChildFolders");
            b.Navigation("Notes");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityCourse", b =>
        {
            b.Navigation("Activities");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UniversityCourseActivity", b =>
        {
            b.Navigation("Items");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.User", b =>
        {
            b.Navigation("AgentTokens");
            b.Navigation("Calendars");
            b.Navigation("Preferences");
            b.Navigation("RefreshSessions");
            b.Navigation("UniversityCourses");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.UserCalendar", b =>
        {
            b.Navigation("Events");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearningCurriculum", b =>
        {
            b.Navigation("Modules");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearningModule", b =>
        {
            b.Navigation("Topics");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.QuizAttempt", b =>
        {
            b.Navigation("QuestionAttempts");
        });

        modelBuilder.Entity("Atrium.Api.Data.Entities.LearnSession", b =>
        {
            b.Navigation("Pages");
        });
    }
}

