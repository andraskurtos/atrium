import type { EmailMailbox, EmailMailboxPayload } from '../../types/email';

export const DEFAULT_IMAP_SSL_PORT = 993;
export const DEFAULT_IMAP_PLAIN_PORT = 143;

export interface EmailMailboxDraft {
  label: string;
  host: string;
  port: string;
  username: string;
  password: string;
  useSsl: boolean;
  summariesEnabled: boolean;
  suggestionsEnabled: boolean;
}

export function defaultMailboxPort(useSsl: boolean): number {
  return useSsl ? DEFAULT_IMAP_SSL_PORT : DEFAULT_IMAP_PLAIN_PORT;
}

export function emptyMailboxDraft(): EmailMailboxDraft {
  return {
    label: '',
    host: '',
    port: String(DEFAULT_IMAP_SSL_PORT),
    username: '',
    password: '',
    useSsl: true,
    summariesEnabled: true,
    suggestionsEnabled: true,
  };
}

export function draftFromMailbox(mailbox: EmailMailbox): EmailMailboxDraft {
  return {
    label: mailbox.label,
    host: mailbox.host,
    port: String(mailbox.port),
    username: mailbox.username,
    password: '',
    useSsl: mailbox.useSsl,
    summariesEnabled: mailbox.summariesEnabled,
    suggestionsEnabled: mailbox.suggestionsEnabled,
  };
}

export function parseMailboxPort(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const port = Number.parseInt(trimmed, 10);
  return port >= 1 && port <= 65535 ? port : null;
}

export function validateMailboxDraft(
  draft: EmailMailboxDraft,
  options: { requirePassword: boolean },
): string | null {
  const label = draft.label.trim();
  if (label.length === 0) return 'Label is required.';
  if (label.length > 80) return 'Label must be 80 characters or fewer.';

  const host = draft.host.trim();
  if (host.length === 0) return 'IMAP host is required.';
  if (host.length > 255) return 'IMAP host must be 255 characters or fewer.';
  if (/\s/.test(host)) return 'IMAP host cannot contain spaces.';

  if (parseMailboxPort(draft.port) === null) return 'Port must be between 1 and 65535.';

  const username = draft.username.trim();
  if (username.length === 0) return 'Username is required.';
  if (username.length > 255) return 'Username must be 255 characters or fewer.';

  if (options.requirePassword && draft.password.trim().length === 0) {
    return 'App password is required.';
  }

  return null;
}

export function buildMailboxPayload(
  draft: EmailMailboxDraft,
  options: { includePassword: boolean },
): EmailMailboxPayload {
  const port = parseMailboxPort(draft.port) ?? defaultMailboxPort(draft.useSsl);
  const payload: EmailMailboxPayload = {
    label: draft.label.trim(),
    host: draft.host.trim(),
    port,
    username: draft.username.trim(),
    useSsl: draft.useSsl,
    summariesEnabled: draft.summariesEnabled,
    suggestionsEnabled: draft.suggestionsEnabled,
  };
  const password = draft.password.trim();
  if (options.includePassword && password.length > 0) {
    payload.password = password;
  }
  return payload;
}
