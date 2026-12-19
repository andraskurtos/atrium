import type { ApiState } from '../../types/atrium';

export type OfflineGatedFeature =
  | 'aiChat'
  | 'learn'
  | 'quizzes'
  | 'fsrs'
  | 'university'
  | 'email'
  | 'knowledgeGraph'
  | 'recipes'
  | 'attachmentUpload'
  | 'attachmentEdit'
  | 'inkSketch'
  | 'recurringEventEdit'
  | 'recurringEventCreate'
  | 'icsImport'
  | 'linkedNoteCreate';

export const OFFLINE_NEEDS_CONNECTION_LABEL = 'Needs connection';

export const OFFLINE_FEATURE_LABELS: Record<OfflineGatedFeature, string> = {
  aiChat: 'AI chat',
  learn: 'Learn',
  quizzes: 'Quizzes',
  fsrs: 'Spaced repetition',
  university: 'University',
  email: 'Email',
  knowledgeGraph: 'Knowledge graph',
  recipes: 'Recipes',
  attachmentUpload: 'Attachments',
  attachmentEdit: 'Attachments',
  inkSketch: 'Ink sketches',
  recurringEventEdit: 'Recurring events',
  recurringEventCreate: 'Recurring events',
  icsImport: 'ICS import',
  linkedNoteCreate: 'Linked notes',
};

const OFFLINE_FEATURE_MESSAGES: Record<OfflineGatedFeature, string> = {
  aiChat: 'AI chat needs a connection. Reconnect to send messages.',
  learn: 'Learn sessions need a connection. Reconnect to study, generate pages, and use tutor Q&A.',
  quizzes: 'Quizzes need a connection. Reconnect to generate or take quizzes.',
  fsrs: 'Spaced-repetition reviews need a connection. Reconnect to review due cards.',
  university: 'University courses need a connection. Reconnect to view courses, grades, and attendance.',
  email: 'Email summaries need a connection. Reconnect to fetch digests or run them.',
  knowledgeGraph: 'The knowledge graph needs a connection. Reconnect to load and edit concepts.',
  recipes: 'Recipes need a connection. Reconnect to view or edit ingredients.',
  attachmentUpload: 'Uploading attachments needs a connection.',
  attachmentEdit: 'Editing attachments needs a connection.',
  inkSketch: 'Ink sketches need a connection to edit or upload.',
  recurringEventEdit: 'Repeating events need a connection to edit. You can still read them offline.',
  recurringEventCreate: 'Repeating events need a connection to create. Add a one-off event offline instead.',
  icsImport: 'Importing .ics calendars needs a connection.',
  linkedNoteCreate: 'Creating linked notes needs a connection.',
};

export function needsConnectionMessage(feature: OfflineGatedFeature): string {
  return OFFLINE_FEATURE_MESSAGES[feature];
}

export interface OfflineFeatureAvailability {
  feature: OfflineGatedFeature;
  available: boolean;
  needsConnection: boolean;
  label: string;
  message: string;
}

/**
 * Pure gating read for online-only features and actions: when the effective
 * scope is offline, availability is false with the needs-connection copy.
 */
export function featureAvailability(
  feature: OfflineGatedFeature,
  isOffline: boolean,
): OfflineFeatureAvailability {
  const label = OFFLINE_FEATURE_LABELS[feature];
  if (!isOffline) {
    return {
      feature,
      available: true,
      needsConnection: false,
      label,
      message: '',
    };
  }
  return {
    feature,
    available: false,
    needsConnection: true,
    label,
    message: OFFLINE_FEATURE_MESSAGES[feature],
  };
}

export function canUseOnlineFeature(
  feature: OfflineGatedFeature,
  isOffline: boolean,
): boolean {
  return featureAvailability(feature, isOffline).available;
}

/**
 * Resolves whether the UI should treat online-only scope as unavailable.
 * Once health checks recover to `ok`, a previously booted offline mirror
 * session no longer keeps gates closed (reconnect re-enables actions without
 * a reload).
 */
export function isOfflineForScope(
  apiState: ApiState,
  offlineSession: boolean,
  browserOnline = true,
): boolean {
  if (apiState === 'ok') return false;
  if (apiState === 'offline' || apiState === 'degraded') return true;
  // `checking`: keep the previous/offline bias until health resolves.
  return offlineSession || !browserOnline;
}

/**
 * An offline-booted mirror session returns to live server mode once the API
 * health check reports healthy again.
 */
export function shouldExitOfflineMirror(
  apiState: ApiState,
  offlineSession: boolean,
): boolean {
  return offlineSession && apiState === 'ok';
}

export function hasRecurrenceRule(rule: string | null | undefined): boolean {
  return typeof rule === 'string' && rule.trim().length > 0;
}

export interface RecurrenceCheckEvent {
  recurrenceRule?: string | null;
  recurrenceMasterId?: string | null;
  isRecurring?: boolean | null;
}

export function isRecurringCalendarEvent(event: RecurrenceCheckEvent): boolean {
  return Boolean(
    event.isRecurring ||
      (typeof event.recurrenceRule === 'string' && event.recurrenceRule.trim().length > 0) ||
      (typeof event.recurrenceMasterId === 'string' &&
        event.recurrenceMasterId.trim().length > 0),
  );
}

export function canEditCalendarEvent(
  event: RecurrenceCheckEvent,
  isOffline: boolean,
): boolean {
  if (!isOffline) return true;
  return !isRecurringCalendarEvent(event);
}

export function canCreateCalendarEvent(
  input: { recurrenceRule?: string | null },
  isOffline: boolean,
): boolean {
  if (!isOffline) return true;
  return !hasRecurrenceRule(input.recurrenceRule);
}

export function canImportIcs(isOffline: boolean): boolean {
  return !isOffline;
}

export interface OfflineMediaNoteInput {
  content?: string | null;
  primarySketchId?: string | null;
  noteKind?: string | null;
}

export interface OfflineMediaArtifactInput {
  id: string;
  fileName?: string | null;
  kind?: string | null;
}

export type OfflineMediaKind = 'sketch' | 'attachment';

export interface OfflineMediaPlaceholder {
  kind: OfflineMediaKind;
  id: string | null;
  label: string;
  message: string;
}

const SKETCH_MARKDOWN_RE =
  /!\[([^\]]*)\]\((\/api\/notes\/sketches\/[0-9a-f-]{36}\/preview(?:\?[^)\s]*)?)\)/gi;
const ATTACHMENT_MARKDOWN_RE =
  /(!?)\[([^\]]*)\]\((\/api\/attachments\/[0-9a-f-]{36}(?:\?[^)\s]*)?)\)/gi;
const MEDIA_REF_RE =
  /!?\[([^\]]*)\]\((\/api\/(?:notes\/sketches|attachments)\/[^)\s]+)\)/gi;

function placeholderMessage(kind: OfflineMediaKind, label: string): string {
  return kind === 'sketch'
    ? `Sketch "${label}" is unavailable offline and needs a connection.`
    : `Attachment "${label}" is unavailable offline and needs a connection.`;
}

function defaultLabel(kind: OfflineMediaKind, label?: string | null): string {
  const trimmed = label?.trim() ?? '';
  if (trimmed) return trimmed;
  return kind === 'sketch' ? 'Sketch' : 'Attachment';
}

function mediaIdFromUrl(url: string): { kind: OfflineMediaKind; id: string } | null {
  const sketch = /\/api\/notes\/sketches\/([0-9a-f-]{36})\/preview/i.exec(url);
  if (sketch) return { kind: 'sketch', id: sketch[1].toLowerCase() };
  const attachment = /\/api\/attachments\/([0-9a-f-]{36})/i.exec(url);
  if (attachment) return { kind: 'attachment', id: attachment[1].toLowerCase() };
  return null;
}

/**
 * Lists the sketch/attachment parts of a note that cannot load offline so the
 * reading UI can show explicit placeholders while keeping text readable.
 */
export function getOfflineNotePlaceholders(
  note: OfflineMediaNoteInput,
  artifacts: ReadonlyArray<OfflineMediaArtifactInput> = [],
): OfflineMediaPlaceholder[] {
  const placeholders: OfflineMediaPlaceholder[] = [];
  const seen = new Set<string>();
  const add = (kind: OfflineMediaKind, id: string | null, rawLabel?: string | null) => {
    const key = `${kind}:${id ?? defaultLabel(kind, rawLabel).toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    const label = defaultLabel(kind, rawLabel);
    placeholders.push({
      kind,
      id,
      label,
      message: placeholderMessage(kind, label),
    });
  };

  const content = note.content ?? '';
  MEDIA_REF_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MEDIA_REF_RE.exec(content)) !== null) {
    const media = mediaIdFromUrl(match[2]);
    if (!media) continue;
    add(media.kind, media.id, match[1]);
  }

  if (note.primarySketchId) {
    const id = note.primarySketchId.toLowerCase();
    const existing = placeholders.find((p) => p.kind === 'sketch' && p.id === id);
    if (!existing) {
      add('sketch', id, null);
    }
  }

  for (const artifact of artifacts) {
    const kind: OfflineMediaKind =
      artifact.kind === 'sketch_preview' ? 'sketch' : 'attachment';
    add(kind, artifact.id.toLowerCase(), artifact.fileName ?? null);
  }

  return placeholders;
}

function mediaPlaceholderMarkdown(kind: OfflineMediaKind, rawLabel: string): string {
  const label = rawLabel.trim();
  const prefix = kind === 'sketch' ? 'Sketch' : 'Attachment';
  const withLabel = label ? `${prefix} (${label})` : prefix;
  return `*${withLabel} unavailable offline — needs a connection*`;
}

/**
 * Rewrites inline markdown references to internal sketches/attachments into
 * text placeholders for offline reading; prose and external images are kept.
 */
export function replaceOfflineMediaWithPlaceholders(content: string): string {
  return content
    .replace(SKETCH_MARKDOWN_RE, (_match, alt: string) =>
      mediaPlaceholderMarkdown('sketch', alt),
    )
    .replace(ATTACHMENT_MARKDOWN_RE, (_match, _bang: string, alt: string) =>
      mediaPlaceholderMarkdown('attachment', alt),
    );
}
