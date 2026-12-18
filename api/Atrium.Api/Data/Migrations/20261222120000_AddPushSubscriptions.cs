using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261222120000_AddPushSubscriptions")]
public sealed class AddPushSubscriptions : Migration
{
    private static readonly string[] UserEndpointColumns = ["user_id", "endpoint"];

    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.CreateTable(
            name: "push_subscriptions",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                endpoint = table.Column<string>(type: "text", nullable: false),
                p256dh = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                auth = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                device_label = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_push_subscriptions", x => x.id);
                table.ForeignKey(
                    name: "FK_push_subscriptions_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "ix_push_subscriptions_user_id",
            table: "push_subscriptions",
            column: "user_id");

        migrationBuilder.CreateIndex(
            name: "ix_push_subscriptions_user_id_endpoint",
            table: "push_subscriptions",
            columns: UserEndpointColumns,
            unique: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropTable(
            name: "push_subscriptions");
    }
}
