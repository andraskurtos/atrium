using System;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261217120100_AddFsrsMasteryAndReviewLog")]
public sealed class AddFsrsMasteryAndReviewLog : Migration
{
    private static readonly string[] UserTargetReviewedColumns = ["user_id", "target_kind", "target_id", "reviewed_at"];
    private static readonly string[] UserReviewedColumns = ["user_id", "reviewed_at"];

    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.AddColumn<double>(
            name: "fsrs_stability",
            table: "topic_mastery_states",
            type: "double precision",
            nullable: false,
            defaultValue: 0d);

        migrationBuilder.AddColumn<double>(
            name: "fsrs_difficulty",
            table: "topic_mastery_states",
            type: "double precision",
            nullable: false,
            defaultValue: 0d);

        migrationBuilder.AddColumn<string>(
            name: "fsrs_state",
            table: "topic_mastery_states",
            type: "character varying(16)",
            maxLength: 16,
            nullable: false,
            defaultValue: "new");

        migrationBuilder.AddColumn<int>(
            name: "fsrs_reps",
            table: "topic_mastery_states",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.AddColumn<int>(
            name: "fsrs_lapses",
            table: "topic_mastery_states",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.AddColumn<DateTimeOffset>(
            name: "fsrs_last_review_at",
            table: "topic_mastery_states",
            type: "timestamp with time zone",
            nullable: true);

        // Non-destructive backfill from legacy SM-2 columns while preserving next_review_at.
        migrationBuilder.Sql(
            """
            UPDATE topic_mastery_states
            SET
                fsrs_stability = CASE
                    WHEN interval_days > 0.4 THEN CAST(interval_days AS DOUBLE PRECISION)
                    WHEN attempt_count > 0 OR last_assessed_at IS NOT NULL THEN 0.40255
                    ELSE 0
                END,
                fsrs_difficulty = CASE
                    WHEN attempt_count > 0 OR last_assessed_at IS NOT NULL THEN
                        10.0 - ((
                            CASE
                                WHEN ease_factor < 1.3 THEN 1.3
                                WHEN ease_factor > 2.8 THEN 2.8
                                ELSE CAST(ease_factor AS DOUBLE PRECISION)
                            END - 1.3
                        ) / 1.5) * 8.0
                    ELSE 0
                END,
                fsrs_reps = attempt_count,
                fsrs_last_review_at = last_assessed_at,
                fsrs_state = CASE
                    WHEN attempt_count > 0 OR last_assessed_at IS NOT NULL THEN 'review'
                    ELSE 'new'
                END
            WHERE fsrs_stability = 0;
            """);

        migrationBuilder.CreateTable(
            name: "fsrs_review_logs",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                target_kind = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                target_id = table.Column<Guid>(type: "uuid", nullable: false),
                reviewed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                rating = table.Column<int>(type: "integer", nullable: false),
                elapsed_days = table.Column<double>(type: "double precision", nullable: false),
                scheduled_days = table.Column<double>(type: "double precision", nullable: false),
                stability_before = table.Column<double>(type: "double precision", nullable: false),
                stability_after = table.Column<double>(type: "double precision", nullable: false),
                difficulty_before = table.Column<double>(type: "double precision", nullable: false),
                difficulty_after = table.Column<double>(type: "double precision", nullable: false),
                source_kind = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                source_id = table.Column<Guid>(type: "uuid", nullable: true),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_fsrs_review_logs", x => x.id);
                table.ForeignKey(
                    name: "FK_fsrs_review_logs_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "ix_fsrs_review_logs_user_target_reviewed",
            table: "fsrs_review_logs",
            columns: UserTargetReviewedColumns);

        migrationBuilder.CreateIndex(
            name: "ix_fsrs_review_logs_user_reviewed",
            table: "fsrs_review_logs",
            columns: UserReviewedColumns);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropTable(name: "fsrs_review_logs");

        migrationBuilder.DropColumn(name: "fsrs_stability", table: "topic_mastery_states");
        migrationBuilder.DropColumn(name: "fsrs_difficulty", table: "topic_mastery_states");
        migrationBuilder.DropColumn(name: "fsrs_state", table: "topic_mastery_states");
        migrationBuilder.DropColumn(name: "fsrs_reps", table: "topic_mastery_states");
        migrationBuilder.DropColumn(name: "fsrs_lapses", table: "topic_mastery_states");
        migrationBuilder.DropColumn(name: "fsrs_last_review_at", table: "topic_mastery_states");
    }
}
