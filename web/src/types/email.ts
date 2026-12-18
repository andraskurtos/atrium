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

export type EmailDigestCategory =
  | 'personal'
  | 'university'
  | 'work'
  | 'newsletter'
  | 'social'
  | 'ad'
  | 'security'
  | 'notification'
  | 'other';

export interface EmailDigestItem {
  senderName: string;
  senderAddress: string;
  subject: string;
  category: EmailDigestCategory;
  urgency: number;
  summary: string;
  receivedAt: string;
  mailboxLabel: string;
}

export interface EmailDigest {
  id: string;
  dateKey: string;
  overallSummary: string;
  items: EmailDigestItem[];
  generatedAt: string;
  trigger: string;
  itemCount: number;
}

export type EmailScheduleFrequency = 'daily' | 'every_n_hours';

export interface EmailSchedule {
  enabled: boolean;
  frequency: EmailScheduleFrequency;
  intervalHours: number;
  time: string;
}

export interface EmailImportance {
  windowDays: number;
  excludedCategories: EmailDigestCategory[];
}

export interface EmailSettings {
  digest: EmailSchedule;
  extraction: EmailSchedule;
  importance: EmailImportance;
}

export interface UpdateEmailSettingsPayload {
  digest: EmailSchedule;
  extraction: EmailSchedule;
  importance: EmailImportance;
}

export interface EmailExtractionRunResponse {
  mailboxesScanned: number;
  emailsScanned: number;
  proposalsCreated: number;
  proposalIds: string[];
  errors: string[];
}
