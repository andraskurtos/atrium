using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261217120200_AddExamScopeAndTargetMastery")]
public sealed class AddExamScopeAndTargetMastery : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.AddColumn<string>(
            name: "exam_scope_item_ids_json",
            table: "university_activity_items",
            type: "text",
            nullable: true);

        migrationBuilder.AddColumn<int>(
            name: "exam_target_mastery_percent",
            table: "university_activity_items",
            type: "integer",
            nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropColumn(
            name: "exam_scope_item_ids_json",
            table: "university_activity_items");

        migrationBuilder.DropColumn(
            name: "exam_target_mastery_percent",
            table: "university_activity_items");
    }
}
