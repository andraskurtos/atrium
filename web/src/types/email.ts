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

export type ProposalTargetType = 'calendar_event' | 'course' | 'activity_item';

export type ProposalStatus = 'pending' | 'approved' | 'rejected';

export interface ProposalChange {
  field: string;
  oldValue: string | null;
  newValue: string | null;
}

export interface ProposalRecord {
  id: string;
  sourceType: string;
  sourceMailboxId: string | null;
  sourceSender: string | null;
  sourceSubject: string | null;
  sourceSnippet: string | null;
  targetType: ProposalTargetType;
  targetId: string | null;
  changes: ProposalChange[];
  status: ProposalStatus;
  createdAt: string;
  resolvedAt: string | null;
}
