using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261212120000_AddKnowledgeGraphAndNoteSync")]
public sealed class AddKnowledgeGraphAndNoteSync : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.AddColumn<bool>(
            name: "auto_extract_notes_to_graph",
            table: "user_preferences",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<Guid>(
            name: "default_fast_model_id",
            table: "user_preferences",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<bool>(
            name: "sync_to_knowledge_graph",
            table: "notes",
            type: "boolean",
            nullable: true);

        migrationBuilder.AddColumn<bool>(
            name: "sync_to_knowledge_graph",
            table: "note_folders",
            type: "boolean",
            nullable: true);

        migrationBuilder.CreateTable(
            name: "knowledge_concept_tombstones",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                slug = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: false),
                canonical_name = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: false),
                deleted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_knowledge_concept_tombstones", x => x.id);
                table.ForeignKey(
                    name: "FK_knowledge_concept_tombstones_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "knowledge_concepts",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                canonical_name = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: false),
                slug = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: false),
                aliases_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                domain = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false, defaultValue: "General"),
                summary = table.Column<string>(type: "text", nullable: false, defaultValue: ""),
                mastery_score = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: false, defaultValue: 0m),
                mastery_override = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: true),
                confidence = table.Column<decimal>(type: "numeric(4,3)", precision: 4, scale: 3, nullable: false, defaultValue: 0.500m),
                exposure_count = table.Column<int>(type: "integer", nullable: false, defaultValue: 1),
                is_manually_edited = table.Column<bool>(type: "boolean", nullable: false, defaultValue: false),
                is_manual = table.Column<bool>(type: "boolean", nullable: false, defaultValue: false),
                last_reviewed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                next_review_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_knowledge_concepts", x => x.id);
                table.ForeignKey(
                    name: "FK_knowledge_concepts_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "knowledge_extraction_jobs",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                source_kind = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                source_id = table.Column<Guid>(type: "uuid", nullable: false),
                content_hash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                status = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false, defaultValue: "pending"),
                attempts = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                last_error = table.Column<string>(type: "text", nullable: true),
                next_retry_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_knowledge_extraction_jobs", x => x.id);
                table.ForeignKey(
                    name: "FK_knowledge_extraction_jobs_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "knowledge_edges",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                source_concept_id = table.Column<Guid>(type: "uuid", nullable: false),
                target_concept_id = table.Column<Guid>(type: "uuid", nullable: false),
                relation_type = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                rationale = table.Column<string>(type: "text", nullable: true),
                weight = table.Column<decimal>(type: "numeric(4,2)", precision: 4, scale: 2, nullable: false, defaultValue: 1.00m),
                is_manual = table.Column<bool>(type: "boolean", nullable: false, defaultValue: false),
                is_suppressed = table.Column<bool>(type: "boolean", nullable: false, defaultValue: false),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_knowledge_edges", x => x.id);
                table.ForeignKey(
                    name: "FK_knowledge_edges_knowledge_concepts_source_concept_id",
                    column: x => x.source_concept_id,
                    principalTable: "knowledge_concepts",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_knowledge_edges_knowledge_concepts_target_concept_id",
                    column: x => x.target_concept_id,
                    principalTable: "knowledge_concepts",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_knowledge_edges_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "knowledge_source_links",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                concept_id = table.Column<Guid>(type: "uuid", nullable: false),
                source_kind = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                source_id = table.Column<Guid>(type: "uuid", nullable: false),
                source_label = table.Column<string>(type: "character varying(240)", maxLength: 240, nullable: false),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_knowledge_source_links", x => x.id);
                table.ForeignKey(
                    name: "FK_knowledge_source_links_knowledge_concepts_concept_id",
                    column: x => x.concept_id,
                    principalTable: "knowledge_concepts",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_knowledge_source_links_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_user_preferences_default_fast_model_id",
            table: "user_preferences",
            column: "default_fast_model_id");

        migrationBuilder.CreateIndex(
            name: "ix_knowledge_concept_tombstones_user_slug",
            table: "knowledge_concept_tombstones",
            columns: ["user_id", "slug"],
            unique: true);

        migrationBuilder.CreateIndex(
            name: "ix_knowledge_concepts_user_domain",
            table: "knowledge_concepts",
            columns: ["user_id", "domain"]);

        migrationBuilder.CreateIndex(
            name: "ix_knowledge_concepts_user_slug",
            table: "knowledge_concepts",
            columns: ["user_id", "slug"],
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_knowledge_edges_source_concept_id",
            table: "knowledge_edges",
            column: "source_concept_id");

        migrationBuilder.CreateIndex(
            name: "IX_knowledge_edges_target_concept_id",
            table: "knowledge_edges",
            column: "target_concept_id");

        migrationBuilder.CreateIndex(
            name: "ix_knowledge_edges_user_src_tgt_type",
            table: "knowledge_edges",
            columns: ["user_id", "source_concept_id", "target_concept_id", "relation_type"],
            unique: true);

        migrationBuilder.CreateIndex(
            name: "ix_knowledge_extraction_jobs_status_retry",
            table: "knowledge_extraction_jobs",
            columns: ["status", "next_retry_at", "created_at"]);

        migrationBuilder.CreateIndex(
            name: "ix_knowledge_extraction_jobs_user_source",
            table: "knowledge_extraction_jobs",
            columns: ["user_id", "source_kind", "source_id"]);

        migrationBuilder.CreateIndex(
            name: "IX_knowledge_source_links_concept_id",
            table: "knowledge_source_links",
            column: "concept_id");

        migrationBuilder.CreateIndex(
            name: "ix_knowledge_source_links_user_concept_source",
            table: "knowledge_source_links",
            columns: ["user_id", "concept_id", "source_kind", "source_id"],
            unique: true);

        migrationBuilder.CreateIndex(
            name: "ix_knowledge_source_links_user_source",
            table: "knowledge_source_links",
            columns: ["user_id", "source_kind", "source_id"]);

        migrationBuilder.AddForeignKey(
            name: "FK_user_preferences_ai_models_default_fast_model_id",
            table: "user_preferences",
            column: "default_fast_model_id",
            principalTable: "ai_models",
            principalColumn: "id",
            onDelete: ReferentialAction.SetNull);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropForeignKey(
            name: "FK_user_preferences_ai_models_default_fast_model_id",
            table: "user_preferences");

        migrationBuilder.DropTable(
            name: "knowledge_concept_tombstones");

        migrationBuilder.DropTable(
            name: "knowledge_edges");

        migrationBuilder.DropTable(
            name: "knowledge_extraction_jobs");

        migrationBuilder.DropTable(
            name: "knowledge_source_links");

        migrationBuilder.DropTable(
            name: "knowledge_concepts");

        migrationBuilder.DropIndex(
            name: "IX_user_preferences_default_fast_model_id",
            table: "user_preferences");

        migrationBuilder.DropColumn(
            name: "auto_extract_notes_to_graph",
            table: "user_preferences");

        migrationBuilder.DropColumn(
            name: "default_fast_model_id",
            table: "user_preferences");

        migrationBuilder.DropColumn(
            name: "sync_to_knowledge_graph",
            table: "notes");

        migrationBuilder.DropColumn(
            name: "sync_to_knowledge_graph",
            table: "note_folders");
    }
}
