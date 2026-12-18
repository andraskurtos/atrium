using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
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

public sealed class NotificationDispatcherTests
{
    private const string OwnerPassword = "Atrium-Push-Owner-2026!";
    // Canonical deep-link mapping: study-next notifications open the Today dashboard.
    private const string StudyNextUrl = "/";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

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

        public Func<PushTarget, PushSendResult> Responder { get; set; } =
            _ => new PushSendResult(PushSendOutcome.Sent);

        public List<PushTarget> SentTo { get; } = [];

        public List<PushPayload> Payloads { get; } = [];

        public Task<PushSendResult> SendAsync(PushTarget target, PushPayload payload, CancellationToken ct = default)
        {
            SentTo.Add(target);
            Payloads.Add(payload);
            return Task.FromResult(Responder(target));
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
        bool studyNext = true,
        int intervalHours = 24,
        string windowStart = "08:00",
        string windowEnd = "22:00")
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
                NotifyStudyNext: studyNext,
                NotifyIntervalHours: intervalHours,
                NotifyWindowStart: windowStart,
                NotifyWindowEnd: windowEnd));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
    }

    private static async Task<PushSubscriptionDto> SubscribeAsync(
        HttpClient client,
        string suffix,
        string label)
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
        var dto = await res.Content.ReadFromJsonAsync<PushSubscriptionDto>(JsonOptions);
        Assert.NotNull(dto);
        return dto;
    }

    private static async Task SeedCourseItemAsync(
        IServiceProvider services,
        Guid userId,
        DateTimeOffset now,
        string title,
        DateTimeOffset? startAt = null,
        bool assessedNotDue = false)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var calendar = await db.Calendars
            .AsNoTracking()
            .FirstAsync(c => c.UserId == userId);

        var courseId = Guid.NewGuid();
        var activityId = Guid.NewGuid();
        var eventId = Guid.NewGuid();
        var itemId = Guid.NewGuid();
        var startsAt = startAt ?? now.AddDays(-2);

        db.UniversityCourses.Add(new UniversityCourse
        {
            Id = courseId,
            UserId = userId,
            Name = "Algorithms",
            Code = "CS201",
            Status = "active",
            CreatedAt = now,
            UpdatedAt = now,
        });
        db.UniversityCourseActivities.Add(new UniversityCourseActivity
        {
            Id = activityId,
            CourseId = courseId,
            UserId = userId,
            ActivityType = "lecture",
            Title = "Lectures",
            CreatedAt = now,
            UpdatedAt = now,
        });
        db.CalendarEvents.Add(new CalendarEvent
        {
            Id = eventId,
            CalendarId = calendar.Id,
            UserId = userId,
            Title = title,
            StartAt = startsAt,
            EndAt = startsAt.AddHours(1),
            CreatedAt = now,
            UpdatedAt = now,
        });
        db.UniversityActivityItems.Add(new UniversityActivityItem
        {
            Id = itemId,
            ActivityId = activityId,
            CourseId = courseId,
            UserId = userId,
            CalendarEventId = eventId,
            Title = title,
            AttendanceStatus = "attended",
            CreatedAt = now,
            UpdatedAt = now,
        });

        if (assessedNotDue)
        {
            db.TopicMasteryStates.Add(new TopicMasteryState
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                TargetKind = "uni_item",
                TargetId = itemId,
                MasteryPercent = 85m,
                AttemptCount = 1,
                LastAssessedAt = now.AddHours(-1),
                NextReviewAt = now.AddDays(3),
                IntervalDays = 3m,
                FsrsState = "review",
                FsrsReps = 1,
                FsrsLastReviewAt = now.AddHours(-1),
                UpdatedAt = now,
            });
        }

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

    private static async Task<List<PushSubscription>> ReadSubscriptionsAsync(
        WebApplicationFactory<Program> factory)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return (await db.PushSubscriptions
                .AsNoTracking()
                .ToListAsync())
            .OrderBy(s => s.CreatedAt)
            .ToList();
    }

    [Fact]
    public async Task StudyNextTick_WithDueItems_PersistsNotificationAndPushesToEveryDevice()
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
        await SubscribeAsync(client, "phone", "Phone");
        await SeedCourseItemAsync(factory.Services, ownerId, now, "Lecture 1");
        await SeedCourseItemAsync(factory.Services, ownerId, now, "Lecture 2");

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var notifications = await ReadNotificationsAsync(factory);
        var notification = Assert.Single(notifications);
        Assert.Equal(ownerId, notification.UserId);
        Assert.Equal(NotificationTriggerTypes.StudyNext, notification.TriggerType);
        Assert.Equal("study_next:queue:2026-05-10T08:00", notification.DedupKey);
        Assert.Equal("Study next", notification.Title);
        Assert.Contains("2", notification.Body, StringComparison.Ordinal);
        Assert.Equal(StudyNextUrl, notification.TargetUrl);
        Assert.Equal(NotificationDeliveryStates.Sent, notification.DeliveryState);
        Assert.Equal(now, notification.CreatedAt);
        Assert.Equal(now, notification.DeliveredAt);

        Assert.Equal(2, fake.SentTo.Count);
        Assert.Equal(
            ["laptop", "phone"],
            fake.SentTo.Select(t => t.Endpoint.Split('/')[^1]).OrderBy(x => x, StringComparer.Ordinal).ToArray());
        Assert.All(fake.Payloads, p =>
        {
            Assert.Equal(notification.Title, p.Title);
            Assert.Equal(notification.Body, p.Body);
            Assert.Equal(StudyNextUrl, p.Url);
            Assert.Equal(notification.DedupKey, p.Tag);
        });
    }

    [Fact]
    public async Task SameScheduleTick_Deduplicates_AndNextTickFiresAgain()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client, intervalHours: 6);
        await SubscribeAsync(client, "device", "Device");
        await SeedCourseItemAsync(factory.Services, ownerId, now, "Lecture 1");

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None); // slot 08:00
        await worker.RunTickAsync(CancellationToken.None); // same slot again
        clock.Advance(TimeSpan.FromMinutes(30)); // 10:30, still 08:00 slot
        await worker.RunTickAsync(CancellationToken.None);

        var afterFirstSlot = await ReadNotificationsAsync(factory);
        var first = Assert.Single(afterFirstSlot);
        Assert.Equal("study_next:queue:2026-05-10T08:00", first.DedupKey);
        Assert.Single(fake.SentTo);

        clock.Set(new DateTimeOffset(2026, 5, 10, 14, 0, 0, TimeSpan.Zero)); // 14:00 slot
        await worker.RunTickAsync(CancellationToken.None);

        var afterSecondSlot = await ReadNotificationsAsync(factory);
        Assert.Equal(2, afterSecondSlot.Count);
        Assert.Contains(afterSecondSlot, n => n.DedupKey == "study_next:queue:2026-05-10T14:00");
        Assert.Equal(2, fake.SentTo.Count);
    }

    [Fact]
    public async Task EmptyQueue_ProducesNoNotificationAndNoPush()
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
        // No courses at all -> empty study-next queue.

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);

        // An assessed item whose next review is still in the future is not due.
        await SeedCourseItemAsync(factory.Services, ownerId, now, "Lecture 1", assessedNotDue: true);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task DisabledMasterOrCategoryPreference_ProducesNoNotificationAndNoPush()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SubscribeAsync(client, "device", "Device");
        await SeedCourseItemAsync(factory.Services, ownerId, now, "Lecture 1");
        var worker = CreateWorker(factory);

        await SetPreferencesAsync(client, enabled: false, studyNext: true);
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Empty(await ReadNotificationsAsync(factory));

        await SetPreferencesAsync(client, enabled: true, studyNext: false);
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);

        await SetPreferencesAsync(client, enabled: true, studyNext: true);
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task NoSubscriptions_ProducesNoNotificationAndNoPush()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SeedCourseItemAsync(factory.Services, ownerId, now, "Lecture 1");

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task UnconfiguredPushSender_SkipsEverything()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender { IsConfigured = false };
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "device", "Device");
        await SeedCourseItemAsync(factory.Services, ownerId, now, "Lecture 1");

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task OutsideWindow_ProducesNothing_AndFiresWhenWindowOpens()
    {
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 10, 23, 0, 0, TimeSpan.Zero));
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "device", "Device");
        await SeedCourseItemAsync(factory.Services, ownerId, clock.GetUtcNow(), "Lecture 1");
        var worker = CreateWorker(factory);

        await worker.RunTickAsync(CancellationToken.None); // 23:00 after window
        Assert.Empty(await ReadNotificationsAsync(factory));

        clock.Set(new DateTimeOffset(2026, 5, 11, 7, 59, 0, TimeSpan.Zero)); // before window
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Empty(await ReadNotificationsAsync(factory));

        clock.Set(new DateTimeOffset(2026, 5, 11, 8, 0, 0, TimeSpan.Zero)); // window start inclusive
        await worker.RunTickAsync(CancellationToken.None);
        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal("study_next:queue:2026-05-11T08:00", notification.DedupKey);
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task DeadSubscription_IsRemoved_WhileLiveDevicesStillReceive()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender
        {
            Responder = target => target.Endpoint.EndsWith("/dead-gone", StringComparison.Ordinal)
                ? new PushSendResult(PushSendOutcome.Gone, 410)
                : new PushSendResult(PushSendOutcome.Sent),
        };
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "alive", "Alive");
        await SubscribeAsync(client, "dead-gone", "Dead");
        await SeedCourseItemAsync(factory.Services, ownerId, now, "Lecture 1");

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal(NotificationDeliveryStates.Sent, notification.DeliveryState);
        Assert.Equal(now, notification.DeliveredAt);

        var remaining = await ReadSubscriptionsAsync(factory);
        var live = Assert.Single(remaining);
        Assert.EndsWith("/alive", live.Endpoint, StringComparison.Ordinal);
        Assert.Equal(2, fake.SentTo.Count);
    }

    [Fact]
    public async Task AllDeadSubscriptions_MarkNotificationFailed_AndRemoveDevices()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender
        {
            Responder = _ => new PushSendResult(PushSendOutcome.NotFound, 404),
        };
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "dead-1", "Dead 1");
        await SeedCourseItemAsync(factory.Services, ownerId, now, "Lecture 1");

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal(NotificationDeliveryStates.Failed, notification.DeliveryState);
        Assert.Null(notification.DeliveredAt);
        Assert.Empty(await ReadSubscriptionsAsync(factory));
    }

    [Fact]
    public async Task UsesUserTimeZone_ToEvaluateWindow()
    {
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 10, 5, 30, 0, TimeSpan.Zero));
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var user = await db.Users.SingleAsync(u => u.Id == ownerId);
            user.Timezone = "Europe/Budapest";
            await db.SaveChangesAsync();
        }

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "device", "Device");
        await SeedCourseItemAsync(factory.Services, ownerId, clock.GetUtcNow(), "Lecture 1");
        var worker = CreateWorker(factory);

        // 05:30Z == 07:30 CEST: before the 08:00 local window.
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Empty(await ReadNotificationsAsync(factory));

        // 06:30Z == 08:30 CEST: inside the window, slot 08:00 local.
        clock.Set(new DateTimeOffset(2026, 5, 10, 6, 30, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);

        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal("study_next:queue:2026-05-10T08:00", notification.DedupKey);
        Assert.Single(fake.SentTo);
    }
}
