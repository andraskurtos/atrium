using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261210120000_AddStructuredLearningAndMastery")]
public sealed class AddStructuredLearningAndMastery : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.CreateTable(
            name: "learning_curriculums",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                description = table.Column<string>(type: "text", nullable: true),
                goal = table.Column<string>(type: "text", nullable: true),
                color = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false, defaultValue: "#2f7d6d"),
                status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false, defaultValue: "active"),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_learning_curriculums", x => x.id);
                table.ForeignKey(
                    name: "FK_learning_curriculums_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "learning_modules",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                curriculum_id = table.Column<Guid>(type: "uuid", nullable: false),
                title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                description = table.Column<string>(type: "text", nullable: true),
                sort_order = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_learning_modules", x => x.id);
                table.ForeignKey(
                    name: "FK_learning_modules_learning_curriculums_curriculum_id",
                    column: x => x.curriculum_id,
                    principalTable: "learning_curriculums",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_learning_modules_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "learning_topics",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                curriculum_id = table.Column<Guid>(type: "uuid", nullable: false),
                module_id = table.Column<Guid>(type: "uuid", nullable: false),
                title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                description = table.Column<string>(type: "text", nullable: true),
                sort_order = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                status = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false, defaultValue: "not_started"),
                prerequisite_topic_ids_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                external_links_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                target_mastery_percent = table.Column<int>(type: "integer", nullable: false, defaultValue: 80),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_learning_topics", x => x.id);
                table.ForeignKey(
                    name: "FK_learning_topics_learning_curriculums_curriculum_id",
                    column: x => x.curriculum_id,
                    principalTable: "learning_curriculums",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_learning_topics_learning_modules_module_id",
                    column: x => x.module_id,
                    principalTable: "learning_modules",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_learning_topics_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "quiz_attempts",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                quiz_id = table.Column<Guid>(type: "uuid", nullable: false),
                learn_session_id = table.Column<Guid>(type: "uuid", nullable: true),
                mode = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false, defaultValue: "study"),
                score = table.Column<int>(type: "integer", nullable: false),
                total_questions = table.Column<int>(type: "integer", nullable: false),
                percent = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: false),
                duration_seconds = table.Column<int>(type: "integer", nullable: true),
                completed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_quiz_attempts", x => x.id);
                table.ForeignKey(
                    name: "FK_quiz_attempts_university_quizzes_quiz_id",
                    column: x => x.quiz_id,
                    principalTable: "university_quizzes",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_quiz_attempts_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "quiz_question_attempts",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                quiz_attempt_id = table.Column<Guid>(type: "uuid", nullable: false),
                question_index = table.Column<int>(type: "integer", nullable: false),
                selected_option_index = table.Column<int>(type: "integer", nullable: false),
                correct_option_index = table.Column<int>(type: "integer", nullable: false),
                is_correct = table.Column<bool>(type: "boolean", nullable: false),
                concept_labels_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                target_kind = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: true),
                target_id = table.Column<Guid>(type: "uuid", nullable: true),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_quiz_question_attempts", x => x.id);
                table.ForeignKey(
                    name: "FK_quiz_question_attempts_quiz_attempts_quiz_attempt_id",
                    column: x => x.quiz_attempt_id,
                    principalTable: "quiz_attempts",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "topic_mastery_states",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                target_kind = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                target_id = table.Column<Guid>(type: "uuid", nullable: false),
                mastery_percent = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: false),
                attempt_count = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                last_assessed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                next_review_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                interval_days = table.Column<decimal>(type: "numeric(6,2)", precision: 6, scale: 2, nullable: false),
                ease_factor = table.Column<decimal>(type: "numeric(4,2)", precision: 4, scale: 2, nullable: false, defaultValue: 2.50m),
                weak_concepts_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_topic_mastery_states", x => x.id);
                table.ForeignKey(
                    name: "FK_topic_mastery_states_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.AddColumn<int>(
            name: "target_mastery_percent",
            table: "university_courses",
            type: "integer",
            nullable: true);

        migrationBuilder.AlterColumn<Guid>(
            name: "course_id",
            table: "university_quizzes",
            type: "uuid",
            nullable: true,
            oldClrType: typeof(Guid),
            oldType: "uuid");

        migrationBuilder.AddColumn<Guid>(
            name: "learning_curriculum_id",
            table: "university_quizzes",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "learning_topic_id",
            table: "university_quizzes",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "learn_session_id",
            table: "university_quizzes",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "purpose",
            table: "university_quizzes",
            type: "character varying(24)",
            maxLength: 24,
            nullable: false,
            defaultValue: "practice");

        migrationBuilder.AlterColumn<Guid>(
            name: "course_id",
            table: "university_flashcard_decks",
            type: "uuid",
            nullable: true,
            oldClrType: typeof(Guid),
            oldType: "uuid");

        migrationBuilder.AddColumn<Guid>(
            name: "learning_curriculum_id",
            table: "university_flashcard_decks",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "learning_topic_id",
            table: "university_flashcard_decks",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "learn_session_id",
            table: "university_flashcard_decks",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "learning_curriculum_id",
            table: "university_explainers",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "learning_topic_id",
            table: "university_explainers",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "learn_session_id",
            table: "university_explainers",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "learning_curriculum_id",
            table: "notes",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "learning_topic_id",
            table: "notes",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "learning_curriculum_id",
            table: "attachments",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "learning_topic_id",
            table: "attachments",
            type: "uuid",
            nullable: true);

        migrationBuilder.CreateIndex(
            name: "IX_learning_curriculums_user_id_status",
            table: "learning_curriculums",
            columns: ["user_id", "status"]);

        migrationBuilder.CreateIndex(
            name: "IX_learning_modules_curriculum_id_sort_order",
            table: "learning_modules",
            columns: ["curriculum_id", "sort_order"]);

        migrationBuilder.CreateIndex(
            name: "IX_learning_modules_user_id",
            table: "learning_modules",
            column: "user_id");

        migrationBuilder.CreateIndex(
            name: "IX_learning_topics_curriculum_id_sort_order",
            table: "learning_topics",
            columns: ["curriculum_id", "sort_order"]);

        migrationBuilder.CreateIndex(
            name: "IX_learning_topics_module_id_sort_order",
            table: "learning_topics",
            columns: ["module_id", "sort_order"]);

        migrationBuilder.CreateIndex(
            name: "IX_learning_topics_user_id",
            table: "learning_topics",
            column: "user_id");

        migrationBuilder.CreateIndex(
            name: "ix_quiz_attempts_user_quiz_completed",
            table: "quiz_attempts",
            columns: ["user_id", "quiz_id", "completed_at"]);

        migrationBuilder.CreateIndex(
            name: "IX_quiz_attempts_quiz_id",
            table: "quiz_attempts",
            column: "quiz_id");

        migrationBuilder.CreateIndex(
            name: "IX_quiz_question_attempts_quiz_attempt_id",
            table: "quiz_question_attempts",
            column: "quiz_attempt_id");

        migrationBuilder.CreateIndex(
            name: "ix_topic_mastery_states_user_target",
            table: "topic_mastery_states",
            columns: ["user_id", "target_kind", "target_id"],
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_university_quizzes_learning_curriculum_id",
            table: "university_quizzes",
            column: "learning_curriculum_id");

        migrationBuilder.CreateIndex(
            name: "IX_university_quizzes_learning_topic_id",
            table: "university_quizzes",
            column: "learning_topic_id");

        migrationBuilder.CreateIndex(
            name: "IX_university_flashcard_decks_learning_curriculum_id",
            table: "university_flashcard_decks",
            column: "learning_curriculum_id");

        migrationBuilder.CreateIndex(
            name: "IX_university_flashcard_decks_learning_topic_id",
            table: "university_flashcard_decks",
            column: "learning_topic_id");

        migrationBuilder.CreateIndex(
            name: "IX_university_explainers_learning_curriculum_id",
            table: "university_explainers",
            column: "learning_curriculum_id");

        migrationBuilder.CreateIndex(
            name: "IX_university_explainers_learning_topic_id",
            table: "university_explainers",
            column: "learning_topic_id");

        migrationBuilder.CreateIndex(
            name: "IX_notes_learning_curriculum_id",
            table: "notes",
            column: "learning_curriculum_id");

        migrationBuilder.CreateIndex(
            name: "IX_notes_learning_topic_id",
            table: "notes",
            column: "learning_topic_id");

        migrationBuilder.CreateIndex(
            name: "ix_notes_user_learning_topic",
            table: "notes",
            columns: ["user_id", "learning_topic_id", "deleted_at"]);

        migrationBuilder.CreateIndex(
            name: "IX_attachments_learning_curriculum_id",
            table: "attachments",
            column: "learning_curriculum_id");

        migrationBuilder.CreateIndex(
            name: "IX_attachments_learning_topic_id",
            table: "attachments",
            column: "learning_topic_id");

        migrationBuilder.CreateIndex(
            name: "ix_attachments_user_learning_topic",
            table: "attachments",
            columns: ["user_id", "learning_topic_id", "deleted_at"]);

        migrationBuilder.AddForeignKey(
            name: "FK_university_quizzes_learning_curriculums_learning_curriculum_id",
            table: "university_quizzes",
            column: "learning_curriculum_id",
            principalTable: "learning_curriculums",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_university_quizzes_learning_topics_learning_topic_id",
            table: "university_quizzes",
            column: "learning_topic_id",
            principalTable: "learning_topics",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_university_flashcard_decks_learning_curriculums_learning_curriculum_id",
            table: "university_flashcard_decks",
            column: "learning_curriculum_id",
            principalTable: "learning_curriculums",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_university_flashcard_decks_learning_topics_learning_topic_id",
            table: "university_flashcard_decks",
            column: "learning_topic_id",
            principalTable: "learning_topics",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_university_explainers_learning_curriculums_learning_curriculum_id",
            table: "university_explainers",
            column: "learning_curriculum_id",
            principalTable: "learning_curriculums",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_university_explainers_learning_topics_learning_topic_id",
            table: "university_explainers",
            column: "learning_topic_id",
            principalTable: "learning_topics",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_notes_learning_curriculums_learning_curriculum_id",
            table: "notes",
            column: "learning_curriculum_id",
            principalTable: "learning_curriculums",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_notes_learning_topics_learning_topic_id",
            table: "notes",
            column: "learning_topic_id",
            principalTable: "learning_topics",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_attachments_learning_curriculums_learning_curriculum_id",
            table: "attachments",
            column: "learning_curriculum_id",
            principalTable: "learning_curriculums",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_attachments_learning_topics_learning_topic_id",
            table: "attachments",
            column: "learning_topic_id",
            principalTable: "learning_topics",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropForeignKey(
            name: "FK_attachments_learning_curriculums_learning_curriculum_id",
            table: "attachments");

        migrationBuilder.DropForeignKey(
            name: "FK_attachments_learning_topics_learning_topic_id",
            table: "attachments");

        migrationBuilder.DropForeignKey(
            name: "FK_notes_learning_curriculums_learning_curriculum_id",
            table: "notes");

        migrationBuilder.DropForeignKey(
            name: "FK_notes_learning_topics_learning_topic_id",
            table: "notes");

        migrationBuilder.DropForeignKey(
            name: "FK_university_explainers_learning_curriculums_learning_curriculum_id",
            table: "university_explainers");

        migrationBuilder.DropForeignKey(
            name: "FK_university_explainers_learning_topics_learning_topic_id",
            table: "university_explainers");

        migrationBuilder.DropForeignKey(
            name: "FK_university_flashcard_decks_learning_curriculums_learning_curriculum_id",
            table: "university_flashcard_decks");

        migrationBuilder.DropForeignKey(
            name: "FK_university_flashcard_decks_learning_topics_learning_topic_id",
            table: "university_flashcard_decks");

        migrationBuilder.DropForeignKey(
            name: "FK_university_quizzes_learning_curriculums_learning_curriculum_id",
            table: "university_quizzes");

        migrationBuilder.DropForeignKey(
            name: "FK_university_quizzes_learning_topics_learning_topic_id",
            table: "university_quizzes");

        migrationBuilder.DropTable(name: "quiz_question_attempts");
        migrationBuilder.DropTable(name: "quiz_attempts");
        migrationBuilder.DropTable(name: "topic_mastery_states");
        migrationBuilder.DropTable(name: "learning_topics");
        migrationBuilder.DropTable(name: "learning_modules");
        migrationBuilder.DropTable(name: "learning_curriculums");

        migrationBuilder.DropIndex(name: "IX_attachments_learning_curriculum_id", table: "attachments");
        migrationBuilder.DropIndex(name: "IX_attachments_learning_topic_id", table: "attachments");
        migrationBuilder.DropIndex(name: "ix_attachments_user_learning_topic", table: "attachments");

        migrationBuilder.DropIndex(name: "IX_notes_learning_curriculum_id", table: "notes");
        migrationBuilder.DropIndex(name: "IX_notes_learning_topic_id", table: "notes");
        migrationBuilder.DropIndex(name: "ix_notes_user_learning_topic", table: "notes");

        migrationBuilder.DropIndex(name: "IX_university_explainers_learning_curriculum_id", table: "university_explainers");
        migrationBuilder.DropIndex(name: "IX_university_explainers_learning_topic_id", table: "university_explainers");

        migrationBuilder.DropIndex(name: "IX_university_flashcard_decks_learning_curriculum_id", table: "university_flashcard_decks");
        migrationBuilder.DropIndex(name: "IX_university_flashcard_decks_learning_topic_id", table: "university_flashcard_decks");

        migrationBuilder.DropIndex(name: "IX_university_quizzes_learning_curriculum_id", table: "university_quizzes");
        migrationBuilder.DropIndex(name: "IX_university_quizzes_learning_topic_id", table: "university_quizzes");

        migrationBuilder.DropColumn(name: "learning_curriculum_id", table: "attachments");
        migrationBuilder.DropColumn(name: "learning_topic_id", table: "attachments");

        migrationBuilder.DropColumn(name: "learning_curriculum_id", table: "notes");
        migrationBuilder.DropColumn(name: "learning_topic_id", table: "notes");

        migrationBuilder.DropColumn(name: "learning_curriculum_id", table: "university_explainers");
        migrationBuilder.DropColumn(name: "learning_topic_id", table: "university_explainers");
        migrationBuilder.DropColumn(name: "learn_session_id", table: "university_explainers");

        migrationBuilder.DropColumn(name: "learning_curriculum_id", table: "university_flashcard_decks");
        migrationBuilder.DropColumn(name: "learning_topic_id", table: "university_flashcard_decks");
        migrationBuilder.DropColumn(name: "learn_session_id", table: "university_flashcard_decks");

        migrationBuilder.AlterColumn<Guid>(
            name: "course_id",
            table: "university_flashcard_decks",
            type: "uuid",
            nullable: false,
            defaultValue: new Guid("00000000-0000-0000-0000-000000000000"),
            oldClrType: typeof(Guid),
            oldType: "uuid",
            oldNullable: true);

        migrationBuilder.DropColumn(name: "learning_curriculum_id", table: "university_quizzes");
        migrationBuilder.DropColumn(name: "learning_topic_id", table: "university_quizzes");
        migrationBuilder.DropColumn(name: "learn_session_id", table: "university_quizzes");
        migrationBuilder.DropColumn(name: "purpose", table: "university_quizzes");

        migrationBuilder.AlterColumn<Guid>(
            name: "course_id",
            table: "university_quizzes",
            type: "uuid",
            nullable: false,
            defaultValue: new Guid("00000000-0000-0000-0000-000000000000"),
            oldClrType: typeof(Guid),
            oldType: "uuid",
            oldNullable: true);

        migrationBuilder.DropColumn(name: "target_mastery_percent", table: "university_courses");
    }
}
