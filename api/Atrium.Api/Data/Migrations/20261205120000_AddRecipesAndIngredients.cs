using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261205120000_AddRecipesAndIngredients")]
public sealed class AddRecipesAndIngredients : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.CreateTable(
            name: "ingredients",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                normalized_name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                category = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: true),
                default_unit = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: true),
                created_by_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_ingredients", x => x.id);
                table.ForeignKey(
                    name: "FK_ingredients_users_created_by_user_id",
                    column: x => x.created_by_user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.SetNull);
            });

        migrationBuilder.CreateTable(
            name: "recipes",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                user_id = table.Column<Guid>(type: "uuid", nullable: false),
                note_id = table.Column<Guid>(type: "uuid", nullable: false),
                is_shared = table.Column<bool>(type: "boolean", nullable: false, defaultValue: false),
                servings = table.Column<int>(type: "integer", nullable: true),
                prep_minutes = table.Column<int>(type: "integer", nullable: true),
                cook_minutes = table.Column<int>(type: "integer", nullable: true),
                source_url = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                deleted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_recipes", x => x.id);
                table.ForeignKey(
                    name: "FK_recipes_notes_note_id",
                    column: x => x.note_id,
                    principalTable: "notes",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_recipes_users_user_id",
                    column: x => x.user_id,
                    principalTable: "users",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "recipe_ingredients",
            columns: table => new
            {
                id = table.Column<Guid>(type: "uuid", nullable: false),
                recipe_id = table.Column<Guid>(type: "uuid", nullable: false),
                ingredient_id = table.Column<Guid>(type: "uuid", nullable: false),
                quantity = table.Column<decimal>(type: "numeric(10,3)", precision: 10, scale: 3, nullable: true),
                unit = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: true),
                preparation = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: true),
                group_name = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                sort_order = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_recipe_ingredients", x => x.id);
                table.ForeignKey(
                    name: "FK_recipe_ingredients_ingredients_ingredient_id",
                    column: x => x.ingredient_id,
                    principalTable: "ingredients",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Restrict);
                table.ForeignKey(
                    name: "FK_recipe_ingredients_recipes_recipe_id",
                    column: x => x.recipe_id,
                    principalTable: "recipes",
                    principalColumn: "id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_ingredients_created_by_user_id",
            table: "ingredients",
            column: "created_by_user_id");

        migrationBuilder.CreateIndex(
            name: "ix_ingredients_normalized_name",
            table: "ingredients",
            column: "normalized_name",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "ix_recipes_note_id",
            table: "recipes",
            column: "note_id",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "ix_recipes_shared_deleted",
            table: "recipes",
            columns: ["is_shared", "deleted_at"]);

        migrationBuilder.CreateIndex(
            name: "ix_recipes_user_deleted",
            table: "recipes",
            columns: ["user_id", "deleted_at"]);

        migrationBuilder.CreateIndex(
            name: "ix_recipe_ingredients_ingredient",
            table: "recipe_ingredients",
            column: "ingredient_id");

        migrationBuilder.CreateIndex(
            name: "ix_recipe_ingredients_recipe_sort",
            table: "recipe_ingredients",
            columns: ["recipe_id", "sort_order"]);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropTable(name: "recipe_ingredients");
        migrationBuilder.DropTable(name: "recipes");
        migrationBuilder.DropTable(name: "ingredients");
    }
}
