export interface EmailMailbox {
  id: string;
  label: string;
  host: string;
  port: number;
  username: string;
  useSsl: boolean;
  summariesEnabled: boolean;
  suggestionsEnabled: boolean;
  hasPassword: boolean;
  lastSyncAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmailMailboxPayload {
  label: string;
  host: string;
  port: number;
  username: string;
  password?: string;
  useSsl: boolean;
  summariesEnabled: boolean;
  suggestionsEnabled: boolean;
}

export interface TestEmailConnectionPayload {
  host: string;
  port: number;
  username: string;
  password?: string | null;
  useSsl: boolean;
  mailboxId?: string | null;
}

export interface TestEmailConnectionResult {
  success: boolean;
  error: string | null;
}
