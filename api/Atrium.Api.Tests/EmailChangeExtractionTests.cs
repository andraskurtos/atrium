using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Email;
using Atrium.Api.Proposals;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class EmailChangeExtractionTests
{
    private const string StrongPassword = "Atrium-Email-Pass-2026!";
    private const string MailboxSecret = "app-password-super-secret-103";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly DateTimeOffset FixedNow = new(2026, 12, 18, 12, 0, 0, TimeSpan.Zero);

    private sealed class FakeTimeProvider : TimeProvider
    {
        private DateTimeOffset _now;

        public FakeTimeProvider(DateTimeOffset now) => _now = now;

        public override DateTimeOffset GetUtcNow() => _now;

        public void Set(DateTimeOffset now) => _now = now;
    }

    private sealed class FakeOpenAiHandler(Func<HttpRequestMessage, string, int, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        private int _callCount;
        public List<string> RecordedBodies { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = request.Content is not null ? await request.Content.ReadAsStringAsync(ct) : string.Empty;
            RecordedBodies.Add(body);
            var idx = Interlocked.Increment(ref _callCount) - 1;
            return responder(request, body, idx);
        }
    }

    private sealed class FakeExtractionImapConnectionService : IImapConnectionService
    {
        public Dictionary<string, List<ImapRecentMessage>> MessagesByHost { get; } = new(StringComparer.OrdinalIgnoreCase);
        public List<(ImapConnectionSettings Settings, DateTimeOffset SinceUtc, int Limit)> RecentCalls { get; } = [];
        public string? FetchError { get; set; }

        public Task<ImapConnectionTestResult> TestConnectionAsync(
            ImapConnectionSettings settings,
            CancellationToken cancellationToken) =>
            Task.FromResult(new ImapConnectionTestResult(true, null));

        public Task<ImapReadResult<IReadOnlyList<ImapEmailSummary>>> SearchMessagesAsync(
            ImapConnectionSettings settings,
            string? query,
            int limit,
            CancellationToken cancellationToken) =>
            Task.FromResult(new ImapReadResult<IReadOnlyList<ImapEmailSummary>>(true, [], null));

        public Task<ImapReadResult<ImapEmailBody>> ReadMessageAsync(
            ImapConnectionSettings settings,
            string uid,
            CancellationToken cancellationToken) =>
            Task.FromResult(new ImapReadResult<ImapEmailBody>(false, null, "Not used in extraction tests."));

        public Task<ImapReadResult<IReadOnlyList<ImapRecentMessage>>> ReadRecentMessagesAsync(
            ImapConnectionSettings settings,
            DateTimeOffset sinceUtc,
            int limit,
            CancellationToken cancellationToken)
        {
            RecentCalls.Add((settings, sinceUtc, limit));
            if (FetchError is not null)
            {
                return Task.FromResult(new ImapReadResult<IReadOnlyList<ImapRecentMessage>>(false, null, FetchError));
            }

            var messages = MessagesByHost.TryGetValue(settings.Host, out var list)
                ? list
                : [];
            return Task.FromResult(new ImapReadResult<IReadOnlyList<ImapRecentMessage>>(true, messages, null));
        }
    }

    private static HttpResponseMessage JsonChatCompletion(string content) =>
        new(HttpStatusCode.OK)
        {
            Content = new StringContent(
                JsonSerializer.Serialize(new { choices = new[] { new { message = new { content } } } }, JsonOptions),
                Encoding.UTF8,
                "application/json"),
        };

    private static HttpResponseMessage Error(int statusCode) =>
        new((HttpStatusCode)statusCode) { Content = new StringContent("boom", Encoding.UTF8, "text/plain") };

    private static void ConfigureServices(
        IWebHostBuilder builder,
        FakeExtractionImapConnectionService imap,
        FakeOpenAiHandler? handler,
        TimeProvider? timeProvider)
    {
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IImapConnectionService>();
            services.AddSingleton<IImapConnectionService>(imap);
            if (handler is not null)
            {
                services.AddHttpClient(OpenAiChatService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler);
            }

            if (timeProvider is not null)
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton(timeProvider);
            }
        });
    }

    private static async Task<AuthSessionResponse> SetupOwnerAsync(HttpClient client)
    {
        var res = await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", StrongPassword));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var session = await res.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    private static async Task<HttpClient> RegisterMemberAsync(
        WebApplicationFactory<Program> factory,
        HttpClient ownerClient)
    {
        var inviteRes = await ownerClient.PostAsJsonAsync(
            "/api/account/invites",
            new CreateInviteRequest("Partner", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        var memberClient = factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            HandleCookies = false,
        });
        var regRes = await memberClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "maya", "maya@atrium.local", "Maya", StrongPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var session = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        memberClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return memberClient;
    }

    private static async Task<Guid> SeedAiConfigAsync(WebApplicationFactory<Program> factory, Guid userId)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var provider = new AiProvider
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Name = "P",
            BaseUrl = "https://p.example.test/v1",
            CreatedAt = now,
            UpdatedAt = now,
        };
        var pro = new AiModel
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ProviderId = provider.Id,
            ModelId = "pro",
            DisplayName = "Pro",
            CreatedAt = now,
            UpdatedAt = now,
        };
        var mini = new AiModel
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ProviderId = provider.Id,
            ModelId = "mini",
            DisplayName = "Mini",
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.AiProviders.Add(provider);
        db.AiModels.AddRange(pro, mini);
        var prefs = await db.UserPreferences.FirstAsync(p => p.UserId == userId);
        prefs.DefaultAiModelId = pro.Id;
        prefs.DefaultFastModelId = mini.Id;
        await db.SaveChangesAsync();
        return mini.Id;
    }

    private static async Task<EmailMailboxDto> CreateMailboxAsync(
        HttpClient client,
        string label,
        string host,
        bool suggestionsEnabled = true,
        bool summariesEnabled = true)
    {
        var res = await client.PostAsJsonAsync(
            "/api/email/mailboxes",
            new CreateEmailMailboxRequest(
                label,
                host,
                993,
                "student@example.edu",
                MailboxSecret,
                UseSsl: true,
                SummariesEnabled: summariesEnabled,
                SuggestionsEnabled: suggestionsEnabled));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var mailbox = await res.Content.ReadFromJsonAsync<EmailMailboxDto>();
        Assert.NotNull(mailbox);
        return mailbox;
    }

    private static ImapRecentMessage Message(
        string fromName,
        string fromAddress,
        string subject,
        DateTimeOffset receivedAt,
        bool isRead = false,
        string body = "body text") =>
        new(fromName, fromAddress, subject, receivedAt, isRead, body);

    private static UpdateEmailSettingsRequest SettingsRequest(
        bool extractionEnabled = true,
        string extractionFrequency = EmailConstants.FrequencyDaily,
        int extractionIntervalHours = 6,
        string extractionTime = "07:00") =>
        new(
            new EmailScheduleDto(false, EmailConstants.FrequencyDaily, 6, "07:00"),
            new EmailScheduleDto(
                extractionEnabled,
                extractionFrequency,
                extractionIntervalHours,
                extractionTime),
            new EmailImportanceDto(1, ["newsletter", "social", "ad"]));

    private static async Task<(Guid CalendarId, Guid EventId)> SeedCalendarEventAsync(
        WebApplicationFactory<Program> factory,
        Guid userId,
        string title,
        string location = "Room A",
        DateTimeOffset? startAt = null,
        DateTimeOffset? endAt = null)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var start = startAt ?? new DateTimeOffset(2026, 12, 20, 10, 0, 0, TimeSpan.Zero);
        var end = endAt ?? start.AddHours(2);
        var calendar = new UserCalendar
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Name = "Personal",
            Description = "Default",
            Color = "#c25438",
            Timezone = "UTC",
            IsDefault = true,
            IsVisible = true,
            CreatedAt = now,
            UpdatedAt = now,
        };
        var evt = new CalendarEvent
        {
            Id = Guid.NewGuid(),
            CalendarId = calendar.Id,
            UserId = userId,
            Title = title,
            Location = location,
            StartAt = start,
            EndAt = end,
            Timezone = "UTC",
            Status = "confirmed",
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.Calendars.Add(calendar);
        db.CalendarEvents.Add(evt);
        await db.SaveChangesAsync();
        return (calendar.Id, evt.Id);
    }

    private static async Task<Guid> SeedCourseAsync(
        WebApplicationFactory<Program> factory,
        Guid userId,
        string name = "Algorithms",
        string code = "ALG101")
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var course = new UniversityCourse
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Name = name,
            Code = code,
            Semester = "2026 Fall",
            Instructor = "Dr. Old",
            Credits = 3m,
            Color = "#3b6ea5",
            Status = "active",
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.UniversityCourses.Add(course);
        await db.SaveChangesAsync();
        return course.Id;
    }

    private static async Task<(Guid CourseId, Guid ActivityId, Guid ItemId, Guid EventId)> SeedActivityItemAsync(
        WebApplicationFactory<Program> factory,
        Guid userId,
        string courseName = "Algorithms",
        string courseCode = "ALG101",
        string itemTitle = "Midterm",
        string location = "Room A",
        DateTimeOffset? startAt = null,
        DateTimeOffset? endAt = null)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var start = startAt ?? new DateTimeOffset(2026, 12, 20, 10, 0, 0, TimeSpan.Zero);
        var end = endAt ?? start.AddHours(2);
        var course = new UniversityCourse
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Name = courseName,
            Code = courseCode,
            Color = "#3b6ea5",
            Status = "active",
            CreatedAt = now,
            UpdatedAt = now,
        };
        var activity = new UniversityCourseActivity
        {
            Id = Guid.NewGuid(),
            CourseId = course.Id,
            UserId = userId,
            ActivityType = "exam",
            Title = "Exams",
            DefaultLocation = location,
            CreatedAt = now,
            UpdatedAt = now,
        };
        var calendar = new UserCalendar
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Name = "University",
            Description = "University",
            Color = "#3b6ea5",
            Timezone = "UTC",
            IsDefault = false,
            IsVisible = true,
            Module = "university",
            CreatedAt = now,
            UpdatedAt = now,
        };
        var evt = new CalendarEvent
        {
            Id = Guid.NewGuid(),
            CalendarId = calendar.Id,
            UserId = userId,
            Title = $"{courseCode} · {itemTitle}",
            Location = location,
            StartAt = start,
            EndAt = end,
            Timezone = "UTC",
            Status = "confirmed",
            CreatedAt = now,
            UpdatedAt = now,
        };
        var item = new UniversityActivityItem
        {
            Id = Guid.NewGuid(),
            ActivityId = activity.Id,
            CourseId = course.Id,
            UserId = userId,
            CalendarEventId = evt.Id,
            Title = itemTitle,
            AttendanceStatus = "pending",
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.UniversityCourses.Add(course);
        db.UniversityCourseActivities.Add(activity);
        db.Calendars.Add(calendar);
        db.CalendarEvents.Add(evt);
        db.UniversityActivityItems.Add(item);
        await db.SaveChangesAsync();
        return (course.Id, activity.Id, item.Id, evt.Id);
    }

    [Fact]
    public async Task ManualRun_ConfidentMatch_CreatesUpdateProposalWithDbOldValue_AndDoesNotApply()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "proposals": [
                {
                  "targetType": "calendar_event",
                  "action": "update",
                  "courseHint": null,
                  "targetTitleHint": "Algebra Exam",
                  "dateHint": "2026-12-22",
                  "confidence": 0.9,
                  "changes": [
                    { "field": "date", "newValue": "2026-12-22T10:00:00Z" }
                  ],
                  "sourceEmailIndex": 0,
                  "snippet": "The Algebra Exam moved to Dec 22."
                }
              ]
            }
            """));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message(
                "Dr. Ada",
                "ada@uni.edu",
                "Algebra Exam moved",
                new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero),
                body: "The Algebra Exam moved to Dec 22 at 10:00."),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu");
        var (_, eventId) = await SeedCalendarEventAsync(
            factory,
            owner.User.Id,
            "Algebra Exam",
            startAt: new DateTimeOffset(2026, 12, 20, 10, 0, 0, TimeSpan.Zero));

        var res = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var result = await res.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(result);
        Assert.Equal(1, result.MailboxesScanned);
        Assert.Equal(1, result.EmailsScanned);
        Assert.Equal(1, result.ProposalsCreated);
        Assert.Single(result.ProposalIds);
        Assert.Empty(result.Errors);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var proposal = await db.AgentProposals.SingleAsync(p => p.Id == result.ProposalIds[0]);
            Assert.Equal("email", proposal.SourceType);
            Assert.Equal(owner.User.Id, proposal.UserId);
            Assert.Equal("pending", proposal.Status);
            Assert.Equal(ProposalConstants.TargetCalendarEvent, proposal.TargetType);
            Assert.Equal(eventId, proposal.TargetId);
            Assert.Equal("Algebra Exam moved", proposal.SourceSubject);
            Assert.Equal("ada@uni.edu", proposal.SourceSender);
            Assert.Equal("The Algebra Exam moved to Dec 22.", proposal.SourceSnippet);

            var changes = ProposalService.ParseChanges(proposal.ChangesJson);
            var startChange = Assert.Single(changes, c => c.Field == "StartAt");
            Assert.Equal("2026-12-20T10:00:00.0000000+00:00", startChange.OldValue);
            Assert.Equal(
                new DateTimeOffset(2026, 12, 22, 10, 0, 0, TimeSpan.Zero).ToUniversalTime(),
                DateTimeOffset.Parse(startChange.NewValue!, CultureInfo.InvariantCulture));

            // Proposal only; the calendar event is untouched until approval.
            var evt = await db.CalendarEvents.SingleAsync(e => e.Id == eventId);
            Assert.Equal(new DateTimeOffset(2026, 12, 20, 10, 0, 0, TimeSpan.Zero), evt.StartAt);

            var settings = await db.EmailSettings.SingleAsync(s => s.UserId == owner.User.Id);
            Assert.Equal(FixedNow, settings.ExtractionLastRunAt);
            var mailbox = await db.EmailMailboxes.SingleAsync(m => m.UserId == owner.User.Id);
            Assert.Equal(FixedNow, mailbox.LastSyncAt);
        }

        Assert.Single(handler.RecordedBodies);
        Assert.Contains("Algebra Exam", handler.RecordedBodies[0], StringComparison.Ordinal);
        Assert.Contains("Algebra Exam moved", handler.RecordedBodies[0], StringComparison.Ordinal);
        Assert.Contains("\"model\":\"mini\"", handler.RecordedBodies[0], StringComparison.Ordinal);
    }

    [Fact]
    public async Task ManualRun_NoMatch_CreatesCreateProposalWithNullTarget()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "proposals": [
                {
                  "targetType": "calendar_event",
                  "action": "update",
                  "targetTitleHint": "Essay Deadline",
                  "dateHint": "2026-12-30",
                  "confidence": 0.8,
                  "changes": [
                    { "field": "title", "newValue": "Essay Deadline" },
                    { "field": "date", "newValue": "2026-12-30T23:59:00Z" }
                  ],
                  "sourceEmailIndex": 0,
                  "snippet": "Essay due Dec 30."
                }
              ]
            }
            """));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Essay deadline", FixedNow.AddHours(-1)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu");
        await SeedCalendarEventAsync(factory, owner.User.Id, "Algebra Exam");

        var res = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var result = await res.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(result);
        Assert.Equal(1, result.ProposalsCreated);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var proposal = await db.AgentProposals.SingleAsync();
        Assert.Null(proposal.TargetId);
        Assert.Equal(ProposalConstants.TargetCalendarEvent, proposal.TargetType);
        var changes = ProposalService.ParseChanges(proposal.ChangesJson);
        Assert.All(changes, c => Assert.Null(c.OldValue));
        Assert.Contains(changes, c => c.Field == "Title" && c.NewValue == "Essay Deadline");
        Assert.Contains(changes, c => c.Field == "StartAt" &&
            DateTimeOffset.Parse(c.NewValue!, CultureInfo.InvariantCulture) ==
                new DateTimeOffset(2026, 12, 30, 23, 59, 0, TimeSpan.Zero));
    }

    [Fact]
    public async Task ManualRun_AmbiguousMatch_EmitsCreateProposal()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "proposals": [
                {
                  "targetType": "calendar_event",
                  "action": "update",
                  "targetTitleHint": "Algebra Exam",
                  "dateHint": "2026-12-22",
                  "confidence": 0.9,
                  "changes": [
                    { "field": "date", "newValue": "2026-12-22T10:00:00Z" }
                  ],
                  "sourceEmailIndex": 0,
                  "snippet": "Exam moved."
                }
              ]
            }
            """));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Exam moved", FixedNow.AddHours(-2)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu");
        await SeedCalendarEventAsync(factory, owner.User.Id, "Algebra Exam");
        await SeedCalendarEventAsync(factory, owner.User.Id, "Algebra Exam");

        var res = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var result = await res.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(result);
        Assert.Equal(1, result.ProposalsCreated);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var proposal = await db.AgentProposals.SingleAsync();
        Assert.Null(proposal.TargetId);
        Assert.Equal(ProposalConstants.TargetCalendarEvent, proposal.TargetType);
        var changes = ProposalService.ParseChanges(proposal.ChangesJson);
        Assert.Contains(changes, c => c.Field == "StartAt" && c.OldValue is null);
    }

    [Fact]
    public async Task ManualRun_RoomChangeOnActivityItem_MapsLocationAndAppliesToActivityAndEventOnApprove()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "proposals": [
                {
                  "targetType": "activity_item",
                  "action": "update",
                  "courseHint": "ALG101",
                  "targetTitleHint": "Midterm",
                  "dateHint": "2026-12-20",
                  "confidence": 0.95,
                  "changes": [
                    { "field": "room", "newValue": "Room C" }
                  ],
                  "sourceEmailIndex": 0,
                  "snippet": "Midterm moved to Room C."
                }
              ]
            }
            """));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "ALG101 Midterm room change", FixedNow.AddHours(-1)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu");
        var (_, activityId, itemId, eventId) = await SeedActivityItemAsync(factory, owner.User.Id);

        var res = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var result = await res.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(result);
        Assert.Equal(1, result.ProposalsCreated);

        Guid proposalId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var proposal = await db.AgentProposals.SingleAsync();
            proposalId = proposal.Id;
            Assert.Equal(ProposalConstants.TargetActivityItem, proposal.TargetType);
            Assert.Equal(itemId, proposal.TargetId);
            var changes = ProposalService.ParseChanges(proposal.ChangesJson);
            var change = Assert.Single(changes);
            Assert.Equal("Location", change.Field);
            Assert.Equal("Room A", change.OldValue);
            Assert.Equal("Room C", change.NewValue);
        }

        var approveRes = await client.PostAsync($"/api/proposals/{proposalId}/approve", null);
        Assert.Equal(HttpStatusCode.OK, approveRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var activity = await db.UniversityCourseActivities.SingleAsync(a => a.Id == activityId);
            var evt = await db.CalendarEvents.SingleAsync(e => e.Id == eventId);
            Assert.Equal("Room C", activity.DefaultLocation);
            Assert.Equal("Room C", evt.Location);
        }
    }

    [Fact]
    public async Task ManualRun_RespectsSuggestionsTogglePerMailbox()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "proposals": [
                {
                  "targetType": "calendar_event",
                  "action": "update",
                  "targetTitleHint": "Algebra Exam",
                  "dateHint": "2026-12-22",
                  "confidence": 0.9,
                  "changes": [{ "field": "date", "newValue": "2026-12-22T10:00:00Z" }],
                  "sourceEmailIndex": 0,
                  "snippet": "Exam moved."
                }
              ]
            }
            """));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Exam moved", FixedNow.AddHours(-2)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        var mailbox = await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu", suggestionsEnabled: false);
        await SeedCalendarEventAsync(factory, owner.User.Id, "Algebra Exam");

        var disabledRes = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, disabledRes.StatusCode);
        var disabled = await disabledRes.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(disabled);
        Assert.Equal(0, disabled.MailboxesScanned);
        Assert.Equal(0, disabled.ProposalsCreated);
        Assert.Empty(imap.RecentCalls);
        Assert.Empty(handler.RecordedBodies);

        var putRes = await client.PutAsJsonAsync(
            $"/api/email/mailboxes/{mailbox.Id}",
            new UpdateEmailMailboxRequest(
                mailbox.Label,
                mailbox.Host,
                mailbox.Port,
                mailbox.Username,
                Password: null,
                UseSsl: true,
                SummariesEnabled: true,
                SuggestionsEnabled: true));
        Assert.Equal(HttpStatusCode.OK, putRes.StatusCode);

        var enabledRes = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, enabledRes.StatusCode);
        var enabled = await enabledRes.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(enabled);
        Assert.Equal(1, enabled.MailboxesScanned);
        Assert.Equal(1, enabled.ProposalsCreated);
        Assert.Single(imap.RecentCalls);
    }

    [Fact]
    public async Task Settings_ExtractionScheduleRoundTripsAndValidates()
    {
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, new FakeExtractionImapConnectionService(), null, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var defaults = await client.GetFromJsonAsync<EmailSettingsDto>("/api/email/settings");
        Assert.NotNull(defaults);
        Assert.False(defaults.Extraction.Enabled);
        Assert.Equal("daily", defaults.Extraction.Frequency);

        var invalidFrequency = await client.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(extractionFrequency: "weekly"));
        Assert.Equal(HttpStatusCode.BadRequest, invalidFrequency.StatusCode);

        var invalidInterval = await client.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(extractionFrequency: EmailConstants.FrequencyEveryNHours, extractionIntervalHours: 25));
        Assert.Equal(HttpStatusCode.BadRequest, invalidInterval.StatusCode);

        var invalidTime = await client.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(extractionTime: "7:00"));
        Assert.Equal(HttpStatusCode.BadRequest, invalidTime.StatusCode);

        var valid = await client.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(
                extractionEnabled: true,
                extractionFrequency: EmailConstants.FrequencyEveryNHours,
                extractionIntervalHours: 12,
                extractionTime: "21:15"));
        Assert.Equal(HttpStatusCode.OK, valid.StatusCode);
        var saved = await client.GetFromJsonAsync<EmailSettingsDto>("/api/email/settings");
        Assert.NotNull(saved);
        Assert.True(saved.Extraction.Enabled);
        Assert.Equal("every_n_hours", saved.Extraction.Frequency);
        Assert.Equal(12, saved.Extraction.IntervalHours);
        Assert.Equal("21:15", saved.Extraction.Time);
    }

    [Fact]
    public async Task ManualRun_OwnerScoped_MemberIsIsolated_AndPatTokensAreRejected()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "proposals": [
                {
                  "targetType": "calendar_event",
                  "action": "update",
                  "targetTitleHint": "Algebra Exam",
                  "dateHint": "2026-12-22",
                  "confidence": 0.9,
                  "changes": [{ "field": "date", "newValue": "2026-12-22T10:00:00Z" }],
                  "sourceEmailIndex": 0,
                  "snippet": "Exam moved."
                }
              ]
            }
            """));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Exam moved", FixedNow.AddHours(-1)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var ownerClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        await SeedAiConfigAsync(factory, owner.User.Id);
        var mailbox = await CreateMailboxAsync(ownerClient, "Uni Mail", "imap.changes.edu");
        await SeedCalendarEventAsync(factory, owner.User.Id, "Algebra Exam");

        using var memberClient = await RegisterMemberAsync(factory, ownerClient);
        var memberRes = await memberClient.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest(mailbox.Id));
        Assert.Equal(HttpStatusCode.OK, memberRes.StatusCode);
        var memberResult = await memberRes.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(memberResult);
        Assert.Equal(0, memberResult.ProposalsCreated);
        Assert.Equal(0, memberResult.MailboxesScanned);
        Assert.Empty(imap.RecentCalls);

        var ownerRes = await ownerClient.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, ownerRes.StatusCode);
        var ownerResult = await ownerRes.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(ownerResult);
        Assert.Equal(1, ownerResult.ProposalsCreated);

        var memberProposals = await memberClient.GetFromJsonAsync<List<AgentProposalDto>>("/api/proposals?status=all");
        Assert.NotNull(memberProposals);
        Assert.Empty(memberProposals);
        var ownerProposals = await ownerClient.GetFromJsonAsync<List<AgentProposalDto>>("/api/proposals?status=all");
        Assert.NotNull(ownerProposals);
        Assert.Single(ownerProposals);

        var tokenRes = await ownerClient.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Agent", ["calendar:read"]));
        Assert.Equal(HttpStatusCode.Created, tokenRes.StatusCode);
        var token = await tokenRes.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(token);

        using var agentClient = factory.CreateClient();
        agentClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token.Secret);
        var agentRun = await agentClient.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.Unauthorized, agentRun.StatusCode);
        var agentSettings = await agentClient.GetAsync("/api/email/settings");
        Assert.Equal(HttpStatusCode.Unauthorized, agentSettings.StatusCode);

        using var anonymous = factory.CreateClient();
        var anonRun = await anonymous.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.Unauthorized, anonRun.StatusCode);
    }

    [Fact]
    public async Task ManualRun_InvalidModelJsonAndHttpError_DoNotCrashAndEmitNoProposals()
    {
        var handler = new FakeOpenAiHandler((_, _, idx) => idx == 0
            ? JsonChatCompletion("this is not json {")
            : Error(500));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Exam moved", FixedNow.AddHours(-1)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu");
        await SeedCalendarEventAsync(factory, owner.User.Id, "Algebra Exam");

        var badJsonRes = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, badJsonRes.StatusCode);
        var badJson = await badJsonRes.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(badJson);
        Assert.Equal(0, badJson.ProposalsCreated);
        Assert.NotEmpty(badJson.Errors);

        var httpErrorRes = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, httpErrorRes.StatusCode);
        var httpError = await httpErrorRes.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(httpError);
        Assert.Equal(0, httpError.ProposalsCreated);
        Assert.NotEmpty(httpError.Errors);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(0, await db.AgentProposals.CountAsync());
    }

    [Fact]
    public async Task ManualRun_NeverPersistsRawBodyText()
    {
        const string bodyToken = "RAW-BODY-TOKEN-NEVER-STORED-103";
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "proposals": [
                {
                  "targetType": "calendar_event",
                  "action": "update",
                  "targetTitleHint": "Algebra Exam",
                  "dateHint": "2026-12-22",
                  "confidence": 0.9,
                  "changes": [{ "field": "date", "newValue": "2026-12-22T10:00:00Z" }],
                  "sourceEmailIndex": 0,
                  "snippet": "Short metadata snippet."
                }
              ]
            }
            """));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Exam moved", FixedNow.AddHours(-1), body: bodyToken),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu");
        await SeedCalendarEventAsync(factory, owner.User.Id, "Algebra Exam");

        var res = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Contains(bodyToken, handler.RecordedBodies[0], StringComparison.Ordinal);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var proposal = await db.AgentProposals.SingleAsync();
        var serialized = JsonSerializer.Serialize(proposal);
        Assert.DoesNotContain(bodyToken, serialized, StringComparison.Ordinal);
        Assert.Equal("Short metadata snippet.", proposal.SourceSnippet);
    }

    [Fact]
    public async Task ManualRun_IsIdempotent_ForRepeatedRunsOnSameMail()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "proposals": [
                {
                  "targetType": "calendar_event",
                  "action": "update",
                  "targetTitleHint": "Algebra Exam",
                  "dateHint": "2026-12-22",
                  "confidence": 0.9,
                  "changes": [{ "field": "date", "newValue": "2026-12-22T10:00:00Z" }],
                  "sourceEmailIndex": 0,
                  "snippet": "Exam moved."
                }
              ]
            }
            """));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Exam moved", FixedNow),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu");
        await SeedCalendarEventAsync(factory, owner.User.Id, "Algebra Exam");

        var firstRes = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, firstRes.StatusCode);
        var first = await firstRes.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(first);
        Assert.Equal(1, first.ProposalsCreated);

        var secondRes = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, secondRes.StatusCode);
        var second = await secondRes.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(second);
        Assert.Equal(0, second.ProposalsCreated);
        Assert.Equal(1, second.EmailsScanned);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(1, await db.AgentProposals.CountAsync());
    }

    [Fact]
    public async Task ManualRun_MissingAiConfig_Returns400()
    {
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Exam moved", FixedNow.AddHours(-1)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, null, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);
        await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu");

        var res = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        var body = await res.Content.ReadAsStringAsync();
        Assert.Contains("model", body, StringComparison.OrdinalIgnoreCase);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(0, await db.AgentProposals.CountAsync());
    }

    [Fact]
    public async Task ExtractionWorker_IsDisabledUnderTestConfiguration()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""{ "proposals": [] }"""));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Exam moved", FixedNow.AddHours(-1)),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu");

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var settings = EmailSettings.CreateDefault(owner.User.Id, FixedNow);
            settings.ExtractionEnabled = true;
            settings.ExtractionFrequency = EmailConstants.FrequencyEveryNHours;
            settings.ExtractionIntervalHours = 1;
            db.EmailSettings.Add(settings);
            await db.SaveChangesAsync();
        }

        var worker = new EmailChangeExtractionWorker(
            factory.Services.GetRequiredService<IServiceScopeFactory>(),
            factory.Services.GetRequiredService<IConfiguration>(),
            NullLogger<EmailChangeExtractionWorker>.Instance);
        await worker.StartAsync(CancellationToken.None);
        await (worker.ExecuteTask ?? Task.CompletedTask);
        await worker.StopAsync(CancellationToken.None);

        Assert.Empty(imap.RecentCalls);
        Assert.Empty(handler.RecordedBodies);
    }

    [Fact]
    public async Task ExtractionWorker_Tick_RespectsScheduleAndIsIdempotent()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "proposals": [
                {
                  "targetType": "calendar_event",
                  "action": "update",
                  "targetTitleHint": "Algebra Exam",
                  "dateHint": "2026-12-22",
                  "confidence": 0.9,
                  "changes": [{ "field": "date", "newValue": "2026-12-22T10:00:00Z" }],
                  "sourceEmailIndex": 0,
                  "snippet": "Exam moved."
                }
              ]
            }
            """));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message("Dr. Ada", "ada@uni.edu", "Exam moved", FixedNow),
        ];
        var fakeTime = new FakeTimeProvider(FixedNow);
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, fakeTime));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu");
        await SeedCalendarEventAsync(factory, owner.User.Id, "Algebra Exam");

        await client.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(extractionEnabled: true, extractionTime: "07:00"));

        var worker = new EmailChangeExtractionWorker(
            factory.Services.GetRequiredService<IServiceScopeFactory>(),
            factory.Services.GetRequiredService<IConfiguration>(),
            NullLogger<EmailChangeExtractionWorker>.Instance);

        await worker.RunTickAsync(CancellationToken.None);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(1, await db.AgentProposals.CountAsync(p => p.UserId == owner.User.Id));
            var settings = await db.EmailSettings.SingleAsync(s => s.UserId == owner.User.Id);
            Assert.Equal(FixedNow, settings.ExtractionLastRunAt);
        }

        // Same day second tick: already ran today -> no additional LLM call or proposal.
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Single(handler.RecordedBodies);

        await client.PutAsJsonAsync(
            "/api/email/settings",
            SettingsRequest(extractionEnabled: false, extractionFrequency: EmailConstants.FrequencyEveryNHours));
        fakeTime.Set(FixedNow.AddHours(5));
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Single(handler.RecordedBodies);
    }

    [Fact]
    public async Task DigestRun_DoesNotAdvanceLastSyncAt_SoExtractionStillSeesEarlierMail()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "proposals": [
                {
                  "targetType": "calendar_event",
                  "action": "update",
                  "targetTitleHint": "Algebra Exam",
                  "dateHint": "2026-12-22",
                  "changes": [ { "field": "date", "newValue": "2026-12-22T10:00:00Z" } ],
                  "sourceEmailIndex": 0,
                  "snippet": "The Algebra Exam moved to Dec 22."
                }
              ]
            }
            """));
        var imap = new FakeExtractionImapConnectionService();
        imap.MessagesByHost["imap.changes.edu"] =
        [
            Message(
                "Dr. Ada",
                "ada@uni.edu",
                "Algebra Exam moved",
                new DateTimeOffset(2026, 12, 16, 10, 0, 0, TimeSpan.Zero),
                body: "The Algebra Exam moved to Dec 22 at 10:00."),
        ];
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            ConfigureServices(builder, imap, handler, new FakeTimeProvider(FixedNow)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);
        var mailbox = await CreateMailboxAsync(client, "Uni Mail", "imap.changes.edu");
        await SeedCalendarEventAsync(
            factory,
            owner.User.Id,
            "Algebra Exam",
            startAt: new DateTimeOffset(2026, 12, 20, 10, 0, 0, TimeSpan.Zero));

        using (var scope = factory.Services.CreateScope())
        {
            var digestService = scope.ServiceProvider.GetRequiredService<EmailDigestService>();
            var digestOutcome = await digestService.GenerateForDateAsync(
                owner.User.Id,
                new DateOnly(2026, 12, 18),
                EmailConstants.TriggerManual,
                CancellationToken.None);
            Assert.True(digestOutcome.Success);
        }

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var stored = await db.EmailMailboxes.SingleAsync(m => m.Id == mailbox.Id);
            Assert.Null(stored.LastSyncAt);
        }

        var res = await client.PostAsJsonAsync(
            "/api/email/workflows/extraction/run",
            new RunEmailExtractionRequest());
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var result = await res.Content.ReadFromJsonAsync<EmailExtractionRunResponse>();
        Assert.NotNull(result);
        Assert.Equal(1, result.EmailsScanned);
        Assert.Equal(1, result.ProposalsCreated);
        Assert.Equal(2, imap.RecentCalls.Count);
        Assert.Equal(
            FixedNow.AddDays(-EmailExtractionConstants.DefaultInitialSyncDays),
            imap.RecentCalls[1].SinceUtc);
    }

    [Fact]
    public void Matcher_AvoidsExam1Exam10CollisionAndScoresDateNearness()
    {
        Assert.True(EmailExtractionMatcher.TitleSimilarity("Exam 1", "Exam 1") > 0.99);
        Assert.True(EmailExtractionMatcher.TitleSimilarity("Exam 1", "Exam 10") < 0.5);
        Assert.Equal(
            1.0,
            EmailExtractionMatcher.DateNearness(
                new DateTimeOffset(2026, 12, 20, 8, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 12, 20, 18, 0, 0, TimeSpan.Zero),
                TimeZoneInfo.Utc));
        Assert.Equal(
            0.5,
            EmailExtractionMatcher.DateNearness(
                new DateTimeOffset(2026, 12, 20, 8, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 12, 22, 8, 0, 0, TimeSpan.Zero),
                TimeZoneInfo.Utc));
        Assert.Equal(
            0,
            EmailExtractionMatcher.DateNearness(
                new DateTimeOffset(2026, 12, 20, 8, 0, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 12, 25, 8, 0, 0, TimeSpan.Zero),
                TimeZoneInfo.Utc));
    }
}
