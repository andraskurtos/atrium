using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261218120000_AddEmailMailboxes")]
public sealed class AddEmailMailboxes : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.CreateTable(
            name: "email_mailboxes",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                label = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                host = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                port = table.Column<int>(type: "integer", nullable: false),
                username = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                password_encrypted = table.Column<string>(type: "text", nullable: false),
                use_ssl = table.Column<bool>(type: "boolean", nullable: false, defaultValue: true),
                summaries_enabled = table.Column<bool>(type: "boolean", nullable: false, defaultValue: true),
                suggestions_enabled = table.Column<bool>(type: "boolean", nullable: false, defaultValue: true),
                last_sync_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_email_mailboxes", x => x.id);
                table.ForeignKey(
                    name: "FK_email_mailboxes_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_email_mailboxes_user_id",
            table: "email_mailboxes",
            column: "user_id");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropTable(
            name: "email_mailboxes");
    }
}
