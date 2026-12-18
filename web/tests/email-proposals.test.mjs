import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeProposalAction,
  formatProposalAge,
  formatProposalChange,
  formatProposalFieldLabel,
  formatProposalSource,
  formatProposalTargetLabel,
  formatProposalValue,
  groupProposalsByTarget,
} from '../src/features/email/proposalHelpers.ts';

function record(overrides) {
  return {
    id: 'p-1',
    sourceType: 'email',
    sourceMailboxId: null,
    sourceSender: 'advisor@example.edu',
    sourceSubject: 'Room change',
    sourceSnippet: 'We moved to room C',
    targetType: 'calendar_event',
    targetId: 'evt-1',
    changes: [],
    status: 'pending',
    createdAt: '2026-12-18T10:00:00Z',
    resolvedAt: null,
    ...overrides,
  };
}

test('formatProposalFieldLabel maps known fields and humanizes unknown ones', () => {
  assert.equal(formatProposalFieldLabel('StartAt'), 'Start');
  assert.equal(formatProposalFieldLabel('IsAllDay'), 'All day');
  assert.equal(formatProposalFieldLabel('DefaultLocation'), 'Default location');
  assert.equal(formatProposalFieldLabel('dueDate'), 'Due date');
  assert.equal(formatProposalFieldLabel('custom_field'), 'Custom field');
});

test('formatProposalValue formats dates in UTC, booleans, and empty values', () => {
  assert.equal(formatProposalValue('StartAt', '2026-12-21T09:05:00Z'), '2026-12-21 09:05 UTC');
  assert.equal(formatProposalValue('IsAllDay', 'true'), 'Yes');
  assert.equal(formatProposalValue('IsCompleted', 'false'), 'No');
  assert.equal(formatProposalValue('Location', null), '—');
  assert.equal(formatProposalValue('Location', '   '), '—');
  assert.equal(formatProposalValue('Location', 'Room C'), 'Room C');
});

test('formatProposalChange renders before→after for updates and only after for creates', () => {
  const change = { field: 'Location', oldValue: 'Room A', newValue: 'Room C' };
  assert.deepEqual(formatProposalChange(change, false), {
    fieldLabel: 'Location',
    before: 'Room A',
    after: 'Room C',
  });
  assert.deepEqual(formatProposalChange(change, true), {
    fieldLabel: 'Location',
    before: null,
    after: 'Room C',
  });
});

test('describeProposalAction and source labels distinguish creates, updates, and email sources', () => {
  assert.equal(describeProposalAction(record({})), 'Update calendar event');
  assert.equal(describeProposalAction(record({ targetId: null, targetType: 'course' })), 'New course');
  assert.equal(describeProposalAction(record({ targetType: 'activity_item' })), 'Update activity item');
  assert.equal(formatProposalSource(record({})), 'Email · advisor@example.edu');
  assert.equal(formatProposalSource(record({ sourceSender: null })), 'Email');
  assert.equal(formatProposalSource(record({ sourceType: 'chat' })), 'Chat');
  assert.equal(formatProposalTargetLabel('activity_item'), 'Activity item');
});

test('formatProposalAge produces compact relative ages', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  assert.equal(formatProposalAge('2026-12-18T11:59:40Z', now), 'just now');
  assert.equal(formatProposalAge('2026-12-18T11:45:00Z', now), '15m ago');
  assert.equal(formatProposalAge('2026-12-18T09:00:00Z', now), '3h ago');
  assert.equal(formatProposalAge('2026-12-15T12:00:00Z', now), '3d ago');
});

test('groupProposalsByTarget groups in stable target order and skips empty groups', () => {
  const proposals = [
    record({ id: 'a', targetType: 'activity_item' }),
    record({ id: 'b', targetType: 'calendar_event' }),
    record({ id: 'c', targetType: 'calendar_event' }),
  ];
  const groups = groupProposalsByTarget(proposals);
  assert.deepEqual(
    groups.map((g) => g.targetType),
    ['calendar_event', 'activity_item'],
  );
  assert.deepEqual(
    groups[0].proposals.map((p) => p.id),
    ['b', 'c'],
  );
  assert.equal(groups[0].label, 'Calendar event');
  assert.equal(groups[1].label, 'Activity item');
});
