using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261219120000_AddAgentProposals")]
public sealed class AddAgentProposals : Migration
{
    private static readonly string[] UserStatusColumns = ["user_id", "status"];

    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.CreateTable(
            name: "agent_proposals",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                source_type = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                source_mailbox_id = table.Column<Guid>(type: "uuid", nullable: true),
                source_sender = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: true),
                source_subject = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                source_snippet = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                target_type = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                target_id = table.Column<Guid>(type: "uuid", nullable: true),
                changes_json = table.Column<string>(type: "text", nullable: false),
                status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false, defaultValue: "pending"),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                resolved_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_agent_proposals", x => x.id);
                table.ForeignKey(
                    name: "FK_agent_proposals_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "ix_agent_proposals_user_id",
            table: "agent_proposals",
            column: "user_id");

        migrationBuilder.CreateIndex(
            name: "ix_agent_proposals_user_id_status",
            table: "agent_proposals",
            columns: UserStatusColumns);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropTable(
            name: "agent_proposals");
    }
}
