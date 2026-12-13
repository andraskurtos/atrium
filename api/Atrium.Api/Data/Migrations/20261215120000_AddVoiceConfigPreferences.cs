using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Atrium.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261215120000_AddVoiceConfigPreferences")]
public sealed class AddVoiceConfigPreferences : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.AddColumn<string>(
            name: "tts_provider",
            table: "user_preferences",
            type: "character varying(32)",
            maxLength: 32,
            nullable: false,
            defaultValue: "browser");

        migrationBuilder.AddColumn<string>(
            name: "tts_base_url",
            table: "user_preferences",
            type: "character varying(500)",
            maxLength: 500,
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "tts_api_key_encrypted",
            table: "user_preferences",
            type: "text",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "tts_model",
            table: "user_preferences",
            type: "character varying(120)",
            maxLength: 120,
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "tts_voice",
            table: "user_preferences",
            type: "character varying(160)",
            maxLength: 160,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "tts_rate",
            table: "user_preferences",
            type: "numeric(3,2)",
            precision: 3,
            scale: 2,
            nullable: false,
            defaultValue: 1.00m);

        migrationBuilder.AddColumn<string>(
            name: "stt_provider",
            table: "user_preferences",
            type: "character varying(32)",
            maxLength: 32,
            nullable: false,
            defaultValue: "browser");

        migrationBuilder.AddColumn<string>(
            name: "stt_base_url",
            table: "user_preferences",
            type: "character varying(500)",
            maxLength: 500,
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "stt_api_key_encrypted",
            table: "user_preferences",
            type: "text",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "stt_model",
            table: "user_preferences",
            type: "character varying(120)",
            maxLength: 120,
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "stt_language",
            table: "user_preferences",
            type: "character varying(24)",
            maxLength: 24,
            nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);

        migrationBuilder.DropColumn(name: "tts_provider", table: "user_preferences");
        migrationBuilder.DropColumn(name: "tts_base_url", table: "user_preferences");
        migrationBuilder.DropColumn(name: "tts_api_key_encrypted", table: "user_preferences");
        migrationBuilder.DropColumn(name: "tts_model", table: "user_preferences");
        migrationBuilder.DropColumn(name: "tts_voice", table: "user_preferences");
        migrationBuilder.DropColumn(name: "tts_rate", table: "user_preferences");
        migrationBuilder.DropColumn(name: "stt_provider", table: "user_preferences");
        migrationBuilder.DropColumn(name: "stt_base_url", table: "user_preferences");
        migrationBuilder.DropColumn(name: "stt_api_key_encrypted", table: "user_preferences");
        migrationBuilder.DropColumn(name: "stt_model", table: "user_preferences");
        migrationBuilder.DropColumn(name: "stt_language", table: "user_preferences");
    }
}
