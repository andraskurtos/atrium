using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Calendar;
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

public sealed class CalendarEventTriggerTests
{
    private const string OwnerPassword = "Atrium-Push-Owner-2026!";
    private const string CalendarEventTriggerType = "calendar_event";
    private const string CalendarEventTargetUrl = "/";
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
        bool notifyEvents = true,
        bool eventReminders = true,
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
                EventReminders: eventReminders,
                EnablePushNotifications: enabled,
                NotifyEvents: notifyEvents,
                NotifyWindowStart: windowStart,
                NotifyWindowEnd: windowEnd));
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

    private static async Task<CalendarEventDto> CreateEventAsync(
        HttpClient client,
        string title,
        DateTimeOffset startAt,
        DateTimeOffset endAt,
        bool alert = true,
        int alertLeadTime = 30,
        bool isAllDay = false,
        string? status = null,
        string? recurrenceRule = null)
    {
        var res = await client.PostAsJsonAsync(
            "/api/events",
            new CreateEventRequest(
                null,
                title,
                startAt,
                endAt,
                IsAllDay: isAllDay,
                Timezone: "UTC",
                Status: status,
                RecurrenceRule: recurrenceRule,
                Alert: alert,
                AlertLeadTime: alertLeadTime));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var dto = await res.Content.ReadFromJsonAsync<CalendarEventDto>(JsonOptions);
        Assert.NotNull(dto);
        return dto;
    }

    private static async Task SetUserTimezoneAsync(
        WebApplicationFactory<Program> factory,
        Guid userId,
        string timezone)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = await db.Users.SingleAsync(u => u.Id == userId);
        user.Timezone = timezone;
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
        return (await db.Notifications.AsNoTracking().ToListAsync())
            .OrderBy(n => n.CreatedAt)
            .ToList();
    }

    [Fact]
    public async Task TimedAlertedEvent_FiresAtLeadTime_OnceAndNotAtOrAfterStart()
    {
        var startAt = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 10, 9, 0, 0, TimeSpan.Zero));
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "device", "Device");
        var evt = await CreateEventAsync(
            client,
            "Deep Work",
            startAt,
            startAt.AddHours(1),
            alert: true,
            alertLeadTime: 30);
        var worker = CreateWorker(factory);

        // 09:29Z: one minute before the 30-minute lead window.
        clock.Set(new DateTimeOffset(2026, 5, 10, 9, 29, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Empty(await ReadNotificationsAsync(factory));

        // 09:30Z: exactly start - lead.
        clock.Set(new DateTimeOffset(2026, 5, 10, 9, 30, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);

        var notifications = await ReadNotificationsAsync(factory);
        var notification = Assert.Single(notifications);
        Assert.Equal(ownerId, notification.UserId);
        Assert.Equal(CalendarEventTriggerType, notification.TriggerType);
        Assert.Equal($"calendar_event:{evt.Id}:{startAt:O}", notification.DedupKey);
        Assert.Equal("Deep Work", notification.Title);
        Assert.Equal("Starts at 10:00.", notification.Body);
        Assert.Equal(CalendarEventTargetUrl, notification.TargetUrl);
        Assert.Equal(NotificationDeliveryStates.Sent, notification.DeliveryState);
        Assert.Equal(notification.DedupKey, Assert.Single(fake.Payloads).Tag);
        Assert.Single(fake.SentTo);

        // Later ticks before and after start never re-notify the same occurrence.
        clock.Set(new DateTimeOffset(2026, 5, 10, 9, 45, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);
        clock.Set(startAt);
        await worker.RunTickAsync(CancellationToken.None);
        clock.Set(startAt.AddMinutes(15));
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task EventWithoutAlert_DoesNotNotify()
    {
        var startAt = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 10, 9, 30, 0, TimeSpan.Zero));
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "device", "Device");
        await CreateEventAsync(client, "Silent", startAt, startAt.AddHours(1), alert: false);

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);
    }

    [Fact]
    public async Task Trigger_IsGatedByNotifyEventsAndEventReminders()
    {
        var startAt = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 10, 9, 30, 0, TimeSpan.Zero));
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        await SubscribeAsync(client, "device", "Device");
        await CreateEventAsync(client, "Gated", startAt, startAt.AddHours(1));
        var worker = CreateWorker(factory);

        await SetPreferencesAsync(client, notifyEvents: true, eventReminders: false);
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Empty(await ReadNotificationsAsync(factory));

        await SetPreferencesAsync(client, notifyEvents: false, eventReminders: true);
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Empty(await ReadNotificationsAsync(factory));
        Assert.Empty(fake.SentTo);

        await SetPreferencesAsync(client, notifyEvents: true, eventReminders: true);
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task AllDayEvent_FiresAtWindowStartInUserTimezoneOnEventDate()
    {
        var eventDateStart = new DateTimeOffset(2026, 5, 10, 0, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 10, 5, 0, 0, TimeSpan.Zero));
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        // Europe/Budapest in May is UTC+2, so 08:00 local == 06:00Z.
        await SetUserTimezoneAsync(factory, ownerId, "Europe/Budapest");
        await SetPreferencesAsync(client, windowStart: "08:00");
        await SubscribeAsync(client, "device", "Device");
        var evt = await CreateEventAsync(
            client,
            "Conference",
            eventDateStart,
            eventDateStart.AddDays(1),
            alert: true,
            alertLeadTime: 30,
            isAllDay: true);
        var worker = CreateWorker(factory);

        clock.Set(new DateTimeOffset(2026, 5, 10, 5, 59, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Empty(await ReadNotificationsAsync(factory));

        clock.Set(new DateTimeOffset(2026, 5, 10, 6, 0, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);

        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal(CalendarEventTriggerType, notification.TriggerType);
        Assert.Equal($"calendar_event:{evt.Id}:{eventDateStart:O}", notification.DedupKey);
        Assert.Equal("Conference", notification.Title);
        Assert.Equal("All day today.", notification.Body);
        Assert.Equal(CalendarEventTargetUrl, notification.TargetUrl);

        // Still the same event date, later in the day: no duplicate.
        clock.Set(new DateTimeOffset(2026, 5, 10, 12, 0, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task RecurringSeries_InheritsAlert_SkipsDeletedException_AndCancelledEvents()
    {
        var firstStart = new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 10, 9, 45, 0, TimeSpan.Zero));
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "device", "Device");
        var master = await CreateEventAsync(
            client,
            "Daily Standup",
            firstStart,
            firstStart.AddMinutes(30),
            alert: true,
            alertLeadTime: 15,
            recurrenceRule: "FREQ=DAILY;COUNT=3");
        Assert.True(master.Alert);
        Assert.Equal(15, master.AlertLeadTime);

        // Cancelled standalone event must be ignored.
        await CreateEventAsync(
            client,
            "Cancelled Meeting",
            new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero),
            new DateTimeOffset(2026, 5, 10, 10, 30, 0, TimeSpan.Zero),
            alert: true,
            alertLeadTime: 15,
            status: "cancelled");

        // Delete the second occurrence (May 11).
        var secondStart = new DateTimeOffset(2026, 5, 11, 10, 0, 0, TimeSpan.Zero);
        var deleteRes = await client.DeleteAsync(
            $"/api/events/{master.Id}?scope=single&occurrenceStartAt={Uri.EscapeDataString(secondStart.ToString("O"))}");
        Assert.Equal(HttpStatusCode.NoContent, deleteRes.StatusCode);

        var worker = CreateWorker(factory);

        // First occurrence fires.
        clock.Set(new DateTimeOffset(2026, 5, 10, 9, 45, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);
        var afterFirst = await ReadNotificationsAsync(factory);
        var first = Assert.Single(afterFirst);
        Assert.Equal($"calendar_event:{master.Id}:{firstStart:O}", first.DedupKey);
        Assert.Equal("Daily Standup", first.Title);

        // Deleted second occurrence does not fire.
        clock.Set(new DateTimeOffset(2026, 5, 11, 9, 45, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);
        Assert.Single(await ReadNotificationsAsync(factory));

        // Third occurrence fires.
        clock.Set(new DateTimeOffset(2026, 5, 12, 9, 45, 0, TimeSpan.Zero));
        await worker.RunTickAsync(CancellationToken.None);
        var afterThird = await ReadNotificationsAsync(factory);
        Assert.Equal(2, afterThird.Count);
        Assert.Contains(afterThird, n =>
            n.DedupKey == $"calendar_event:{master.Id}:{new DateTimeOffset(2026, 5, 12, 10, 0, 0, TimeSpan.Zero):O}");
        Assert.Equal(2, fake.SentTo.Count);
    }

    [Fact]
    public async Task AllDayEvent_AsiaTokyo_FiresAtLocalWindowStartOnPreviousUtcDay()
    {
        var eventDateStart = new DateTimeOffset(2026, 5, 10, 0, 0, 0, TimeSpan.Zero);
        // 2026-05-09 22:59Z == 2026-05-10 07:59 JST; 23:00Z == 08:00 JST (local window start).
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 9, 22, 59, 0, TimeSpan.Zero));
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetUserTimezoneAsync(factory, ownerId, "Asia/Tokyo");
        await SetPreferencesAsync(client, windowStart: "08:00");
        await SubscribeAsync(client, "device", "Device");
        var evt = await CreateEventAsync(
            client,
            "Tokyo Holiday",
            eventDateStart,
            eventDateStart.AddDays(1),
            alert: true,
            alertLeadTime: 30,
            isAllDay: true);
        var worker = CreateWorker(factory);

        await worker.RunTickAsync(CancellationToken.None); // local 07:59, before window
        Assert.Empty(await ReadNotificationsAsync(factory));

        clock.Set(new DateTimeOffset(2026, 5, 9, 23, 0, 0, TimeSpan.Zero)); // local May 10 08:00
        await worker.RunTickAsync(CancellationToken.None);

        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal($"calendar_event:{evt.Id}:{eventDateStart:O}", notification.DedupKey);
        Assert.Equal("Tokyo Holiday", notification.Title);
        Assert.Equal("All day today.", notification.Body);
        Assert.Single(fake.SentTo);
    }

    [Fact]
    public async Task RecurringSeries_UsesCalendarTimezoneFallback_WhenMasterTimezoneIsNull()
    {
        // US DST starts 2026-03-08. A 10:00 America/New_York daily event moves from
        // 15:00Z (EST) on Mar 7 to 14:00Z (EDT) on Mar 8; master.Timezone is null so
        // the trigger must fall back to Calendar.Timezone like CalendarEndpoints.
        var firstStart = new DateTimeOffset(2026, 3, 7, 15, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 3, 8, 13, 45, 0, TimeSpan.Zero));
        var fake = new FakePushSender();
        await using var baseFactory = new TestAppFactory();
        using var factory = BuildFactory(baseFactory, clock, fake);
        using var client = factory.CreateClient();
        var ownerId = await SetupOwnerAsync(client);

        await SetPreferencesAsync(client);
        await SubscribeAsync(client, "device", "Device");
        var master = await CreateEventAsync(
            client,
            "Morning Lab",
            firstStart,
            firstStart.AddHours(1),
            alert: true,
            alertLeadTime: 15,
            recurrenceRule: "FREQ=DAILY;COUNT=3");

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var masterEntity = await db.CalendarEvents.SingleAsync(e => e.Id == master.Id);
            masterEntity.Timezone = null;
            var calendar = await db.Calendars.SingleAsync(c => c.Id == master.CalendarId);
            calendar.Timezone = "America/New_York";
            await db.SaveChangesAsync();
        }

        var worker = CreateWorker(factory);
        await worker.RunTickAsync(CancellationToken.None);

        var expectedOccurrenceStart = new DateTimeOffset(2026, 3, 8, 14, 0, 0, TimeSpan.Zero);
        var notification = Assert.Single(await ReadNotificationsAsync(factory));
        Assert.Equal($"calendar_event:{master.Id}:{expectedOccurrenceStart:O}", notification.DedupKey);
        Assert.Equal("Morning Lab", notification.Title);
    }
}
