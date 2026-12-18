using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261221120000_BackfillDefaultEmailExcludedCategories")]
public sealed class BackfillDefaultEmailExcludedCategories : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.Sql(
            """
            UPDATE email_settings
            SET excluded_categories_json = '["newsletter","social","ad","security","notification"]'
            WHERE excluded_categories_json = '["newsletter","social","ad"]';
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.Sql(
            """
            UPDATE email_settings
            SET excluded_categories_json = '["newsletter","social","ad"]'
            WHERE excluded_categories_json = '["newsletter","social","ad","security","notification"]';
            """);
    }
}
