using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261222150000_AddNotificationPreferences")]
public sealed class AddNotificationPreferences : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.AddColumn<bool>(
            name: "enable_push_notifications",
            table: "user_preferences",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<bool>(
            name: "notify_exam_risk",
            table: "user_preferences",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<bool>(
            name: "notify_study_next",
            table: "user_preferences",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<bool>(
            name: "notify_email_digest",
            table: "user_preferences",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<bool>(
            name: "notify_proposals",
            table: "user_preferences",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<bool>(
            name: "notify_events",
            table: "user_preferences",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<bool>(
            name: "notify_deadlines",
            table: "user_preferences",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<int>(
            name: "notify_interval_hours",
            table: "user_preferences",
            type: "integer",
            nullable: false,
            defaultValue: 24);

        migrationBuilder.AddColumn<TimeOnly>(
            name: "notify_window_start",
            table: "user_preferences",
            type: "time",
            nullable: false,
            defaultValue: new TimeOnly(8, 0));

        migrationBuilder.AddColumn<TimeOnly>(
            name: "notify_window_end",
            table: "user_preferences",
            type: "time",
            nullable: false,
            defaultValue: new TimeOnly(22, 0));

        migrationBuilder.AddColumn<int>(
            name: "notify_exam_horizon_days",
            table: "user_preferences",
            type: "integer",
            nullable: false,
            defaultValue: 14);

        migrationBuilder.AddColumn<int>(
            name: "notify_deadline_horizon_days",
            table: "user_preferences",
            type: "integer",
            nullable: false,
            defaultValue: 7);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropColumn(name: "enable_push_notifications", table: "user_preferences");
        migrationBuilder.DropColumn(name: "notify_exam_risk", table: "user_preferences");
        migrationBuilder.DropColumn(name: "notify_study_next", table: "user_preferences");
        migrationBuilder.DropColumn(name: "notify_email_digest", table: "user_preferences");
        migrationBuilder.DropColumn(name: "notify_proposals", table: "user_preferences");
        migrationBuilder.DropColumn(name: "notify_events", table: "user_preferences");
        migrationBuilder.DropColumn(name: "notify_deadlines", table: "user_preferences");
        migrationBuilder.DropColumn(name: "notify_interval_hours", table: "user_preferences");
        migrationBuilder.DropColumn(name: "notify_window_start", table: "user_preferences");
        migrationBuilder.DropColumn(name: "notify_window_end", table: "user_preferences");
        migrationBuilder.DropColumn(name: "notify_exam_horizon_days", table: "user_preferences");
        migrationBuilder.DropColumn(name: "notify_deadline_horizon_days", table: "user_preferences");
    }
}
