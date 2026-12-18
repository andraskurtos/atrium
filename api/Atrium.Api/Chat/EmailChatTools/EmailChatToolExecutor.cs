using System.Text.Json;
using Atrium.Api.Email;
using Atrium.Api.Proposals;

namespace Atrium.Api.Chat;

/// <summary>
/// Executes the email-related chat tools against owner-scoped domain services.
/// <c>read_email</c> is read-only IMAP access; <c>propose_change</c> creates a
/// pending proposal through the single <see cref="ProposalService"/> write path.
/// </summary>
public sealed class EmailChatToolExecutor(
    EmailReadService emailReadService,
    ProposalService proposalService)
{
    public async Task<string> RunReadEmailAsync(
        Guid userId,
        JsonElement root,
        CancellationToken ct)
    {
        var query = GetOptionalString(root, "query");
        var uid = GetOptionalString(root, "uid");
        var limit = GetOptionalInt(root, "limit", EmailReadService.DefaultSearchResults);

        Guid? mailboxId = null;
        var rawMailboxId = GetOptionalString(root, "mailboxId");
        if (!string.IsNullOrWhiteSpace(rawMailboxId))
        {
            if (!Guid.TryParse(rawMailboxId, out var parsed))
            {
                return JsonSerializer.Serialize(new { error = "mailboxId must be a mailbox GUID." }, OpenAiChatService.JsonOptions);
            }

            mailboxId = parsed;
        }

        var outcome = await emailReadService.ReadAsync(userId, query, mailboxId, uid, limit, ct);
        if (!outcome.Success || outcome.Data is null)
        {
            return JsonSerializer.Serialize(new { error = outcome.Error ?? "Could not read email." }, OpenAiChatService.JsonOptions);
        }

        return JsonSerializer.Serialize(outcome.Data, outcome.Data.GetType(), OpenAiChatService.JsonOptions);
    }

    public async Task<string> RunProposeChangeAsync(Guid userId, JsonElement root, CancellationToken ct)
    {
        var targetType = GetOptionalScalarString(root, "targetType") ?? string.Empty;
        Guid? targetId = null;
        var targetIdRaw = GetOptionalScalarString(root, "targetId");
        if (!string.IsNullOrWhiteSpace(targetIdRaw))
        {
            if (!Guid.TryParse(targetIdRaw.Trim(), out var parsedTargetId))
            {
                return JsonSerializer.Serialize(new { error = "targetId must be a GUID." }, OpenAiChatService.JsonOptions);
            }

            targetId = parsedTargetId;
        }

        if (!root.TryGetProperty("changes", out var changesEl) || changesEl.ValueKind != JsonValueKind.Array)
        {
            return JsonSerializer.Serialize(new { error = "changes must be an array of { field, oldValue, newValue }." }, OpenAiChatService.JsonOptions);
        }

        var changes = new List<ProposalChangeDto>();
        foreach (var item in changesEl.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
            {
                return JsonSerializer.Serialize(new { error = "Each change must be an object." }, OpenAiChatService.JsonOptions);
            }

            var field = GetOptionalScalarString(item, "field");
            if (string.IsNullOrWhiteSpace(field))
            {
                return JsonSerializer.Serialize(new { error = "Each change requires a field name." }, OpenAiChatService.JsonOptions);
            }

            changes.Add(new ProposalChangeDto(
                field,
                GetOptionalScalarString(item, "oldValue"),
                GetOptionalScalarString(item, "newValue")));
        }

        if (changes.Count == 0)
        {
            return JsonSerializer.Serialize(new { error = "At least one change is required." }, OpenAiChatService.JsonOptions);
        }

        string? sourceSender = null;
        string? sourceSubject = null;
        string? sourceSnippet = null;
        Guid? sourceMailboxId = null;
        if (root.TryGetProperty("source", out var sourceEl) && sourceEl.ValueKind == JsonValueKind.Object)
        {
            sourceSender = GetOptionalScalarString(sourceEl, "sender");
            sourceSubject = GetOptionalScalarString(sourceEl, "subject");
            sourceSnippet = GetOptionalScalarString(sourceEl, "snippet");
            var mailboxRaw = GetOptionalScalarString(sourceEl, "mailboxId");
            if (!string.IsNullOrWhiteSpace(mailboxRaw))
            {
                if (!Guid.TryParse(mailboxRaw.Trim(), out var parsedMailboxId))
                {
                    return JsonSerializer.Serialize(new { error = "source.mailboxId must be a GUID." }, OpenAiChatService.JsonOptions);
                }

                sourceMailboxId = parsedMailboxId;
            }
        }

        var sourceType = GetOptionalScalarString(root, "sourceType")
            ?? (sourceMailboxId.HasValue ? ProposalConstants.SourceEmail : ProposalConstants.SourceChat);

        try
        {
            var proposal = await proposalService.CreateProposalAsync(
                userId,
                new CreateProposalInput(
                    sourceType,
                    sourceMailboxId,
                    sourceSender,
                    sourceSubject,
                    sourceSnippet,
                    targetType,
                    targetId,
                    changes),
                ct);
            return JsonSerializer.Serialize(new { ok = true, proposal }, OpenAiChatService.JsonOptions);
        }
        catch (ProposalValidationException ex)
        {
            return JsonSerializer.Serialize(new { error = ex.Message }, OpenAiChatService.JsonOptions);
        }
    }

    private static string? GetOptionalScalarString(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var el))
        {
            return null;
        }

        return el.ValueKind switch
        {
            JsonValueKind.String => el.GetString(),
            JsonValueKind.Number => el.GetRawText(),
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => null,
        };
    }

    private static string? GetOptionalString(JsonElement root, string name) =>
        root.TryGetProperty(name, out var el) && el.ValueKind == JsonValueKind.String ? el.GetString() : null;

    private static int GetOptionalInt(JsonElement root, string name, int fallback) =>
        root.TryGetProperty(name, out var el) && el.TryGetInt32(out var v) ? v : fallback;
}
