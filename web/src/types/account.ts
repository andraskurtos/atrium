import type { ThemePreference, UserRole } from './core';

export interface UserProfile {
  id: string;
  displayName: string;
  username: string;
  email: string;
  bio: string;
  timezone: string;
  avatarDataUrl: string | null;
  role: UserRole;
  passwordUpdatedAt: string;
  createdAt: string;
}

export interface AccountPreferences {
  theme: ThemePreference;
  weekStartsOn: 'monday' | 'sunday';
  timeFormat: '24h' | '12h';
  requireAgentApproval: boolean;
  defaultAllowAgentRead: boolean;
  morningBrief: boolean;
  eventReminders: boolean;
  aiInferenceUrl?: string | null;
  aiModel?: string | null;
  hasAiApiKey?: boolean;
  enablePushNotifications: boolean;
  notifyExamRisk: boolean;
  notifyStudyNext: boolean;
  notifyEmailDigest: boolean;
  notifyProposals: boolean;
  notifyEvents: boolean;
  notifyDeadlines: boolean;
  notifyIntervalHours: number;
  notifyWindowStart: string;
  notifyWindowEnd: string;
  notifyExamHorizonDays: number;
  notifyDeadlineHorizonDays: number;
}

export interface UpdatePreferencesPayload extends AccountPreferences {
  aiApiKey?: string | null;
  clearAiApiKey?: boolean;
}

export interface AgentToken {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
}

export interface SessionItem {
  id: string;
  device: string;
  location: string;
  lastActiveAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface InviteItem {
  id: string;
  codePrefix: string;
  label: string | null;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  status: 'pending' | 'used' | 'revoked' | 'expired';
}

export interface HouseholdMember {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  lastActiveAt: string | null;
  activeSessionCount: number;
  activeTokenCount: number;
}
