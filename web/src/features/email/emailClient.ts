import { apiFetch } from '../account/authClient';
import type {
  EmailMailbox,
  EmailMailboxPayload,
  TestEmailConnectionPayload,
  TestEmailConnectionResult,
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
