export type NotificationTriggerType =
  | 'study_next'
  | 'deadline'
  | 'exam_risk'
  | 'calendar_event'
  | 'email_digest'
  | 'proposal';

/**
 * Canonical trigger-type -> app route mapping (owned by #114, mirrored by the
 * backend triggers' TargetUrl constants). Same-origin routes keep the leading
 * slash so the service worker resolves them against the app origin.
 */
export const NOTIFICATION_TRIGGER_ROUTES: Readonly<Record<NotificationTriggerType, string>> = {
  study_next: '/',
  deadline: '/',
  exam_risk: '/#university',
  calendar_event: '/',
  email_digest: '/#email',
  proposal: '/',
};

export const NOTIFICATION_TRIGGER_TYPES: readonly NotificationTriggerType[] = [
  'study_next',
  'deadline',
  'exam_risk',
  'calendar_event',
  'email_digest',
  'proposal',
];

/**
 * Resolves a trigger type to its deep-link route, defaulting to the Today
 * dashboard (`/`) for unknown or missing triggers.
 */
export function resolveNotificationRoute(triggerType: string | null | undefined): string {
  if (typeof triggerType !== 'string') {
    return '/';
  }
  const key = triggerType.trim();
  if (Object.prototype.hasOwnProperty.call(NOTIFICATION_TRIGGER_ROUTES, key)) {
    return NOTIFICATION_TRIGGER_ROUTES[key as NotificationTriggerType];
  }
  return '/';
}
