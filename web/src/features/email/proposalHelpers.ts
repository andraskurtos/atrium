import type {
  ProposalChange,
  ProposalRecord,
  ProposalTargetType,
} from '../../types/email';

const TARGET_ORDER: ProposalTargetType[] = [
  'calendar_event',
  'course',
  'activity_item',
];

const TARGET_LABELS: Record<ProposalTargetType, string> = {
  calendar_event: 'Calendar event',
  course: 'Course',
  activity_item: 'Activity item',
};

const FIELD_LABELS: Record<string, string> = {
  title: 'Title',
  description: 'Description',
  location: 'Location',
  room: 'Room',
  defaultlocation: 'Default location',
  startat: 'Start',
  endat: 'End',
  isallday: 'All day',
  timezone: 'Timezone',
  status: 'Status',
  name: 'Name',
  code: 'Code',
  semester: 'Semester',
  instructor: 'Instructor',
  credits: 'Credits',
  color: 'Color',
  theme: 'Theme',
  notes: 'Notes',
  sequencenumber: 'Sequence',
  attendancestatus: 'Attendance',
  gradepercent: 'Grade %',
  gradescore: 'Score',
  grademaxscore: 'Max score',
  passinggradepercent: 'Passing %',
  requiredforsignature: 'Requires signature',
  iscompleted: 'Completed',
  examtargetmasterypercent: 'Target mastery %',
  activityid: 'Activity',
  courseid: 'Course',
};

const DATE_FIELDS = new Set(['startat', 'endat']);
const BOOLEAN_FIELDS = new Set([
  'isallday',
  'requiredforsignature',
  'iscompleted',
]);

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function formatUtcDateTime(date: Date): string {
  const year = date.getUTCFullYear();
  const month = pad(date.getUTCMonth() + 1);
  const day = pad(date.getUTCDate());
  const hours = pad(date.getUTCHours());
  const minutes = pad(date.getUTCMinutes());
  return `${year}-${month}-${day} ${hours}:${minutes} UTC`;
}

export function formatProposalTargetLabel(targetType: string): string {
  if (targetType in TARGET_LABELS) {
    return TARGET_LABELS[targetType as ProposalTargetType];
  }
  return targetType;
}

export function formatProposalFieldLabel(field: string): string {
  const normalized = field.trim().toLowerCase();
  if (normalized in FIELD_LABELS) {
    return FIELD_LABELS[normalized];
  }
  const humanized = field
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase();
  if (!humanized) return field;
  return humanized.charAt(0).toUpperCase() + humanized.slice(1);
}

export function formatProposalValue(field: string, value: string | null): string {
  if (value === null || value.trim() === '') {
    return '—';
  }
  const trimmed = value.trim();
  const normalizedField = field.trim().toLowerCase();

  if (DATE_FIELDS.has(normalizedField)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return formatUtcDateTime(parsed);
    }
    return trimmed;
  }

  if (BOOLEAN_FIELDS.has(normalizedField)) {
    if (/^true$/i.test(trimmed)) return 'Yes';
    if (/^false$/i.test(trimmed)) return 'No';
  }

  return trimmed;
}

export interface FormattedProposalChange {
  fieldLabel: string;
  before: string | null;
  after: string;
}

export function formatProposalChange(
  change: ProposalChange,
  isCreate: boolean,
): FormattedProposalChange {
  return {
    fieldLabel: formatProposalFieldLabel(change.field),
    before: isCreate ? null : formatProposalValue(change.field, change.oldValue),
    after: formatProposalValue(change.field, change.newValue),
  };
}

export function describeProposalAction(
  proposal: Pick<ProposalRecord, 'targetId' | 'targetType'>,
): string {
  const label = formatProposalTargetLabel(proposal.targetType).toLowerCase();
  return proposal.targetId ? `Update ${label}` : `New ${label}`;
}

export function formatProposalSource(
  proposal: Pick<ProposalRecord, 'sourceType' | 'sourceSender'>,
): string {
  if (proposal.sourceType === 'email') {
    return proposal.sourceSender ? `Email · ${proposal.sourceSender}` : 'Email';
  }
  if (proposal.sourceType === 'chat') {
    return 'Chat';
  }
  return proposal.sourceType;
}

export function formatProposalAge(createdAt: string, nowMs: number): string {
  const createdMs = Date.parse(createdAt);
  if (Number.isNaN(createdMs)) {
    return createdAt;
  }
  const diffMs = Math.max(0, nowMs - createdMs);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatUtcDateTime(new Date(createdMs));
}

const KNOWN_TARGET_TYPES = new Set<string>(TARGET_ORDER);

export type PendingProposalIndex = Map<string, ProposalRecord[]>;

function proposalTargetKey(targetType: string, targetId: string): string {
  return `${targetType}:${targetId}`;
}

/**
 * Indexes pending proposals by exact (targetType, targetId). Create proposals
 * (`targetId === null`) have no rendered target to attach to, so they are
 * excluded here and surface only in the dashboard proposals card. Unknown
 * target types are dropped defensively.
 */
export function buildPendingProposalIndex(
  proposals: readonly ProposalRecord[],
): PendingProposalIndex {
  const index: PendingProposalIndex = new Map();
  for (const proposal of proposals) {
    if (proposal.status !== 'pending') continue;
    if (!proposal.targetId) continue;
    if (!KNOWN_TARGET_TYPES.has(proposal.targetType)) continue;
    const key = proposalTargetKey(proposal.targetType, proposal.targetId);
    const bucket = index.get(key);
    if (bucket) {
      bucket.push(proposal);
    } else {
      index.set(key, [proposal]);
    }
  }
  for (const bucket of index.values()) {
    bucket.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  return index;
}

export function pendingProposalsFor(
  index: PendingProposalIndex,
  targetType: string,
  targetId: string | null | undefined,
): ProposalRecord[] {
  if (!targetId) return [];
  if (!KNOWN_TARGET_TYPES.has(targetType)) return [];
  const bucket = index.get(proposalTargetKey(targetType, targetId));
  return bucket ? [...bucket] : [];
}

export interface ProposalDiffRow {
  label: string;
  before: string | null;
  after: string;
}

export function summarizeProposalDiff(
  proposal: Pick<ProposalRecord, 'targetId' | 'changes'>,
): ProposalDiffRow[] {
  const isCreate = proposal.targetId === null;
  return (proposal.changes ?? []).map((change) => {
    const formatted = formatProposalChange(change, isCreate);
    return {
      label: formatted.fieldLabel,
      before: formatted.before,
      after: formatted.after,
    };
  });
}

export interface ProposalGroup {
  targetType: ProposalTargetType;
  label: string;
  proposals: ProposalRecord[];
}

export function groupProposalsByTarget(
  proposals: ProposalRecord[],
): ProposalGroup[] {
  const groups: ProposalGroup[] = [];
  for (const targetType of TARGET_ORDER) {
    const matches = proposals.filter((p) => p.targetType === targetType);
    if (matches.length === 0) continue;
    groups.push({
      targetType,
      label: formatProposalTargetLabel(targetType),
      proposals: matches,
    });
  }
  return groups;
}
