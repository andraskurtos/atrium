using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Proposals;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class AgentProposalsTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private const string MemberPassword = "Atrium-Member-Pass-2026!";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private sealed class FakeOpenAiHandler(Func<HttpRequestMessage, string, int, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        private int callCount;
        public List<string> RecordedBodies { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var body = request.Content is not null
                ? await request.Content.ReadAsStringAsync(cancellationToken)
                : string.Empty;
            RecordedBodies.Add(body);
            var idx = Interlocked.Increment(ref callCount) - 1;
            return responder(request, body, idx);
        }
    }

    private static HttpClient CreateChatClient(TestAppFactory baseFactory, FakeOpenAiHandler handler)
    {
        var configured = baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureServices(services =>
            {
                services.AddHttpClient(OpenAiChatService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler);
            });
        });
        return configured.CreateClient();
    }

    private static HttpResponseMessage SseResponse(params string[] dataLines)
    {
        var sb = new StringBuilder();
        foreach (var line in dataLines)
        {
            sb.Append("data: ").Append(line).Append("\n\n");
        }

        sb.Append("data: [DONE]\n\n");
        return new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(sb.ToString(), Encoding.UTF8, "text/event-stream"),
        };
    }

    private static async Task<AuthSessionResponse> SetupOwnerAsync(HttpClient client)
    {
        var res = await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", OwnerPassword));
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
            new RegisterWithInviteRequest(invite.Code, "maya", "maya@atrium.local", "Maya", MemberPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var session = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        memberClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return memberClient;
    }

    private static async Task ConfigureAiAsync(HttpClient client)
    {
        var providerRes = await client.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("Test", "https://inference.local/v1", "sk-test"));
        Assert.Equal(HttpStatusCode.Created, providerRes.StatusCode);
        var provider = await providerRes.Content.ReadFromJsonAsync<AiProviderDto>();
        Assert.NotNull(provider);

        var modelRes = await client.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(provider.Id, "test-model", "Test Model", SupportsVision: false));
        Assert.Equal(HttpStatusCode.Created, modelRes.StatusCode);
    }

    private static async Task<(Guid CalendarId, Guid EventId)> SeedCalendarEventAsync(
        TestAppFactory factory,
        Guid userId,
        string title = "Original Lecture",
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
        TestAppFactory factory,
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
        TestAppFactory factory,
        Guid userId)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var course = new UniversityCourse
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Name = "Algorithms",
            Code = "ALG101",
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
            ActivityType = "lecture",
            Title = "Lectures",
            DefaultLocation = "Room A",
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
            Title = "ALG101 · Midterm",
            Location = "Room A",
            StartAt = new DateTimeOffset(2026, 12, 20, 10, 0, 0, TimeSpan.Zero),
            EndAt = new DateTimeOffset(2026, 12, 20, 12, 0, 0, TimeSpan.Zero),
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
            Title = "Midterm",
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

    private static async Task<AgentProposalDto> CreateProposalAsync(
        TestAppFactory factory,
        Guid userId,
        string targetType,
        Guid? targetId,
        params ProposalChangeDto[] changes)
    {
        using var scope = factory.Services.CreateScope();
        var service = scope.ServiceProvider.GetRequiredService<ProposalService>();
        return await service.CreateProposalAsync(
            userId,
            new CreateProposalInput("chat", null, null, null, null, targetType, targetId, changes),
            CancellationToken.None);
    }

    private static async Task<AgentProposal> SeedPendingProposalAsync(
        TestAppFactory factory,
        Guid userId,
        string targetType,
        Guid? targetId,
        string changesJson)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var proposal = new AgentProposal
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            SourceType = "chat",
            TargetType = targetType,
            TargetId = targetId,
            ChangesJson = changesJson,
            Status = "pending",
            CreatedAt = DateTimeOffset.UtcNow,
        };
        db.AgentProposals.Add(proposal);
        await db.SaveChangesAsync();
        return proposal;
    }

    private static async Task<Guid> SeedMailboxAsync(
        TestAppFactory factory,
        Guid userId,
        bool suggestionsEnabled)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var mailbox = new EmailMailbox
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Label = suggestionsEnabled ? "Suggestions On" : "Suggestions Off",
            Host = "imap.example.edu",
            Port = 993,
            Username = "student@example.edu",
            PasswordEncrypted = "encrypted",
            UseSsl = true,
            SummariesEnabled = true,
            SuggestionsEnabled = suggestionsEnabled,
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.EmailMailboxes.Add(mailbox);
        await db.SaveChangesAsync();
        return mailbox.Id;
    }

    [Fact]
    public async Task Approve_UpdateCalendarEvent_AppliesExactFieldDiff_AndShowsBeforeAfter()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);
        var userId = session.User.Id;
        var (_, eventId) = await SeedCalendarEventAsync(factory, userId);

        var created = await CreateProposalAsync(
            factory,
            userId,
            ProposalConstants.TargetCalendarEvent,
            eventId,
            new ProposalChangeDto("Title", "Original Lecture", "Renamed Lecture"),
            new ProposalChangeDto("Location", null, "Room 204"),
            new ProposalChangeDto("StartAt", null, "2026-12-21T09:00:00Z"),
            new ProposalChangeDto("EndAt", null, "2026-12-21T11:00:00Z"));

        Assert.Equal("Original Lecture", created.Changes[0].OldValue);
        Assert.Equal("Room A", created.Changes[1].OldValue);
        Assert.Equal("2026-12-20T10:00:00.0000000+00:00", created.Changes[2].OldValue);

        var approveRes = await client.PostAsync($"/api/proposals/{created.Id}/approve", null);
        Assert.Equal(HttpStatusCode.OK, approveRes.StatusCode);
        var approved = await approveRes.Content.ReadFromJsonAsync<AgentProposalDto>();
        Assert.NotNull(approved);
        Assert.Equal("approved", approved.Status);
        Assert.NotNull(approved.ResolvedAt);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var evt = await db.CalendarEvents.SingleAsync(e => e.Id == eventId);
        Assert.Equal("Renamed Lecture", evt.Title);
        Assert.Equal("Room 204", evt.Location);
        Assert.Equal(new DateTimeOffset(2026, 12, 21, 9, 0, 0, TimeSpan.Zero), evt.StartAt);
        var stored = await db.AgentProposals.SingleAsync(p => p.Id == created.Id);
        Assert.Equal("approved", stored.Status);
        Assert.NotNull(stored.ResolvedAt);
    }

    [Fact]
    public async Task Approve_CreateCalendarEvent_WhenTargetIdNull_UsesDefaultCalendar()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);
        var userId = session.User.Id;

        var created = await CreateProposalAsync(
            factory,
            userId,
            ProposalConstants.TargetCalendarEvent,
            null,
            new ProposalChangeDto("Title", null, "New Deadline"),
            new ProposalChangeDto("Location", null, "Room B"),
            new ProposalChangeDto("StartAt", null, "2026-12-22T14:00:00Z"),
            new ProposalChangeDto("EndAt", null, "2026-12-22T15:30:00Z"));

        Assert.All(created.Changes, c => Assert.Null(c.OldValue));
        Assert.Null(created.TargetId);

        var approveRes = await client.PostAsync($"/api/proposals/{created.Id}/approve", null);
        Assert.Equal(HttpStatusCode.OK, approveRes.StatusCode);
        var approved = await approveRes.Content.ReadFromJsonAsync<AgentProposalDto>();
        Assert.NotNull(approved);
        Assert.NotNull(approved.TargetId);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var evt = await db.CalendarEvents.SingleAsync(e => e.Id == approved.TargetId!.Value);
        Assert.Equal("New Deadline", evt.Title);
        Assert.Equal("Room B", evt.Location);
        Assert.Equal(new DateTimeOffset(2026, 12, 22, 14, 0, 0, TimeSpan.Zero), evt.StartAt);
        Assert.Equal(new DateTimeOffset(2026, 12, 22, 15, 30, 0, TimeSpan.Zero), evt.EndAt);
        Assert.Equal(userId, evt.UserId);
        var calendar = await db.Calendars.SingleAsync(c => c.Id == evt.CalendarId);
        Assert.True(calendar.IsDefault);
        Assert.Equal(userId, calendar.UserId);
    }

    [Fact]
    public async Task Approve_CourseUpdate_AppliesCourseFields()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);
        var userId = session.User.Id;
        var courseId = await SeedCourseAsync(factory, userId);

        var created = await CreateProposalAsync(
            factory,
            userId,
            ProposalConstants.TargetCourse,
            courseId,
            new ProposalChangeDto("Name", "Algorithms", "Algorithms II"),
            new ProposalChangeDto("Instructor", null, "Dr. New"),
            new ProposalChangeDto("Credits", "3", "4"),
            new ProposalChangeDto("Status", null, "completed"));

        Assert.Equal("Dr. Old", created.Changes[1].OldValue);
        Assert.Equal("3", created.Changes[2].OldValue);

        var approveRes = await client.PostAsync($"/api/proposals/{created.Id}/approve", null);
        Assert.Equal(HttpStatusCode.OK, approveRes.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var course = await db.UniversityCourses.SingleAsync(c => c.Id == courseId);
        Assert.Equal("Algorithms II", course.Name);
        Assert.Equal("Dr. New", course.Instructor);
        Assert.Equal(4m, course.Credits);
        Assert.Equal("completed", course.Status);
    }

    [Fact]
    public async Task Approve_ActivityItem_RoomMapping_UpdatesActivityDefaultLocationAndLinkedEvent()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);
        var userId = session.User.Id;
        var (_, activityId, itemId, eventId) = await SeedActivityItemAsync(factory, userId);

        var created = await CreateProposalAsync(
            factory,
            userId,
            ProposalConstants.TargetActivityItem,
            itemId,
            new ProposalChangeDto("Room", "Room A", "Room C"),
            new ProposalChangeDto("Title", null, "Midterm (Moved)"),
            new ProposalChangeDto("StartAt", null, "2026-12-20T10:30:00Z"));

        Assert.Equal("Location", created.Changes[0].Field);
        Assert.Equal("Room A", created.Changes[0].OldValue);

        var approveRes = await client.PostAsync($"/api/proposals/{created.Id}/approve", null);
        Assert.Equal(HttpStatusCode.OK, approveRes.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var activity = await db.UniversityCourseActivities.SingleAsync(a => a.Id == activityId);
        var item = await db.UniversityActivityItems.SingleAsync(i => i.Id == itemId);
        var evt = await db.CalendarEvents.SingleAsync(e => e.Id == eventId);
        Assert.Equal("Room C", activity.DefaultLocation);
        Assert.Equal("Room C", evt.Location);
        Assert.Equal("Midterm (Moved)", item.Title);
        Assert.Equal(new DateTimeOffset(2026, 12, 20, 10, 30, 0, TimeSpan.Zero), evt.StartAt);
    }

    [Fact]
    public async Task Approve_ActivityItemCreate_CreatesItemAndLinkedEvent()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);
        var userId = session.User.Id;
        var (courseId, activityId, _, _) = await SeedActivityItemAsync(factory, userId);

        var created = await CreateProposalAsync(
            factory,
            userId,
            ProposalConstants.TargetActivityItem,
            null,
            new ProposalChangeDto("ActivityId", null, activityId.ToString()),
            new ProposalChangeDto("Title", null, "Quiz 1"),
            new ProposalChangeDto("StartAt", null, "2026-12-23T09:00:00Z"),
            new ProposalChangeDto("EndAt", null, "2026-12-23T10:00:00Z"),
            new ProposalChangeDto("Location", null, "Room D"));

        var approveRes = await client.PostAsync($"/api/proposals/{created.Id}/approve", null);
        Assert.Equal(HttpStatusCode.OK, approveRes.StatusCode);
        var approved = await approveRes.Content.ReadFromJsonAsync<AgentProposalDto>();
        Assert.NotNull(approved);
        Assert.NotNull(approved.TargetId);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var item = await db.UniversityActivityItems.SingleAsync(i => i.Id == approved.TargetId!.Value);
        Assert.Equal("Quiz 1", item.Title);
        Assert.Equal(activityId, item.ActivityId);
        Assert.Equal(courseId, item.CourseId);
        Assert.NotNull(item.CalendarEventId);
        var evt = await db.CalendarEvents.SingleAsync(e => e.Id == item.CalendarEventId!.Value);
        Assert.Equal("Room D", evt.Location);
        Assert.Equal(new DateTimeOffset(2026, 12, 23, 9, 0, 0, TimeSpan.Zero), evt.StartAt);
    }

    [Fact]
    public async Task Reject_DiscardsProposal_AndResolvedProposalsCannotBeReResolved()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);
        var userId = session.User.Id;
        var (_, eventId) = await SeedCalendarEventAsync(factory, userId);

        var rejectMe = await CreateProposalAsync(
            factory,
            userId,
            ProposalConstants.TargetCalendarEvent,
            eventId,
            new ProposalChangeDto("Location", null, "Room Z"));

        var rejectRes = await client.PostAsync($"/api/proposals/{rejectMe.Id}/reject", null);
        Assert.Equal(HttpStatusCode.OK, rejectRes.StatusCode);
        var rejected = await rejectRes.Content.ReadFromJsonAsync<AgentProposalDto>();
        Assert.NotNull(rejected);
        Assert.Equal("rejected", rejected.Status);
        Assert.NotNull(rejected.ResolvedAt);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var evt = await db.CalendarEvents.SingleAsync(e => e.Id == eventId);
            Assert.Equal("Room A", evt.Location);
        }

        var approveRejected = await client.PostAsync($"/api/proposals/{rejectMe.Id}/approve", null);
        Assert.Equal(HttpStatusCode.Conflict, approveRejected.StatusCode);
        var rejectAgain = await client.PostAsync($"/api/proposals/{rejectMe.Id}/reject", null);
        Assert.Equal(HttpStatusCode.Conflict, rejectAgain.StatusCode);

        var approveMe = await CreateProposalAsync(
            factory,
            userId,
            ProposalConstants.TargetCalendarEvent,
            eventId,
            new ProposalChangeDto("Title", null, "Approved Title"));
        var approveRes = await client.PostAsync($"/api/proposals/{approveMe.Id}/approve", null);
        Assert.Equal(HttpStatusCode.OK, approveRes.StatusCode);
        var approveAgain = await client.PostAsync($"/api/proposals/{approveMe.Id}/approve", null);
        Assert.Equal(HttpStatusCode.Conflict, approveAgain.StatusCode);
        var rejectApproved = await client.PostAsync($"/api/proposals/{approveMe.Id}/reject", null);
        Assert.Equal(HttpStatusCode.Conflict, rejectApproved.StatusCode);
    }

    [Fact]
    public async Task CrossUser_ListAndResolve_AreScopedToOwner()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        var session = await SetupOwnerAsync(ownerClient);
        var userId = session.User.Id;
        using var memberClient = await RegisterMemberAsync(factory, ownerClient);
        var (_, eventId) = await SeedCalendarEventAsync(factory, userId);

        var created = await CreateProposalAsync(
            factory,
            userId,
            ProposalConstants.TargetCalendarEvent,
            eventId,
            new ProposalChangeDto("Title", null, "Owner Only"));

        var memberList = await memberClient.GetFromJsonAsync<List<AgentProposalDto>>("/api/proposals");
        Assert.NotNull(memberList);
        Assert.Empty(memberList);

        var memberApprove = await memberClient.PostAsync($"/api/proposals/{created.Id}/approve", null);
        Assert.Equal(HttpStatusCode.NotFound, memberApprove.StatusCode);
        var memberReject = await memberClient.PostAsync($"/api/proposals/{created.Id}/reject", null);
        Assert.Equal(HttpStatusCode.NotFound, memberReject.StatusCode);

        var ownerList = await ownerClient.GetFromJsonAsync<List<AgentProposalDto>>("/api/proposals?status=pending");
        Assert.NotNull(ownerList);
        Assert.Single(ownerList);
        Assert.Equal(created.Id, ownerList[0].Id);
    }

    [Fact]
    public async Task Approve_UnknownField_ReturnsBadRequest_AndProposalStaysPending()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);
        var userId = session.User.Id;
        var (_, eventId) = await SeedCalendarEventAsync(factory, userId);

        var proposal = await SeedPendingProposalAsync(
            factory,
            userId,
            ProposalConstants.TargetCalendarEvent,
            eventId,
            """[{"field":"Bogus","oldValue":null,"newValue":"x"}]""");

        var res = await client.PostAsync($"/api/proposals/{proposal.Id}/approve", null);
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var stored = await db.AgentProposals.SingleAsync(p => p.Id == proposal.Id);
        Assert.Equal("pending", stored.Status);
        var evt = await db.CalendarEvents.SingleAsync(e => e.Id == eventId);
        Assert.Equal("Original Lecture", evt.Title);
    }

    [Fact]
    public async Task CreateProposal_RejectsMismatchedOldValue_AndFillsMissingOldValue()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);
        var userId = session.User.Id;
        var (_, eventId) = await SeedCalendarEventAsync(factory, userId);

        using var scope = factory.Services.CreateScope();
        var service = scope.ServiceProvider.GetRequiredService<ProposalService>();

        await Assert.ThrowsAsync<ProposalValidationException>(() =>
            service.CreateProposalAsync(
                userId,
                new CreateProposalInput(
                    "chat",
                    null,
                    null,
                    null,
                    null,
                    ProposalConstants.TargetCalendarEvent,
                    eventId,
                    [new ProposalChangeDto("Title", "Wrong Current", "New Title")]),
                CancellationToken.None));

        var dto = await service.CreateProposalAsync(
            userId,
            new CreateProposalInput(
                "email",
                null,
                "advisor@example.edu",
                "Room change",
                "We moved to room C",
                ProposalConstants.TargetCalendarEvent,
                eventId,
                [new ProposalChangeDto("Location", null, "Room C")]),
            CancellationToken.None);

        Assert.Equal("Room A", dto.Changes[0].OldValue);
        Assert.Equal("email", dto.SourceType);
        Assert.Equal("advisor@example.edu", dto.SourceSender);
    }

    [Fact]
    public async Task ChatProposeTool_IsDisabledByDefault_RefusesAndCreatesNothing()
    {
        var handler = new FakeOpenAiHandler((_, body, idx) =>
        {
            if (idx == 0)
            {
                using var doc = JsonDocument.Parse(body);
                var toolNames = doc.RootElement.GetProperty("tools")
                    .EnumerateArray()
                    .Select(t => t.GetProperty("function").GetProperty("name").GetString())
                    .ToHashSet(StringComparer.Ordinal);
                Assert.DoesNotContain("propose_change", toolNames);

                var args = JsonSerializer.Serialize(new
                {
                    targetType = "calendar_event",
                    changes = new[] { new { field = "Title", newValue = "Should Not Apply" } },
                });
                var toolCall = JsonSerializer.Serialize(new
                {
                    choices = new[]
                    {
                        new
                        {
                            delta = new
                            {
                                tool_calls = new[]
                                {
                                    new
                                    {
                                        index = 0,
                                        id = "call_prop_off",
                                        type = "function",
                                        function = new { name = "propose_change", arguments = args },
                                    },
                                },
                            },
                        },
                    },
                });
                return SseResponse(toolCall);
            }

            Assert.Contains("Suggestions are disabled for this chat.", body, StringComparison.Ordinal);
            return SseResponse(JsonSerializer.Serialize(new
            {
                choices = new[] { new { delta = new { content = "Suggestions are off." } } },
            }));
        });

        using var baseFactory = new TestAppFactory();
        using var client = CreateChatClient(baseFactory, handler);
        await SetupOwnerAsync(client);
        await ConfigureAiAsync(client);

        var res = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "Move my lecture")]));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var sse = await res.Content.ReadAsStringAsync();
        Assert.Contains("Suggestions are off.", sse, StringComparison.Ordinal);

        using var scope = baseFactory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Empty(await db.AgentProposals.ToListAsync());
    }

    [Fact]
    public async Task ChatProposeTool_WhenAllowed_CreatesPendingProposal_AndDoesNotAutoApply()
    {
        Guid eventId = Guid.Empty;
        var handler = new FakeOpenAiHandler((_, body, idx) =>
        {
            if (idx == 0)
            {
                using var doc = JsonDocument.Parse(body);
                var toolNames = doc.RootElement.GetProperty("tools")
                    .EnumerateArray()
                    .Select(t => t.GetProperty("function").GetProperty("name").GetString())
                    .ToHashSet(StringComparer.Ordinal);
                Assert.Contains("propose_change", toolNames);
                Assert.Contains("EMAIL SUGGESTIONS", body, StringComparison.Ordinal);

                var args = JsonSerializer.Serialize(new
                {
                    targetType = "calendar_event",
                    targetId = eventId,
                    changes = new[] { new { field = "Title", newValue = "Proposed Lecture" } },
                    source = new { sender = "prof@example.edu", subject = "Room update", snippet = "Moved" },
                });
                var toolCall = JsonSerializer.Serialize(new
                {
                    choices = new[]
                    {
                        new
                        {
                            delta = new
                            {
                                tool_calls = new[]
                                {
                                    new
                                    {
                                        index = 0,
                                        id = "call_prop_on",
                                        type = "function",
                                        function = new { name = "propose_change", arguments = args },
                                    },
                                },
                            },
                        },
                    },
                });
                return SseResponse(toolCall);
            }

            return SseResponse(JsonSerializer.Serialize(new
            {
                choices = new[] { new { delta = new { content = "Proposal recorded." } } },
            }));
        });

        using var baseFactory = new TestAppFactory();
        using var client = CreateChatClient(baseFactory, handler);
        var session = await SetupOwnerAsync(client);
        eventId = (await SeedCalendarEventAsync(baseFactory, session.User.Id)).EventId;
        await ConfigureAiAsync(client);

        var res = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest(
                [new ChatMessageInput("user", "The lecture moved")],
                AllowEmailSuggestions: true));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var sse = await res.Content.ReadAsStringAsync();
        Assert.Contains("Proposal recorded.", sse, StringComparison.Ordinal);

        using (var scope = baseFactory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var proposals = await db.AgentProposals.ToListAsync();
            Assert.Single(proposals);
            var proposal = proposals[0];
            Assert.Equal("pending", proposal.Status);
            Assert.Equal("chat", proposal.SourceType);
            Assert.Equal("prof@example.edu", proposal.SourceSender);
            var changes = ProposalService.ParseChanges(proposal.ChangesJson);
            Assert.Single(changes);
            Assert.Equal("Original Lecture", changes[0].OldValue);
            Assert.Equal("Proposed Lecture", changes[0].NewValue);

            var evt = await db.CalendarEvents.SingleAsync(e => e.Id == eventId);
            Assert.Equal("Original Lecture", evt.Title);
        }

        var list = await client.GetFromJsonAsync<List<AgentProposalDto>>("/api/proposals?status=pending");
        Assert.NotNull(list);
        Assert.Single(list);
        var approveRes = await client.PostAsync($"/api/proposals/{list[0].Id}/approve", null);
        Assert.Equal(HttpStatusCode.OK, approveRes.StatusCode);
        using (var scope = baseFactory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var evt = await db.CalendarEvents.SingleAsync(e => e.Id == eventId);
            Assert.Equal("Proposed Lecture", evt.Title);
        }
    }

    [Fact]
    public async Task CreateProposal_RequiresOwnedSuggestionsEnabledSourceMailbox()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var session = await SetupOwnerAsync(client);
        var userId = session.User.Id;
        var (_, eventId) = await SeedCalendarEventAsync(factory, userId);

        using var memberClient = await RegisterMemberAsync(factory, client);
        Guid memberId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            memberId = await db.Users
                .Where(u => u.Id != userId)
                .Select(u => u.Id)
                .SingleAsync();
        }

        var ownerDisabled = await SeedMailboxAsync(factory, userId, suggestionsEnabled: false);
        var memberEnabled = await SeedMailboxAsync(factory, memberId, suggestionsEnabled: true);
        var ownerEnabled = await SeedMailboxAsync(factory, userId, suggestionsEnabled: true);

        CreateProposalInput Input(Guid mailboxId) => new(
            "email",
            mailboxId,
            "advisor@example.edu",
            "Room change",
            "We moved to room C",
            ProposalConstants.TargetCalendarEvent,
            eventId,
            [new ProposalChangeDto("Location", null, "Room C")]);

        using var proposalScope = factory.Services.CreateScope();
        var service = proposalScope.ServiceProvider.GetRequiredService<ProposalService>();

        await Assert.ThrowsAsync<ProposalValidationException>(() =>
            service.CreateProposalAsync(userId, Input(ownerDisabled), CancellationToken.None));
        await Assert.ThrowsAsync<ProposalValidationException>(() =>
            service.CreateProposalAsync(userId, Input(memberEnabled), CancellationToken.None));

        var created = await service.CreateProposalAsync(userId, Input(ownerEnabled), CancellationToken.None);
        Assert.Equal(ownerEnabled, created.SourceMailboxId);
    }

    [Fact]
    public async Task ChatFallbackRagPrompt_IncludesEmailSuggestions_WhenEnabled()
    {
        var handler = new FakeOpenAiHandler((_, _, idx) => idx == 0
            ? new HttpResponseMessage(HttpStatusCode.BadRequest)
            {
                Content = new StringContent("tools unsupported", Encoding.UTF8, "text/plain"),
            }
            : SseResponse(JsonSerializer.Serialize(new
            {
                choices = new[] { new { delta = new { content = "Fallback answer." } } },
            })));

        using var baseFactory = new TestAppFactory();
        using var client = CreateChatClient(baseFactory, handler);
        await SetupOwnerAsync(client);
        await ConfigureAiAsync(client);

        var res = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest(
                [new ChatMessageInput("user", "Move my lecture")],
                AllowEmailSuggestions: true));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var sse = await res.Content.ReadAsStringAsync();
        Assert.Contains("Fallback answer.", sse, StringComparison.Ordinal);
        Assert.True(handler.RecordedBodies.Count >= 2);
        Assert.Contains("EMAIL SUGGESTIONS", handler.RecordedBodies[1], StringComparison.Ordinal);
        Assert.Contains("propose_change", handler.RecordedBodies[1], StringComparison.Ordinal);
    }
}
