using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261216120000_AddReadAloudScript")]
public sealed class AddReadAloudScript : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.AddColumn<string>(
            name: "read_aloud_script",
            table: "learn_pages",
            type: "text",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "read_aloud_script",
            table: "notes",
            type: "text",
            nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropColumn(name: "read_aloud_script", table: "learn_pages");
        migrationBuilder.DropColumn(name: "read_aloud_script", table: "notes");
    }
}
