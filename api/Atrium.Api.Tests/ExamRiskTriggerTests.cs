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

public sealed class ExamRiskTriggerTests
{
    private const string OwnerPassword = "Atrium-Exam-Risk-2026!";
    private const string ExamRiskUrl = "/#university";
    private const string ExamRiskTriggerType = "exam_risk";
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
        bool examRisk = true,
        int intervalHours = 24,
        string windowStart = "08:00",
        string windowEnd = "22:00",
        int examHorizonDays = 14)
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
                NotifyExamRisk: examRisk,
                NotifyStudyNext: false,
                NotifyIntervalHours: intervalHours,
                NotifyWindowStart: windowStart,
                NotifyWindowEnd: windowEnd,
                NotifyExamHorizonDays: examHorizonDays));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
    }

    private static async Task SubscribeAsync(HttpClient client)
    {
        var p256dh = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(65));
        var auth = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(16));
        var res = await client.PostAsJsonAsync(
            "/api/push/subscriptions",
            new SubscribePushRequest(
                "https://push.example.test/send/device",
                p256dh,
                auth,
                "Device"));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
    }

    private sealed record SeededExam(Guid ExamItemId, Guid LectureItemId);

    private static async Task<SeededExam> SeedExamAsync(
        IServiceProvider services,
        Guid userId,
        DateTimeOffset now,
        DateTimeOffset examAt,
        double lectureStability = 1.0,
        int? examTargetMasteryPercent = null,
        string? examScopeItemIdsJson = null,
        string title = "Midterm 1")
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var calendar = await db.Calendars
            .AsNoTracking()
            .FirstAsync(c => c.UserId == userId);

        var courseId = Guid.NewGuid();
        var lectureActivityId = Guid.NewGuid();
        var examActivityId = Guid.NewGuid();
        var lectureEventId = Guid.NewGuid();
        var examEventId = Guid.NewGuid();
        var lectureItemId = Guid.NewGuid();
        var examItemId = Guid.NewGuid();
        var lectureStart = now.AddDays(-2);

        db.UniversityCourses.Add(new UniversityCourse
        {
            Id = courseId,
            UserId = userId,
            Name = "Algorithms",
            Code = "ALG-201",
            Status = "active",
            TargetMasteryPercent = 80,
            CreatedAt = now,
            UpdatedAt = now,
        });
        db.UniversityCourseActivities.AddRange(
            new UniversityCourseActivity
            {
                Id = lectureActivityId,
                CourseId = courseId,
                UserId = userId,
                ActivityType = "lecture",
                Title = "Lectures",
                CreatedAt = now,
                UpdatedAt = now,
            },
            new UniversityCourseActivity
            {
                Id = examActivityId,
                CourseId = courseId,
                UserId = userId,
                ActivityType = "midterm",
                Title = title,
                CreatedAt = now,
                UpdatedAt = now,
            });
        db.CalendarEvents.AddRange(
            new CalendarEvent
            {
                Id = lectureEventId,
                CalendarId = calendar.Id,
                UserId = userId,
                Title = "Lecture 1",
                StartAt = lectureStart,
                EndAt = lectureStart.AddHours(1),
                CreatedAt = now,
                UpdatedAt = now,
            },
            new CalendarEvent
            {
                Id = examEventId,
                CalendarId = calendar.Id,
                UserId = userId,
                Title = title,
                StartAt = examAt,
                EndAt = examAt.AddHours(1),
                CreatedAt = now,
                UpdatedAt = now,
            });
        db.UniversityActivityItems.AddRange(
            new UniversityActivityItem
            {
                Id = lectureItemId,
                ActivityId = lectureActivityId,
                CourseId = courseId,
                UserId = userId,
                CalendarEventId = lectureEventId,
                Title = "Lecture 1",
                AttendanceStatus = "attended",
                CreatedAt = now,
                UpdatedAt = now,
            },
            new UniversityActivityItem
            {
                Id = examItemId,
                ActivityId = examActivityId,
                CourseId = courseId,
                UserId = userId,
                CalendarEventId = examEventId,
                Title = title,
                AttendanceStatus = "pending",
                ExamTargetMasteryPercent = examTargetMasteryPercent,
                ExamScopeItemIdsJson = examScopeItemIdsJson,
                CreatedAt = now,
                UpdatedAt = now,
            });

        // Stability 1 day reviewed now projects to ~55% on an exam 10 days out (< 80% target).
        db.TopicMasteryStates.Add(new TopicMasteryState
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            TargetKind = "uni_item",
            TargetId = lectureItemId,
            MasteryPercent = 50m,
            AttemptCount = 1,
            LastAssessedAt = now,
            NextReviewAt = now.AddDays(3),
            IntervalDays = 3m,
            FsrsStability = lectureStability,
            FsrsDifficulty = 5.0,
            FsrsState = "review",
            FsrsReps = 1,
            FsrsLastReviewAt = now,
            UpdatedAt = now,
        });

        await db.SaveChangesAsync();
        return new SeededExam(examItemId, lectureItemId);
    }

    private static async Task SetLectureStabilityAsync(
        IServiceProvider services,
        Guid userId,
        Guid lectureItemId,
        double stability,
        DateTimeOffset lastReviewAt)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var state = await db.TopicMasteryStates
            .SingleAsync(s => s.UserId == userId && s.TargetId == lectureItemId);
        state.FsrsStability = stability;
        state.FsrsLastReviewAt = lastReviewAt;
        state.LastAssessedAt = lastReviewAt;
        state.NextReviewAt = lastReviewAt.AddDays(30);
        state.IntervalDays = 30m;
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
    public async Task BehindExamWithinHorizon_NotifiesEachTick_AndStopsOnceOnTrack()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client, intervalHours: 6);
        await SubscribeAsync(client);
        var exam = await SeedExamAsync(factory.Services, ownerId, now, now.AddDays(10));

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None); // 10:00 -> 08:00 slot
        await worker.RunTickAsync(CancellationToken.None); // same slot -> deduped

        var firstSlot = await ReadNotificationsAsync(factory);
        var notification = Assert.Single(firstSlot);
        Assert.Equal(ownerId, notification.UserId);
        Assert.Equal(ExamRiskTriggerType, notification.TriggerType);
        Assert.Equal($"exam_risk:{exam.ExamItemId}:2026-05-10T08:00", notification.DedupKey);
        Assert.Equal("Exam risk", notification.Title);
        Assert.Contains("Midterm 1", notification.Body, StringComparison.Ordinal);
        Assert.Contains("target 80%", notification.Body, StringComparison.Ordinal);
        Assert.Equal(ExamRiskUrl, notification.TargetUrl);
        Assert.Equal(NotificationDeliveryStates.Sent, notification.DeliveryState);
        Assert.Single(fake.SentTo);
        Assert.Equal(ExamRiskUrl, fake.Payloads[0].Url);

        // Next schedule slot (14:00) while still behind re-fires under a new dedup key.
        clock.Set(new DateTimeOffset(2026, 5, 10, 14, 0, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);

        var afterSecondSlot = await ReadNotificationsAsync(factory);
        Assert.Equal(2, afterSecondSlot.Count);
        Assert.Contains(afterSecondSlot, n => n.DedupKey == $"exam_risk:{exam.ExamItemId}:2026-05-10T14:00");
        Assert.Equal(2, fake.SentTo.Count);

        // Once the exam is back on track (high stability -> projected mastery >= target), stay silent.
        await SetLectureStabilityAsync(factory.Services, ownerId, exam.LectureItemId, 100.0, clock.GetUtcNow());
        clock.Set(new DateTimeOffset(2026, 5, 10, 20, 0, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Equal(2, (await ReadNotificationsAsync(factory)).Count);
        Assert.Equal(2, fake.SentTo.Count);
    }

    [Fact]
    public async Task OnTrackExam_ProducesNoNotification()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client);
        await SeedExamAsync(factory.Services, ownerId, now, now.AddDays(10), lectureStability: 100.0);

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task ExamOutsideHorizon_ProducesNoNotification()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client, examHorizonDays: 7);
        await SubscribeAsync(client);
        await SeedExamAsync(factory.Services, ownerId, now, now.AddDays(10));

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task PastExam_ProducesNoNotification()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client);
        await SeedExamAsync(factory.Services, ownerId, now, now.AddDays(-1));

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task CategoryToggleOff_ProducesNoNotification_UntilEnabled()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client, enabled: true, examRisk: false);
        await SubscribeAsync(client);
        await SeedExamAsync(factory.Services, ownerId, now, now.AddDays(10));

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);

        await SetPreferencesAsync(client, enabled: true, examRisk: true);
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task ExamTargetMasteryOverride_IsUsedInsteadOfDefault()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client);
        // Projected mastery ~55% is behind the default 80% target, but above this exam's 50% target.
        await SeedExamAsync(
            factory.Services,
            ownerId,
            now,
            now.AddDays(10),
            lectureStability: 1.0,
            examTargetMasteryPercent: 50);

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task ZeroScopeExam_NotifiesWithZeroProjectedMastery()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client);
        var exam = await SeedExamAsync(
            factory.Services,
            ownerId,
            now,
            now.AddDays(10),
            examScopeItemIdsJson: "[]");

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal(ExamRiskTriggerType, notification.TriggerType);
        Assert.Equal($"exam_risk:{exam.ExamItemId}:2026-05-10T08:00", notification.DedupKey);
        Assert.Contains("target 80%", notification.Body, StringComparison.Ordinal);
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task MoreThanSixExams_SeventhBehindExam_StillNotifies()
    {
        var now = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client, examHorizonDays: 14);
        await SubscribeAsync(client);

        // Six on-track exams (projected mastery >= 80%) with the earliest dates.
        for (var i = 0; i < 6; i++)
        {
            await SeedExamAsync(
                factory.Services,
                ownerId,
                now,
                now.AddDays(2 + i),
                lectureStability: 100.0,
                title: $"On Track {i + 1}");
        }

        // Seventh exam is behind on mastery but sits past the UI's 6-exam display cap.
        var behind = await SeedExamAsync(
            factory.Services,
            ownerId,
            now,
            now.AddDays(12),
            lectureStability: 1.0,
            title: "Behind Exam 7");

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal(ExamRiskTriggerType, notification.TriggerType);
        Assert.Equal($"exam_risk:{behind.ExamItemId}:2026-05-10T08:00", notification.DedupKey);
        Assert.Contains("Behind Exam 7", notification.Body, StringComparison.Ordinal);
        Assert.Equal(notification.DedupKey, Assert.Single(fake.Payloads).Tag);
        Assert.Single(fake.SentTo);
    }
}
