using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Notifications;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class DeadlineTriggerTests
{
    private const string OwnerPassword = "Atrium-Push-Owner-2026!";
    private const string DeadlineUrl = "/";

    private sealed class MutableTimeProvider(DateTimeOffset utcNow) : TimeProvider
    {
        private DateTimeOffset _utcNow = utcNow;

        public override DateTimeOffset GetUtcNow() => _utcNow;

        public void Set(DateTimeOffset value) => _utcNow = value;

        public void Advance(TimeSpan delta) => _utcNow = _utcNow.Add(delta);
    }

    private sealed class FakePushSender : IPushSender
    {
        public bool IsConfigured { get; set; } = true;

        public List<PushTarget> SentTo { get; } = [];

        public List<PushPayload> Payloads { get; } = [];

        public Task<PushSendResult> SendAsync(PushTarget target, PushPayload payload, CancellationToken ct = default)
        {
            SentTo.Add(target);
            Payloads.Add(payload);
            return Task.FromResult(new PushSendResult(PushSendOutcome.Sent));
        }
    }

    private static WebApplicationFactory<Program> BuildFactory(
        TestAppFactory baseFactory,
        MutableTimeProvider clock,
        FakePushSender fake)
    {
        return baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(clock);
                services.RemoveAll<IPushSender>();
                services.AddSingleton<IPushSender>(fake);
            });
        });
    }

    private static async Task<Guid> SetupOwnerAsync(HttpClient client)
    {
        var res = await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", OwnerPassword));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var session = await res.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session.User.Id;
    }

    private static async Task SetPreferencesAsync(
        HttpClient client,
        bool enabled = true,
        bool deadlines = true,
        int deadlineHorizonDays = 7,
        int intervalHours = 24)
    {
        var res = await client.PutAsJsonAsync(
            "/api/account/preferences",
            new UpdatePreferencesRequest(
                Theme: "system",
                WeekStartsOn: "monday",
                TimeFormat: "24h",
                RequireAgentApproval: true,
                MorningBrief: true,
                EventReminders: true,
                EnablePushNotifications: enabled,
                NotifyDeadlines: deadlines,
                NotifyDeadlineHorizonDays: deadlineHorizonDays,
                NotifyIntervalHours: intervalHours,
                NotifyWindowStart: "08:00",
                NotifyWindowEnd: "22:00"));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
    }

    private static async Task SubscribeAsync(HttpClient client, string suffix, string label)
    {
        var p256dh = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(65));
        var auth = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(16));
        var res = await client.PostAsJsonAsync(
            "/api/push/subscriptions",
            new SubscribePushRequest(
                $"https://push.example.test/send/{suffix}",
                p256dh,
                auth,
                label));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
    }

    private static async Task<Guid> SeedDeadlineAsync(
        IServiceProvider services,
        Guid userId,
        DateTimeOffset now,
        string title,
        DateTimeOffset? dueAt,
        string courseName = "Operating Systems",
        string? courseCode = "CS301",
        string courseStatus = "active",
        string activityType = "homework_assignment",
        bool isCompleted = false,
        decimal? gradePercent = null,
        bool isAllDay = false)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var calendar = await db.Calendars
            .AsNoTracking()
            .FirstAsync(c => c.UserId == userId);

        var courseId = Guid.NewGuid();
        var activityId = Guid.NewGuid();
        var itemId = Guid.NewGuid();

        db.UniversityCourses.Add(new UniversityCourse
        {
            Id = courseId,
            UserId = userId,
            Name = courseName,
            Code = courseCode,
            Status = courseStatus,
            CreatedAt = now,
            UpdatedAt = now,
        });
        db.UniversityCourseActivities.Add(new UniversityCourseActivity
        {
            Id = activityId,
            CourseId = courseId,
            UserId = userId,
            ActivityType = activityType,
            Title = "Assignments",
            CreatedAt = now,
            UpdatedAt = now,
        });

        Guid? calendarEventId = null;
        if (dueAt is { } due)
        {
            var eventId = Guid.NewGuid();
            calendarEventId = eventId;
            db.CalendarEvents.Add(new CalendarEvent
            {
                Id = eventId,
                CalendarId = calendar.Id,
                UserId = userId,
                Title = title,
                StartAt = due,
                EndAt = due.AddHours(1),
                IsAllDay = isAllDay,
                CreatedAt = now,
                UpdatedAt = now,
            });
        }

        db.UniversityActivityItems.Add(new UniversityActivityItem
        {
            Id = itemId,
            ActivityId = activityId,
            CourseId = courseId,
            UserId = userId,
            CalendarEventId = calendarEventId,
            Title = title,
            AttendanceStatus = "attended",
            IsCompleted = isCompleted,
            GradePercent = gradePercent,
            CreatedAt = now,
            UpdatedAt = now,
        });

        await db.SaveChangesAsync();
        return itemId;
    }

    private static async Task SetUserTimeZoneAsync(IServiceProvider services, Guid userId, string timeZone)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = await db.Users.SingleAsync(u => u.Id == userId);
        user.Timezone = timeZone;
        await db.SaveChangesAsync();
    }

    private static NotificationDispatcher CreateWorker(WebApplicationFactory<Program> factory) =>
        new(
            factory.Services.GetRequiredService<IServiceScopeFactory>(),
            factory.Services.GetRequiredService<IConfiguration>(),
            NullLogger<NotificationDispatcher>.Instance);

    private static async Task<List<Notification>> ReadNotificationsAsync(WebApplicationFactory<Program> factory)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return (await db.Notifications
                .AsNoTracking()
                .ToListAsync())
            .OrderBy(n => n.CreatedAt)
            .ToList();
    }

    [Fact]
    public async Task DeadlineInsideHorizon_NotifiesOncePerTick_AndRepeatsNextTick()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "laptop", "Laptop");
        var itemId = await SeedDeadlineAsync(
            factory.Services,
            ownerId,
            now,
            "HW 1: Threads",
            new DateTimeOffset(2026, 5, 13, 12, 0, 0, TimeSpan.Zero));

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var notifications = await ReadNotificationsAsync(factory);
        var first = Assert.Single(notifications);
        Assert.Equal(ownerId, first.UserId);
        Assert.Equal("deadline", first.TriggerType);
        Assert.Equal($"deadline:{itemId}:2026-05-10T08:00", first.DedupKey);
        Assert.Equal("Deadline", first.Title);
        Assert.Contains("HW 1: Threads", first.Body, StringComparison.Ordinal);
        Assert.Contains("Operating Systems", first.Body, StringComparison.Ordinal);
        Assert.Contains("3 days", first.Body, StringComparison.Ordinal);
        Assert.Equal(DeadlineUrl, first.TargetUrl);
        Assert.Equal(NotificationDeliveryStates.Sent, first.DeliveryState);
        Assert.Single(fake.SentTo);
        Assert.Equal(first.DedupKey, fake.Payloads[0].Tag);

        // Same schedule slot again -> deduplicated.
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Single(fake.SentTo);

        // Next day's schedule tick -> fires again with the new slot key.
        clock.Advance(TimeSpan.FromDays(1));
        await worker.RunTickAsync(CancellationToken.None);

        var afterNextTick = await ReadNotificationsAsync(factory);
        Assert.Equal(2, afterNextTick.Count);
        Assert.Contains(afterNextTick, n => n.DedupKey == $"deadline:{itemId}:2026-05-10T08:00");
        Assert.Contains(afterNextTick, n => n.DedupKey == $"deadline:{itemId}:2026-05-11T08:00");
        Assert.Equal(2, fake.SentTo.Count);
    }

    [Fact]
    public async Task DeadlineOutsideHorizon_IsSilent()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client, deadlineHorizonDays: 7);
        await SubscribeAsync(client, "device", "Device");
        // 8 days out -> outside the 7-day horizon.
        await SeedDeadlineAsync(
            factory.Services,
            ownerId,
            now,
            "HW 2: Locks",
            new DateTimeOffset(2026, 5, 18, 12, 0, 0, TimeSpan.Zero));

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task DeadlineDueToday_NotifiesIncludingDueDate_ThenSilentAfterDueDate()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "device", "Device");
        var itemId = await SeedDeadlineAsync(
            factory.Services,
            ownerId,
            now,
            "HW 3: Due Today",
            new DateTimeOffset(2026, 5, 10, 20, 0, 0, TimeSpan.Zero));

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var first = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal($"deadline:{itemId}:2026-05-10T08:00", first.DedupKey);
        Assert.Contains("due today", first.Body, StringComparison.Ordinal);

        // The day after the due date the deadline is past due -> no new notification.
        clock.Advance(TimeSpan.FromDays(1));
        await worker.RunTickAsync(CancellationToken.None);

        var afterDueDate = await ReadNotificationsAsync(factory);
        Assert.Single(afterDueDate);
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task PastDueDeadline_IsSilent()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "device", "Device");
        await SeedDeadlineAsync(
            factory.Services,
            ownerId,
            now,
            "HW 0: Overdue",
            new DateTimeOffset(2026, 5, 9, 12, 0, 0, TimeSpan.Zero));

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task CompletedGradedUndatedAndInactiveCourseDeadlines_AreExcluded()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "device", "Device");

        var due = new DateTimeOffset(2026, 5, 13, 12, 0, 0, TimeSpan.Zero);
        var validId = await SeedDeadlineAsync(
            factory.Services, ownerId, now, "Valid HW", due, courseName: "Operating Systems");

        // Completed.
        await SeedDeadlineAsync(
            factory.Services, ownerId, now, "Completed HW", due, isCompleted: true);
        // Graded (auto-completed via effective grade).
        await SeedDeadlineAsync(
            factory.Services, ownerId, now, "Graded HW", due, gradePercent: 92m);
        // Undated.
        await SeedDeadlineAsync(
            factory.Services, ownerId, now, "Undated HW", dueAt: null);
        // Inactive course.
        await SeedDeadlineAsync(
            factory.Services, ownerId, now, "Archived HW", due, courseStatus: "archived");
        // Non-deadline activity type.
        await SeedDeadlineAsync(
            factory.Services, ownerId, now, "Lecture 1", due, activityType: "lecture");

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal($"deadline:{validId}:2026-05-10T08:00", notification.DedupKey);
        Assert.Contains("Valid HW", notification.Body, StringComparison.Ordinal);
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task UserTimeZone_DeterminesDueDateAndHorizonBoundary()
    {
        // 2026-05-11 00:30Z == 2026-05-10 20:30 EDT (America/New_York, UTC-4).
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 11, 0, 30, 0, TimeSpan.Zero));
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);
        await SetUserTimeZoneAsync(factory.Services, ownerId, "America/New_York");

        await SetPreferencesAsync(client, deadlineHorizonDays: 1);
        await SubscribeAsync(client, "device", "Device");

        // Due 2026-05-10 19:00 EDT (2026-05-10 23:00Z) -> locally today, even though
        // its UTC date is yesterday relative to the UTC clock.
        var dueTodayId = await SeedDeadlineAsync(
            factory.Services,
            ownerId,
            clock.GetUtcNow(),
            "Due Local Today",
            new DateTimeOffset(2026, 5, 10, 23, 0, 0, TimeSpan.Zero));

        // Due 2026-05-12 09:00 EDT (2026-05-12 13:00Z) -> locally 2 days out, beyond
        // the 1-day horizon, even though its UTC date is only 1 day out.
        await SeedDeadlineAsync(
            factory.Services,
            ownerId,
            clock.GetUtcNow(),
            "Due Local In Two Days",
            new DateTimeOffset(2026, 5, 12, 13, 0, 0, TimeSpan.Zero));

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal($"deadline:{dueTodayId}:2026-05-10T08:00", notification.DedupKey);
        Assert.Contains("Due Local Today", notification.Body, StringComparison.Ordinal);
        Assert.Contains("due today", notification.Body, StringComparison.Ordinal);
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task TwoDeadlinesInSameTick_GetDistinctNonCollapsingTags()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "device", "Device");
        var firstId = await SeedDeadlineAsync(
            factory.Services, ownerId, now, "HW 1", new DateTimeOffset(2026, 5, 13, 12, 0, 0, TimeSpan.Zero));
        var secondId = await SeedDeadlineAsync(
            factory.Services, ownerId, now, "HW 2", new DateTimeOffset(2026, 5, 13, 12, 0, 0, TimeSpan.Zero));

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var notifications = await ReadNotificationsAsync(factory);
        Assert.Equal(2, notifications.Count);
        Assert.Equal(2, fake.Payloads.Count);
        var tags = fake.Payloads.Select(p => p.Tag).ToList();
        Assert.Equal(2, tags.Distinct(StringComparer.Ordinal).Count());
        Assert.Contains($"deadline:{firstId}:2026-05-10T08:00", tags);
        Assert.Contains($"deadline:{secondId}:2026-05-10T08:00", tags);
    }

    [Fact]
    public async Task AllDayDeadline_UsesStoredUtcDateKey_NotShiftedByNegativeOffset()
    {
        // 2026-05-11 00:30Z == 2026-05-10 20:30 EDT (America/New_York, UTC-4), inside the window.
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 11, 0, 30, 0, TimeSpan.Zero));
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);
        await SetUserTimeZoneAsync(factory.Services, ownerId, "America/New_York");

        await SetPreferencesAsync(client, deadlineHorizonDays: 1);
        await SubscribeAsync(client, "device", "Device");

        // All-day deadline for calendar date 2026-05-11 stored as UTC-midnight date key.
        // Converting to EDT would wrongly shift it to May 10 ("due today").
        var itemId = await SeedDeadlineAsync(
            factory.Services,
            ownerId,
            clock.GetUtcNow(),
            "All-Day HW",
            new DateTimeOffset(2026, 5, 11, 0, 0, 0, TimeSpan.Zero),
            isAllDay: true);

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal($"deadline:{itemId}:2026-05-10T08:00", notification.DedupKey);
        Assert.Contains("All-Day HW", notification.Body, StringComparison.Ordinal);
        Assert.Contains("due tomorrow", notification.Body, StringComparison.Ordinal);
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task CategoryToggleOff_IsSilent()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client, deadlines: false);
        await SubscribeAsync(client, "device", "Device");
        await SeedDeadlineAsync(
            factory.Services,
            ownerId,
            now,
            "HW 1: Threads",
            new DateTimeOffset(2026, 5, 13, 12, 0, 0, TimeSpan.Zero));

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);

        await SetPreferencesAsync(client, deadlines: true);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Single(fake.SentTo);
    }
}
