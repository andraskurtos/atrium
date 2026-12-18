import { apiFetch } from '../account/authClient';
import type {
  EmailDigest,
  EmailExtractionRunResponse,
  EmailMailbox,
  EmailMailboxPayload,
  EmailSettings,
  TestEmailConnectionPayload,
  TestEmailConnectionResult,
  UpdateEmailSettingsPayload,
} from '../../types/email';

export function listEmailMailboxes(): Promise<EmailMailbox[]> {
  return apiFetch<EmailMailbox[]>('/api/email/mailboxes', { method: 'GET' });
}

export function createEmailMailbox(payload: EmailMailboxPayload): Promise<EmailMailbox> {
  return apiFetch<EmailMailbox>('/api/email/mailboxes', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateEmailMailbox(
  id: string,
  payload: EmailMailboxPayload,
): Promise<EmailMailbox> {
  return apiFetch<EmailMailbox>(`/api/email/mailboxes/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteEmailMailbox(id: string): Promise<void> {
  return apiFetch<void>(`/api/email/mailboxes/${id}`, { method: 'DELETE' });
}

export function testEmailMailboxConnection(id: string): Promise<TestEmailConnectionResult> {
  return apiFetch<TestEmailConnectionResult>(`/api/email/mailboxes/${id}/test`, {
    method: 'POST',
  });
}

export function testEmailConnection(
  payload: TestEmailConnectionPayload,
): Promise<TestEmailConnectionResult> {
  return apiFetch<TestEmailConnectionResult>('/api/email/mailboxes/test', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getEmailDigest(dateKey: string): Promise<EmailDigest> {
  return apiFetch<EmailDigest>(`/api/email/digests/${encodeURIComponent(dateKey)}`, {
    method: 'GET',
  });
}

export function listEmailDigests(limit = 30): Promise<EmailDigest[]> {
  return apiFetch<EmailDigest[]>(`/api/email/digests?limit=${limit}`, {
    method: 'GET',
  });
}

export function runEmailDigest(dateKey?: string): Promise<EmailDigest> {
  return apiFetch<EmailDigest>('/api/email/digests/run', {
    method: 'POST',
    body: JSON.stringify(dateKey ? { date: dateKey } : {}),
  });
}

export function getEmailSettings(): Promise<EmailSettings> {
  return apiFetch<EmailSettings>('/api/email/settings', { method: 'GET' });
}

export function updateEmailSettings(payload: UpdateEmailSettingsPayload): Promise<EmailSettings> {
  return apiFetch<EmailSettings>('/api/email/settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function runEmailChangeExtraction(mailboxId?: string): Promise<EmailExtractionRunResponse> {
  return apiFetch<EmailExtractionRunResponse>('/api/email/workflows/extraction/run', {
    method: 'POST',
    body: JSON.stringify(mailboxId ? { mailboxId } : {}),
  });
}
