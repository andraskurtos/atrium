using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261204120000_AddUniversityGradingAndSignature")]
public sealed class AddUniversityGradingAndSignature : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.AddColumn<string>(
            name: "final_grade_equation",
            table: "university_courses",
            type: "character varying(1000)",
            maxLength: 1000,
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "grade_scale_json",
            table: "university_courses",
            type: "text",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "target_grade_label",
            table: "university_courses",
            type: "character varying(64)",
            maxLength: 64,
            nullable: true);

        migrationBuilder.AddColumn<bool>(
            name: "required_for_signature",
            table: "university_course_activities",
            type: "boolean",
            nullable: false,
            defaultValue: true);

        migrationBuilder.AddColumn<decimal>(
            name: "default_passing_grade_percent",
            table: "university_course_activities",
            type: "numeric(5,2)",
            precision: 5,
            scale: 2,
            nullable: true);

        migrationBuilder.Sql(
            "UPDATE university_course_activities SET required_for_signature = FALSE WHERE activity_type = 'exam';");

        migrationBuilder.AddColumn<decimal>(
            name: "grade_percent",
            table: "university_activity_items",
            type: "numeric(6,2)",
            precision: 6,
            scale: 2,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "grade_score",
            table: "university_activity_items",
            type: "numeric(8,2)",
            precision: 8,
            scale: 2,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "grade_max_score",
            table: "university_activity_items",
            type: "numeric(8,2)",
            precision: 8,
            scale: 2,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "passing_grade_percent",
            table: "university_activity_items",
            type: "numeric(5,2)",
            precision: 5,
            scale: 2,
            nullable: true);

        migrationBuilder.AddColumn<bool>(
            name: "required_for_signature",
            table: "university_activity_items",
            type: "boolean",
            nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropColumn(name: "final_grade_equation", table: "university_courses");
        migrationBuilder.DropColumn(name: "grade_scale_json", table: "university_courses");
        migrationBuilder.DropColumn(name: "target_grade_label", table: "university_courses");

        migrationBuilder.DropColumn(name: "required_for_signature", table: "university_course_activities");
        migrationBuilder.DropColumn(name: "default_passing_grade_percent", table: "university_course_activities");

        migrationBuilder.DropColumn(name: "grade_percent", table: "university_activity_items");
        migrationBuilder.DropColumn(name: "grade_score", table: "university_activity_items");
        migrationBuilder.DropColumn(name: "grade_max_score", table: "university_activity_items");
        migrationBuilder.DropColumn(name: "passing_grade_percent", table: "university_activity_items");
        migrationBuilder.DropColumn(name: "required_for_signature", table: "university_activity_items");
    }
}
