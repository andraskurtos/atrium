import type {
  EmailDigest,
  EmailDigestCategory,
  EmailDigestItem,
  EmailScheduleFrequency,
  EmailSettings,
  UpdateEmailSettingsPayload,
} from '../../types/email';
import {
  mergeEmailSettingsPayload,
  scheduleFromDraft,
  validateScheduleDraft,
} from './scheduleHelpers.ts';

export { SCHEDULE_FREQUENCIES, MIN_SCHEDULE_INTERVAL_HOURS, MAX_SCHEDULE_INTERVAL_HOURS } from './scheduleHelpers.ts';

export const DIGEST_CATEGORIES: EmailDigestCategory[] = [
  'personal',
  'university',
  'work',
  'newsletter',
  'social',
  'ad',
  'security',
  'notification',
  'other',
];

export const DIGEST_CATEGORY_LABELS: Record<EmailDigestCategory, string> = {
  personal: 'Personal (from people)',
  university: 'University',
  work: 'Work',
  newsletter: 'Newsletter',
  social: 'Social',
  ad: 'Ad',
  security: 'Security alerts',
  notification: 'Updates & notifications',
  other: 'Other',
};

export const MIN_IMPORTANCE_WINDOW_DAYS = 1;
export const MAX_IMPORTANCE_WINDOW_DAYS = 7;

export const DEFAULT_DIGEST_PREVIEW_COUNT = 3;
export const DIGEST_HISTORY_PAGE_SIZE = 30;
export const DIGEST_HISTORY_MAX_LIMIT = 90;

export type UrgencyTone = 'high' | 'medium' | 'low';

export interface DigestScheduleDraft {
  enabled: boolean;
  frequency: EmailScheduleFrequency;
  intervalHours: string;
  time: string;
  windowDays: string;
  excludedCategories: EmailDigestCategory[];
}

export interface DigestDayGroup {
  dateKey: string;
  digests: EmailDigest[];
}

export function groupDigestsByDay(digests: EmailDigest[]): DigestDayGroup[] {
  const byDay = new Map<string, EmailDigest[]>();
  for (const digest of digests) {
    const existing = byDay.get(digest.dateKey);
    if (existing) {
      existing.push(digest);
    } else {
      byDay.set(digest.dateKey, [digest]);
    }
  }
  return [...byDay.entries()]
    .map(([dateKey, dayDigests]) => ({ dateKey, digests: dayDigests }))
    .sort((a, b) => (a.dateKey < b.dateKey ? 1 : a.dateKey > b.dateKey ? -1 : 0));
}

export function sortDigestItems(items: EmailDigestItem[]): EmailDigestItem[] {
  return [...items].sort((a, b) => {
    if (b.urgency !== a.urgency) return b.urgency - a.urgency;
    const aTime = Date.parse(a.receivedAt);
    const bTime = Date.parse(b.receivedAt);
    if (Number.isNaN(aTime) || Number.isNaN(bTime)) {
      return b.receivedAt.localeCompare(a.receivedAt);
    }
    return bTime - aTime;
  });
}

export function visibleDigestItems(
  items: EmailDigestItem[],
  expanded: boolean,
  previewCount = DEFAULT_DIGEST_PREVIEW_COUNT,
): EmailDigestItem[] {
  const sorted = sortDigestItems(items);
  if (expanded) return sorted;
  return sorted.slice(0, Math.max(0, previewCount));
}

export function urgencyTone(urgency: number): UrgencyTone {
  if (urgency >= 70) return 'high';
  if (urgency >= 40) return 'medium';
  return 'low';
}

export function urgencyLabel(urgency: number): string {
  const tone = urgencyTone(urgency);
  if (tone === 'high') return 'High';
  if (tone === 'medium') return 'Medium';
  return 'Low';
}

export function formatDigestRelativeDay(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return 'Today';
  if (dateKey === shiftDateKey(todayKey, -1)) return 'Yesterday';
  if (dateKey === shiftDateKey(todayKey, 1)) return 'Tomorrow';
  return dateKey < todayKey ? 'Past day' : 'Upcoming';
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const shifted = new Date(y, m - 1, d + deltaDays);
  const yyyy = shifted.getFullYear();
  const mm = String(shifted.getMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function scheduleDraftFromSettings(settings: EmailSettings): DigestScheduleDraft {
  return {
    enabled: settings.digest.enabled,
    frequency: settings.digest.frequency,
    intervalHours: String(settings.digest.intervalHours),
    time: settings.digest.time,
    windowDays: String(settings.importance.windowDays),
    excludedCategories: [...settings.importance.excludedCategories],
  };
}

export function validateDigestScheduleDraft(draft: DigestScheduleDraft): string | null {
  const scheduleError = validateScheduleDraft(draft);
  if (scheduleError) return scheduleError;

  const windowRaw = draft.windowDays.trim();
  if (!/^\d+$/.test(windowRaw)) {
    return 'Importance window must be a whole number between 1 and 7 days.';
  }
  const windowDays = Number.parseInt(windowRaw, 10);
  if (windowDays < MIN_IMPORTANCE_WINDOW_DAYS || windowDays > MAX_IMPORTANCE_WINDOW_DAYS) {
    return 'Importance window must be between 1 and 7 days.';
  }

  for (const category of draft.excludedCategories) {
    if (!DIGEST_CATEGORIES.includes(category)) {
      return `Unknown email category '${category}'.`;
    }
  }

  return null;
}

export function buildUpdateEmailSettingsPayload(
  settings: EmailSettings,
  draft: DigestScheduleDraft,
): UpdateEmailSettingsPayload {
  return mergeEmailSettingsPayload(settings, {
    digest: scheduleFromDraft(draft),
    importance: {
      windowDays: Number.parseInt(draft.windowDays.trim(), 10),
      excludedCategories: DIGEST_CATEGORIES.filter((category) =>
        draft.excludedCategories.includes(category),
      ),
    },
  });
}

export function emptyDigestMessage(
  dateKey: string,
  todayKey: string,
  isViewingToday: boolean,
): string {
  if (isViewingToday) return 'No digest for today yet.';
  if (dateKey === todayKey) return 'No digest for today yet.';
  return `No digest for ${formatDigestRelativeDay(dateKey, todayKey).toLowerCase()} (${dateKey}).`;
}

export function digestDayHeading(dateKey: string, todayKey: string): string {
  return `${formatDigestRelativeDay(dateKey, todayKey)} · ${dateKey}`;
}

export interface DigestCardResolution {
  digest: EmailDigest | null;
  isLatestFallback: boolean;
  badgeLabel: string;
  fallbackNotice: string | null;
}

export function resolveDigestCardView(
  dateLabel: string,
  requestedDigest: EmailDigest | null,
  latestDigest: EmailDigest | null | undefined,
): DigestCardResolution {
  if (requestedDigest) {
    return {
      digest: requestedDigest,
      isLatestFallback: false,
      badgeLabel: dateLabel,
      fallbackNotice: null,
    };
  }

  if (latestDigest) {
    return {
      digest: latestDigest,
      isLatestFallback: true,
      badgeLabel: `Latest · ${latestDigest.dateKey}`,
      fallbackNotice: `Showing the latest digest from ${latestDigest.dateKey}.`,
    };
  }

  return {
    digest: null,
    isLatestFallback: false,
    badgeLabel: dateLabel,
    fallbackNotice: null,
  };
}

export function nextDigestHistoryLimit(currentLimit: number): number {
  return Math.min(currentLimit + DIGEST_HISTORY_PAGE_SIZE, DIGEST_HISTORY_MAX_LIMIT);
}

export function showLoadMoreDigestHistory(loadedCount: number, currentLimit: number): boolean {
  return currentLimit < DIGEST_HISTORY_MAX_LIMIT && loadedCount >= currentLimit;
}

export function digestItemCountLabel(count: number): string {
  const safeCount = Math.max(0, count);
  return `${safeCount} ${safeCount === 1 ? 'item' : 'items'}`;
}

export function digestSenderLabel(item: Pick<EmailDigestItem, 'senderName' | 'senderAddress'>): string {
  const name = item.senderName.trim();
  if (name) return name;
  const address = item.senderAddress.trim();
  return address || 'Unknown sender';
}
