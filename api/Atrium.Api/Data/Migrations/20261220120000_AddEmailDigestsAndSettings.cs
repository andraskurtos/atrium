using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261220120000_AddEmailDigestsAndSettings")]
public sealed class AddEmailDigestsAndSettings : Migration
{
    private static readonly string[] DigestDateKeyColumns = ["user_id", "date_key"];

    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.CreateTable(
            name: "email_digests",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                date_key = table.Column<DateOnly>(type: "date", nullable: false),
                overall_summary = table.Column<string>(type: "text", nullable: false),
                items_json = table.Column<string>(type: "text", nullable: false),
                trigger = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                generated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_email_digests", x => x.id);
                table.ForeignKey(
                    name: "FK_email_digests_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "email_settings",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                digest_enabled = table.Column<bool>(type: "boolean", nullable: false),
                digest_frequency = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                digest_interval_hours = table.Column<int>(type: "integer", nullable: false),
                digest_time = table.Column<TimeOnly>(type: "time", nullable: false),
                digest_last_run_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                extraction_enabled = table.Column<bool>(type: "boolean", nullable: false),
                extraction_frequency = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                extraction_interval_hours = table.Column<int>(type: "integer", nullable: false),
                extraction_time = table.Column<TimeOnly>(type: "time", nullable: false),
                extraction_last_run_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                importance_window_days = table.Column<int>(type: "integer", nullable: false),
                excluded_categories_json = table.Column<string>(type: "text", nullable: false),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_email_settings", x => x.id);
                table.ForeignKey(
                    name: "FK_email_settings_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_email_digests_user_id",
            table: "email_digests",
            column: "user_id");

        migrationBuilder.CreateIndex(
            name: "ix_email_digests_user_date_key",
            table: "email_digests",
            columns: DigestDateKeyColumns,
            unique: true);

        migrationBuilder.CreateIndex(
            name: "ix_email_settings_user_id",
            table: "email_settings",
            column: "user_id",
            unique: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropTable(
            name: "email_digests");

        migrationBuilder.DropTable(
            name: "email_settings");
    }
}
