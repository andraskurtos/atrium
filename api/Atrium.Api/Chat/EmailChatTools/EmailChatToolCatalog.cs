using System.Text;
using System.Text.Json.Nodes;

namespace Atrium.Api.Chat;

/// <summary>
/// Schema and system-prompt contributions for the email-related chat tools
/// (<c>read_email</c> and <c>propose_change</c>). Kept out of the monolithic
/// <see cref="OpenAiChatService"/> so the prompt/schema surface stays cohesive.
/// </summary>
public static class EmailChatToolCatalog
{
    public const string ReadEmailToolName = "read_email";
    public const string ProposeChangeToolName = "propose_change";

    public static string BuildPromptNotes(bool enableEmailRead, bool allowEmailSuggestions)
    {
        var notes = new StringBuilder();
        notes.AppendLine(enableEmailRead
            ? "EMAIL: Enabled for this chat. You can use `read_email` to search and read the user's connected mailboxes (read-only; you can never send or draft email)."
            : "EMAIL: Disabled for this chat (do not attempt to read email; the `read_email` tool is unavailable until the user enables the Email toggle).");

        if (allowEmailSuggestions)
        {
            notes.AppendLine("EMAIL SUGGESTIONS: Enabled. Use `propose_change` to record proposed calendar, course, or activity-item changes as pending proposals for the user to approve. Never apply those changes directly; tell the user the proposal is waiting in Agent Proposals.");
        }

        return notes.ToString().TrimEnd();
    }

    public static void AddReadEmailSchema(JsonArray arr)
    {
        arr.Add(OpenAiChatService.BuildTool(
            ReadEmailToolName,
            "Search or read messages in the user's connected mailboxes (read-only; sending or drafting is impossible). Omit uid to search/list message summaries; pass uid (and mailboxId when multiple mailboxes are connected) to read a message body.",
            new JsonObject
            {
                ["query"] = new JsonObject { ["type"] = "string", ["description"] = "Optional keyword filter across sender, subject, and body." },
                ["limit"] = new JsonObject { ["type"] = "integer", ["description"] = "Max messages to return (1-10, default 5)." },
                ["mailboxId"] = new JsonObject { ["type"] = "string", ["description"] = "Optional mailbox GUID to restrict the search or read." },
                ["uid"] = new JsonObject { ["type"] = "string", ["description"] = "Optional message uid (from a prior read_email result) to read its body." },
            }));
    }

    public static void AddProposeChangeSchema(JsonArray arr)
    {
        arr.Add(OpenAiChatService.BuildTool(
            ProposeChangeToolName,
            "Create a pending proposal to update or create a calendar event, university course, or university activity item. Nothing is applied until the user approves it in Agent Proposals.",
            new JsonObject
            {
                ["targetType"] = new JsonObject
                {
                    ["type"] = "string",
                    ["enum"] = new JsonArray("calendar_event", "course", "activity_item"),
                    ["description"] = "Type of item this proposal targets.",
                },
                ["targetId"] = new JsonObject
                {
                    ["type"] = "string",
                    ["description"] = "GUID of the existing item to update; omit to propose creating a new item.",
                },
                ["changes"] = new JsonObject
                {
                    ["type"] = "array",
                    ["description"] = "Field changes. For calendar_event use fields like Title, Description, Location, StartAt, EndAt, IsAllDay, Timezone, Status. For course use Name, Code, Semester, Description, Instructor, Credits, Color, Status. For activity_item use Title, Theme, Notes, Location/Room, StartAt, EndAt, IsAllDay, AttendanceStatus, GradePercent, and for creation ActivityId.",
                    ["items"] = new JsonObject
                    {
                        ["type"] = "object",
                        ["properties"] = new JsonObject
                        {
                            ["field"] = new JsonObject { ["type"] = "string", ["description"] = "Target field name." },
                            ["oldValue"] = new JsonObject { ["type"] = "string", ["description"] = "Current value when proposing an update (optional; server fills it if omitted)." },
                            ["newValue"] = new JsonObject { ["type"] = "string", ["description"] = "Proposed new value." },
                        },
                        ["required"] = new JsonArray("field", "newValue"),
                    },
                },
                ["source"] = new JsonObject
                {
                    ["type"] = "object",
                    ["description"] = "Optional source-email metadata for proposals derived from mail.",
                    ["properties"] = new JsonObject
                    {
                        ["sender"] = new JsonObject { ["type"] = "string" },
                        ["subject"] = new JsonObject { ["type"] = "string" },
                        ["snippet"] = new JsonObject { ["type"] = "string" },
                        ["mailboxId"] = new JsonObject { ["type"] = "string" },
                    },
                },
            },
            ["targetType", "changes"]));
    }

    public static bool IsReadEmailTool(string toolName) =>
        string.Equals(toolName, ReadEmailToolName, StringComparison.Ordinal);

    public static bool IsProposeChangeTool(string toolName) =>
        string.Equals(toolName, ProposeChangeToolName, StringComparison.Ordinal);
}
