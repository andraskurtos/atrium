using Atrium.Api.Data.Entities;

namespace Atrium.Api.Auth;

public sealed record AuthStatusResponse(bool Initialized);

public sealed record SetupRequest(
    string Username,
    string Email,
    string DisplayName,
    string Password);

public sealed record LoginRequest(
    string Identifier,
    string Password);

public sealed record RegisterWithInviteRequest(
    string InviteCode,
    string Username,
    string Email,
    string DisplayName,
    string Password);

public sealed record AuthSessionResponse(
    string AccessToken,
    DateTimeOffset ExpiresAt,
    UserDto User,
    PreferencesDto Preferences);

public sealed record RefreshResponse(
    string AccessToken,
    DateTimeOffset ExpiresAt);

public sealed record NativeSessionResponse(
    string AccessToken,
    DateTimeOffset ExpiresAt,
    string RefreshToken,
    DateTimeOffset RefreshTokenExpiresAt,
    UserDto User,
    PreferencesDto Preferences);

public sealed record NativeRefreshRequest(
    string RefreshToken);

public sealed record NativeRefreshResponse(
    string AccessToken,
    DateTimeOffset ExpiresAt,
    string RefreshToken,
    DateTimeOffset RefreshTokenExpiresAt);

public sealed record NativeLogoutRequest(
    string? RefreshToken);

public sealed record UserDto(
    Guid Id,
    string Username,
    string Email,
    string DisplayName,
    string Bio,
    string Timezone,
    string? AvatarDataUrl,
    string Role,
    DateTimeOffset PasswordUpdatedAt,
    DateTimeOffset CreatedAt);

public sealed record PreferencesDto(
    string Theme,
    string WeekStartsOn,
    string TimeFormat,
    bool RequireAgentApproval,
    bool MorningBrief,
    bool EventReminders,
    string? AiInferenceUrl = null,
    string? AiModel = null,
    bool HasAiApiKey = false,
    bool DefaultAllowAgentRead = true,
    bool EnablePushNotifications = false,
    bool NotifyExamRisk = false,
    bool NotifyStudyNext = false,
    bool NotifyEmailDigest = false,
    bool NotifyProposals = false,
    bool NotifyEvents = false,
    bool NotifyDeadlines = false,
    int NotifyIntervalHours = 24,
    string NotifyWindowStart = "08:00",
    string NotifyWindowEnd = "22:00",
    int NotifyExamHorizonDays = 14,
    int NotifyDeadlineHorizonDays = 7);

public sealed record AccountMeResponse(
    UserDto User,
    PreferencesDto Preferences);

public sealed record UpdateProfileRequest(
    string DisplayName,
    string Username,
    string Email,
    string Bio,
    string Timezone,
    string? AvatarDataUrl);

public sealed record UpdatePreferencesRequest(
    string Theme,
    string WeekStartsOn,
    string TimeFormat,
    bool RequireAgentApproval,
    bool MorningBrief,
    bool EventReminders,
    string? AiInferenceUrl = null,
    string? AiModel = null,
    string? AiApiKey = null,
    bool ClearAiApiKey = false,
    bool? DefaultAllowAgentRead = null,
    bool? EnablePushNotifications = null,
    bool? NotifyExamRisk = null,
    bool? NotifyStudyNext = null,
    bool? NotifyEmailDigest = null,
    bool? NotifyProposals = null,
    bool? NotifyEvents = null,
    bool? NotifyDeadlines = null,
    int? NotifyIntervalHours = null,
    string? NotifyWindowStart = null,
    string? NotifyWindowEnd = null,
    int? NotifyExamHorizonDays = null,
    int? NotifyDeadlineHorizonDays = null);

public sealed record ChangePasswordRequest(
    string CurrentPassword,
    string NewPassword);

public sealed record SessionDto(
    Guid Id,
    string Device,
    string Location,
    DateTimeOffset LastActiveAt,
    DateTimeOffset ExpiresAt,
    bool IsCurrent);

public sealed record CreateAgentTokenRequest(
    string Name,
    IReadOnlyList<string> Scopes);

public sealed record AgentTokenDto(
    Guid Id,
    string Name,
    string Prefix,
    IReadOnlyList<string> Scopes,
    DateTimeOffset CreatedAt,
    DateTimeOffset? LastUsedAt);

public sealed record CreateAgentTokenResponse(
    AgentTokenDto Token,
    string Secret);

public sealed record AgentWhoAmIResponse(
    Guid UserId,
    string Username,
    string AuthType,
    IReadOnlyList<string> Scopes);

public sealed record CreateInviteRequest(
    string? Label,
    int? ExpiresInDays);

public sealed record InviteDto(
    Guid Id,
    string CodePrefix,
    string? Label,
    DateTimeOffset CreatedAt,
    DateTimeOffset ExpiresAt,
    DateTimeOffset? UsedAt,
    DateTimeOffset? RevokedAt,
    string Status);

public sealed record CreateInviteResponse(
    InviteDto Invite,
    string Code,
    string InvitePath);

public sealed record HouseholdMemberDto(
    Guid Id,
    string Username,
    string DisplayName,
    string Email,
    string Role,
    bool IsActive,
    DateTimeOffset CreatedAt,
    DateTimeOffset? LastActiveAt,
    int ActiveSessionCount,
    int ActiveTokenCount);

public sealed record UpdateMemberStatusRequest(bool IsActive);

public static class AuthMappings
{
    public static UserDto ToUserDto(User user)
    {
        ArgumentNullException.ThrowIfNull(user);
        return new UserDto(
            user.Id,
            user.Username,
            user.Email,
            user.DisplayName,
            user.Bio,
            user.Timezone,
            user.AvatarDataUrl,
            user.Role,
            user.PasswordUpdatedAt,
            user.CreatedAt);
    }

    public static PreferencesDto ToPreferencesDto(UserPreferences prefs)
    {
        ArgumentNullException.ThrowIfNull(prefs);
        return new PreferencesDto(
            prefs.Theme,
            prefs.WeekStartsOn,
            prefs.TimeFormat,
            prefs.RequireAgentApproval,
            prefs.MorningBrief,
            prefs.EventReminders,
            prefs.AiInferenceUrl,
            prefs.AiModel,
            !string.IsNullOrWhiteSpace(prefs.AiApiKeyEncrypted),
            prefs.DefaultAllowAgentRead,
            prefs.EnablePushNotifications,
            prefs.NotifyExamRisk,
            prefs.NotifyStudyNext,
            prefs.NotifyEmailDigest,
            prefs.NotifyProposals,
            prefs.NotifyEvents,
            prefs.NotifyDeadlines,
            prefs.NotifyIntervalHours,
            FormatNotifyTime(prefs.NotifyWindowStart),
            FormatNotifyTime(prefs.NotifyWindowEnd),
            prefs.NotifyExamHorizonDays,
            prefs.NotifyDeadlineHorizonDays);
    }

    public static string FormatNotifyTime(TimeOnly time) =>
        time.ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture);

    public static InviteDto ToInviteDto(Invite invite, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(invite);
        var status = invite.UsedAt is not null ? "used"
            : invite.RevokedAt is not null ? "revoked"
            : invite.ExpiresAt <= now ? "expired"
            : "pending";

        return new InviteDto(
            invite.Id,
            invite.CodePrefix,
            invite.Label,
            invite.CreatedAt,
            invite.ExpiresAt,
            invite.UsedAt,
            invite.RevokedAt,
            status);
    }

    public static AgentTokenDto ToAgentTokenDto(AgentToken token)
    {
        ArgumentNullException.ThrowIfNull(token);
        var scopes = token.Scopes
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        return new AgentTokenDto(
            token.Id,
            token.Name,
            token.Prefix,
            scopes,
            token.CreatedAt,
            token.LastUsedAt);
    }
}
