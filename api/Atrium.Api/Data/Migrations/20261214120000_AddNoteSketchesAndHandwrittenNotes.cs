using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261214120000_AddNoteSketchesAndHandwrittenNotes")]
public sealed class AddNoteSketchesAndHandwrittenNotes : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.AddColumn<string>(
            name: "note_kind",
            table: "notes",
            type: "character varying(24)",
            maxLength: 24,
            nullable: false,
            defaultValue: "markdown");

        migrationBuilder.AddColumn<Guid>(
            name: "primary_sketch_id",
            table: "notes",
            type: "uuid",
            nullable: true);

        migrationBuilder.CreateTable(
            name: "note_sketches",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                note_id = table.Column<Guid>(type: "uuid", nullable: true),
                learn_session_id = table.Column<Guid>(type: "uuid", nullable: true),
                title = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: false, defaultValue: "Sketch"),
                stroke_json = table.Column<string>(type: "text", nullable: false, defaultValue: "{}"),
                preview_attachment_id = table.Column<Guid>(type: "uuid", nullable: true),
                page_count = table.Column<int>(type: "integer", nullable: false, defaultValue: 1),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_note_sketches", x => x.id);
                table.ForeignKey(
                    name: "FK_note_sketches_attachments_preview_attachment_id",
                    column: x => x.preview_attachment_id,
                    principalTable: "attachments",
                    principalColumn: "id",
                    onDelete: ReferentialAction.SetNull);
                table.ForeignKey(
                    name: "FK_note_sketches_learn_sessions_learn_session_id",
                    column: x => x.learn_session_id,
                    principalTable: "learn_sessions",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_note_sketches_notes_note_id",
                    column: x => x.note_id,
                    principalTable: "notes",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_note_sketches_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_notes_primary_sketch_id",
            table: "notes",
            column: "primary_sketch_id");

        migrationBuilder.CreateIndex(
            name: "IX_note_sketches_learn_session_id",
            table: "note_sketches",
            column: "learn_session_id",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_note_sketches_note_id",
            table: "note_sketches",
            column: "note_id");

        migrationBuilder.CreateIndex(
            name: "IX_note_sketches_preview_attachment_id",
            table: "note_sketches",
            column: "preview_attachment_id");

        migrationBuilder.CreateIndex(
            name: "ix_note_sketches_user_learn_session",
            table: "note_sketches",
            columns: ["user_id", "learn_session_id"]);

        migrationBuilder.CreateIndex(
            name: "ix_note_sketches_user_note",
            table: "note_sketches",
            columns: ["user_id", "note_id"]);

        migrationBuilder.AddForeignKey(
            name: "FK_notes_note_sketches_primary_sketch_id",
            table: "notes",
            column: "primary_sketch_id",
            principalTable: "note_sketches",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropForeignKey(
            name: "FK_notes_note_sketches_primary_sketch_id",
            table: "notes");

        migrationBuilder.DropTable(
            name: "note_sketches");

        migrationBuilder.DropIndex(
            name: "IX_notes_primary_sketch_id",
            table: "notes");

        migrationBuilder.DropColumn(
            name: "note_kind",
            table: "notes");

        migrationBuilder.DropColumn(
            name: "primary_sketch_id",
            table: "notes");
    }
}
