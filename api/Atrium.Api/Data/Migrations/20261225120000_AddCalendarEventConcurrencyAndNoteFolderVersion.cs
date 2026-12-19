using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261225120000_AddCalendarEventConcurrencyAndNoteFolderVersion")]
public sealed class AddCalendarEventConcurrencyAndNoteFolderVersion : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.AddColumn<int>(
            name: "version",
            table: "calendar_events",
            type: "integer",
            nullable: false,
            defaultValue: 1);

        migrationBuilder.AddColumn<DateTimeOffset>(
            name: "deleted_at",
            table: "calendar_events",
            type: "timestamp with time zone",
            nullable: true);

        migrationBuilder.AddColumn<int>(
            name: "version",
            table: "note_folders",
            type: "integer",
            nullable: false,
            defaultValue: 1);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropColumn(name: "version", table: "calendar_events");
        migrationBuilder.DropColumn(name: "deleted_at", table: "calendar_events");
        migrationBuilder.DropColumn(name: "version", table: "note_folders");
    }
}
