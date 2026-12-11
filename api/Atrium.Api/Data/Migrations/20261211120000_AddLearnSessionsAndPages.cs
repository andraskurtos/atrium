using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261211120000_AddLearnSessionsAndPages")]
public sealed class AddLearnSessionsAndPages : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.AddColumn<string>(
            name: "learn_event_kind",
            table: "chat_messages",
            type: "character varying(32)",
            maxLength: 32,
            nullable: true);

        migrationBuilder.AddColumn<int>(
            name: "learn_page_index",
            table: "chat_messages",
            type: "integer",
            nullable: true);

        migrationBuilder.CreateTable(
            name: "learn_sessions",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                chat_thread_id = table.Column<Guid>(type: "uuid", nullable: false),
                title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                stage = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false, defaultValue: "intake"),
                goal_kind = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: true),
                goal_description = table.Column<string>(type: "text", nullable: true),
                exam_format = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: true),
                target_mastery_percent = table.Column<int>(type: "integer", nullable: true),
                scope_json = table.Column<string>(type: "text", nullable: false, defaultValue: "{}"),
                diagnostic_summary = table.Column<string>(type: "text", nullable: true),
                diagnostic_quiz_id = table.Column<Guid>(type: "uuid", nullable: true),
                verification_quiz_id = table.Column<Guid>(type: "uuid", nullable: true),
                saved_reference_note_id = table.Column<Guid>(type: "uuid", nullable: true),
                current_page_index = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_learn_sessions", x => x.id);
                table.ForeignKey(
                    name: "FK_learn_sessions_chat_threads_chat_thread_id",
                    column: x => x.chat_thread_id,
                    principalTable: "chat_threads",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_learn_sessions_notes_saved_reference_note_id",
                    column: x => x.saved_reference_note_id,
                    principalTable: "notes",
                    principalColumn: "id",
                    onDelete: ReferentialAction.SetNull);
                table.ForeignKey(
                    name: "FK_learn_sessions_university_quizzes_diagnostic_quiz_id",
                    column: x => x.diagnostic_quiz_id,
                    principalTable: "university_quizzes",
                    principalColumn: "id",
                    onDelete: ReferentialAction.SetNull);
                table.ForeignKey(
                    name: "FK_learn_sessions_university_quizzes_verification_quiz_id",
                    column: x => x.verification_quiz_id,
                    principalTable: "university_quizzes",
                    principalColumn: "id",
                    onDelete: ReferentialAction.SetNull);
                table.ForeignKey(
                    name: "FK_learn_sessions_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "learn_pages",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                learn_session_id = table.Column<Guid>(type: "uuid", nullable: false),
                page_index = table.Column<int>(type: "integer", nullable: false),
                title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                objective = table.Column<string>(type: "text", nullable: false, defaultValue: ""),
                prerequisite_page_indices_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                target_source_refs_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                status = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false, defaultValue: "pending"),
                markdown_content = table.Column<string>(type: "text", nullable: true),
                check_in_prompt = table.Column<string>(type: "text", nullable: true),
                analogy_concept_ids_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                citations_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_learn_pages", x => x.id);
                table.ForeignKey(
                    name: "FK_learn_pages_learn_sessions_learn_session_id",
                    column: x => x.learn_session_id,
                    principalTable: "learn_sessions",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "ix_learn_sessions_chat_thread",
            table: "learn_sessions",
            column: "chat_thread_id",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_learn_sessions_diagnostic_quiz_id",
            table: "learn_sessions",
            column: "diagnostic_quiz_id");

        migrationBuilder.CreateIndex(
            name: "IX_learn_sessions_saved_reference_note_id",
            table: "learn_sessions",
            column: "saved_reference_note_id");

        migrationBuilder.CreateIndex(
            name: "ix_learn_sessions_user_stage",
            table: "learn_sessions",
            columns: ["user_id", "stage"]);

        migrationBuilder.CreateIndex(
            name: "ix_learn_sessions_user_updated",
            table: "learn_sessions",
            columns: ["user_id", "updated_at"]);

        migrationBuilder.CreateIndex(
            name: "IX_learn_sessions_verification_quiz_id",
            table: "learn_sessions",
            column: "verification_quiz_id");

        migrationBuilder.CreateIndex(
            name: "ix_learn_pages_session_index",
            table: "learn_pages",
            columns: ["learn_session_id", "page_index"],
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_university_quizzes_learn_session_id",
            table: "university_quizzes",
            column: "learn_session_id");

        migrationBuilder.CreateIndex(
            name: "IX_university_flashcard_decks_learn_session_id",
            table: "university_flashcard_decks",
            column: "learn_session_id");

        migrationBuilder.CreateIndex(
            name: "IX_university_explainers_learn_session_id",
            table: "university_explainers",
            column: "learn_session_id");

        migrationBuilder.CreateIndex(
            name: "IX_quiz_attempts_learn_session_id",
            table: "quiz_attempts",
            column: "learn_session_id");

        migrationBuilder.AddForeignKey(
            name: "FK_university_quizzes_learn_sessions_learn_session_id",
            table: "university_quizzes",
            column: "learn_session_id",
            principalTable: "learn_sessions",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_university_flashcard_decks_learn_sessions_learn_session_id",
            table: "university_flashcard_decks",
            column: "learn_session_id",
            principalTable: "learn_sessions",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_university_explainers_learn_sessions_learn_session_id",
            table: "university_explainers",
            column: "learn_session_id",
            principalTable: "learn_sessions",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_quiz_attempts_learn_sessions_learn_session_id",
            table: "quiz_attempts",
            column: "learn_session_id",
            principalTable: "learn_sessions",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropForeignKey(
            name: "FK_quiz_attempts_learn_sessions_learn_session_id",
            table: "quiz_attempts");

        migrationBuilder.DropForeignKey(
            name: "FK_university_explainers_learn_sessions_learn_session_id",
            table: "university_explainers");

        migrationBuilder.DropForeignKey(
            name: "FK_university_flashcard_decks_learn_sessions_learn_session_id",
            table: "university_flashcard_decks");

        migrationBuilder.DropForeignKey(
            name: "FK_university_quizzes_learn_sessions_learn_session_id",
            table: "university_quizzes");

        migrationBuilder.DropIndex(
            name: "IX_quiz_attempts_learn_session_id",
            table: "quiz_attempts");

        migrationBuilder.DropIndex(
            name: "IX_university_explainers_learn_session_id",
            table: "university_explainers");

        migrationBuilder.DropIndex(
            name: "IX_university_flashcard_decks_learn_session_id",
            table: "university_flashcard_decks");

        migrationBuilder.DropIndex(
            name: "IX_university_quizzes_learn_session_id",
            table: "university_quizzes");

        migrationBuilder.DropTable(name: "learn_pages");
        migrationBuilder.DropTable(name: "learn_sessions");

        migrationBuilder.DropColumn(name: "learn_event_kind", table: "chat_messages");
        migrationBuilder.DropColumn(name: "learn_page_index", table: "chat_messages");
    }
}
