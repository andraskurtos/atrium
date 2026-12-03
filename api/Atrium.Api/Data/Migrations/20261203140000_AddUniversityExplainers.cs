using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261203140000_AddUniversityExplainers")]
public sealed class AddUniversityExplainers : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.CreateTable(
            name: "university_explainers",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                course_id = table.Column<Guid>(type: "uuid", nullable: false),
                university_activity_item_id = table.Column<Guid>(type: "uuid", nullable: true),
                chat_thread_id = table.Column<Guid>(type: "uuid", nullable: true),
                title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                description = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                html_content = table.Column<string>(type: "text", nullable: false),
                version = table.Column<int>(type: "integer", nullable: false, defaultValue: 1),
                revisions_json = table.Column<string>(type: "text", nullable: false, defaultValue: "[]"),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_university_explainers", x => x.id);
                table.ForeignKey(
                    name: "FK_university_explainers_chat_threads_chat_thread_id",
                    column: x => x.chat_thread_id,
                    principalTable: "chat_threads",
                    principalColumn: "id",
                    onDelete: ReferentialAction.SetNull);
                table.ForeignKey(
                    name: "FK_university_explainers_university_activity_items_university_activity_item_id",
                    column: x => x.university_activity_item_id,
                    principalTable: "university_activity_items",
                    principalColumn: "id",
                    onDelete: ReferentialAction.SetNull);
                table.ForeignKey(
                    name: "FK_university_explainers_university_courses_course_id",
                    column: x => x.course_id,
                    principalTable: "university_courses",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_university_explainers_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "ix_university_explainers_user_course_item",
            table: "university_explainers",
            columns: ["user_id", "course_id", "university_activity_item_id"]);

        migrationBuilder.CreateIndex(
            name: "IX_university_explainers_course_id",
            table: "university_explainers",
            column: "course_id");

        migrationBuilder.CreateIndex(
            name: "IX_university_explainers_university_activity_item_id",
            table: "university_explainers",
            column: "university_activity_item_id");

        migrationBuilder.CreateIndex(
            name: "IX_university_explainers_chat_thread_id",
            table: "university_explainers",
            column: "chat_thread_id");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropTable(name: "university_explainers");
    }
}
