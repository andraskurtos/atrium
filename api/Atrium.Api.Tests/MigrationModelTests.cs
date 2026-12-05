using Atrium.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class MigrationModelTests
{
    private const string DummyNpgsqlConnection =
        "Host=127.0.0.1;Port=5433;Database=atrium_design_check;Username=atrium;Password=test";

    [Fact]
    public void NpgsqlModel_HasNoPendingModelChanges_AgainstMigrationSnapshot()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(DummyNpgsqlConnection)
            .Options;

        using var db = new AppDbContext(options);

        Assert.False(db.Database.HasPendingModelChanges());
    }

    [Fact]
    public void IdempotentMigrationScript_ContainsCalendarsAndEventsTablesAndIndexes()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(DummyNpgsqlConnection)
            .Options;

        using var db = new AppDbContext(options);
        var migrator = db.Database.GetInfrastructure().GetRequiredService<IMigrator>();
        var sql = migrator.GenerateScript(
            fromMigration: null,
            toMigration: null,
            options: MigrationsSqlGenerationOptions.Idempotent);

        Assert.Contains("20261125222000_InitialAuthAndAccounts", sql, StringComparison.Ordinal);
        Assert.Contains("20261126120000_AddCalendarsAndEvents", sql, StringComparison.Ordinal);
        Assert.Contains("20261126150000_AddRecurrenceOverrides", sql, StringComparison.Ordinal);
        Assert.Contains("20261126180000_AddUniversityModule", sql, StringComparison.Ordinal);
        Assert.Contains("20261126230000_AddDailyTracker", sql, StringComparison.Ordinal);
        Assert.Contains("20261127120000_AddNotesVault", sql, StringComparison.Ordinal);
        Assert.Contains("20261128220000_AddHouseholdAiSharing", sql, StringComparison.Ordinal);
        Assert.Contains("share_ai_config_with_household", sql, StringComparison.Ordinal);
        Assert.Contains("use_owner_ai_config", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE calendars", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE calendar_events", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE university_courses", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE university_course_activities", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE university_activity_items", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE daily_check_items", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE daily_notes", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE note_folders", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE notes", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE note_tags", sql, StringComparison.Ordinal);
        Assert.Contains("ix_calendar_events_calendar_external_uid", sql, StringComparison.Ordinal);
        Assert.Contains("ix_calendar_events_master_original_start", sql, StringComparison.Ordinal);
        Assert.Contains("ix_calendars_user_module", sql, StringComparison.Ordinal);
        Assert.Contains("ix_university_activity_items_calendar_event", sql, StringComparison.Ordinal);
        Assert.Contains("ix_daily_check_items_user_date_sort", sql, StringComparison.Ordinal);
        Assert.Contains("ix_daily_notes_user_date", sql, StringComparison.Ordinal);
        Assert.Contains("ix_note_folders_user_parent", sql, StringComparison.Ordinal);
        Assert.Contains("ix_notes_user_folder_deleted", sql, StringComparison.Ordinal);
        Assert.Contains("ix_notes_user_updated", sql, StringComparison.Ordinal);
        Assert.Contains("ix_note_tags_user_tag", sql, StringComparison.Ordinal);
        Assert.Contains("20261205120000_AddRecipesAndIngredients", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE ingredients", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE recipes", sql, StringComparison.Ordinal);
        Assert.Contains("CREATE TABLE recipe_ingredients", sql, StringComparison.Ordinal);
        Assert.Contains("ix_ingredients_normalized_name", sql, StringComparison.Ordinal);
        Assert.Contains("ix_recipes_note_id", sql, StringComparison.Ordinal);
        Assert.Contains("ix_recipe_ingredients_recipe_sort", sql, StringComparison.Ordinal);
    }
}
