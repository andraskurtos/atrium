import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPendingProposalIndex,
  pendingProposalsFor,
  summarizeProposalDiff,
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

test('buildPendingProposalIndex keeps only pending proposals with a target id', () => {
  const index = buildPendingProposalIndex([
    record({ id: 'pending', targetType: 'calendar_event', targetId: 'evt-1' }),
    record({ id: 'approved', status: 'approved', targetId: 'evt-2' }),
    record({ id: 'rejected', status: 'rejected', targetId: 'evt-3' }),
    record({ id: 'create', targetId: null }),
    record({ id: 'unknown', targetType: 'mystery', targetId: 'evt-4' }),
  ]);

  assert.deepEqual(
    pendingProposalsFor(index, 'calendar_event', 'evt-1').map((p) => p.id),
    ['pending'],
  );
  assert.deepEqual(pendingProposalsFor(index, 'calendar_event', 'evt-2'), []);
  assert.deepEqual(pendingProposalsFor(index, 'calendar_event', 'evt-3'), []);
  assert.deepEqual(pendingProposalsFor(index, 'calendar_event', 'evt-4'), []);
  assert.deepEqual(pendingProposalsFor(index, 'mystery', 'evt-4'), []);
});

test('buildPendingProposalIndex buckets multiple proposals per target sorted by createdAt', () => {
  const index = buildPendingProposalIndex([
    record({ id: 'late', targetId: 'evt-1', createdAt: '2026-12-18T12:00:00Z' }),
    record({ id: 'early', targetId: 'evt-1', createdAt: '2026-12-18T08:00:00Z' }),
    record({ id: 'other-course', targetType: 'course', targetId: 'evt-1' }),
  ]);

  assert.deepEqual(
    pendingProposalsFor(index, 'calendar_event', 'evt-1').map((p) => p.id),
    ['early', 'late'],
  );
  assert.deepEqual(
    pendingProposalsFor(index, 'course', 'evt-1').map((p) => p.id),
    ['other-course'],
  );
});

test('pendingProposalsFor matches calendar_event, course, and activity_item by exact id', () => {
  const index = buildPendingProposalIndex([
    record({ id: 'event', targetType: 'calendar_event', targetId: 'shared-id' }),
    record({ id: 'course', targetType: 'course', targetId: 'course-1' }),
    record({ id: 'item', targetType: 'activity_item', targetId: 'item-1' }),
  ]);

  assert.deepEqual(
    pendingProposalsFor(index, 'calendar_event', 'shared-id').map((p) => p.id),
    ['event'],
  );
  assert.deepEqual(
    pendingProposalsFor(index, 'course', 'course-1').map((p) => p.id),
    ['course'],
  );
  assert.deepEqual(
    pendingProposalsFor(index, 'activity_item', 'item-1').map((p) => p.id),
    ['item'],
  );
  assert.deepEqual(pendingProposalsFor(index, 'activity_item', 'shared-id'), []);
  assert.deepEqual(pendingProposalsFor(index, 'calendar_event', null), []);
  assert.deepEqual(pendingProposalsFor(index, 'calendar_event', ''), []);
  assert.deepEqual(pendingProposalsFor(index, 'calendar_event', 'missing'), []);
});

test('pendingProposalsFor returns a fresh array so callers cannot mutate the index', () => {
  const index = buildPendingProposalIndex([
    record({ id: 'one', targetId: 'evt-1' }),
  ]);
  const first = pendingProposalsFor(index, 'calendar_event', 'evt-1');
  first.push(record({ id: 'injected', targetId: 'evt-1' }));

  assert.deepEqual(
    pendingProposalsFor(index, 'calendar_event', 'evt-1').map((p) => p.id),
    ['one'],
  );
});

test('summarizeProposalDiff renders before→after rows for updates', () => {
  const rows = summarizeProposalDiff(
    record({
      targetId: 'evt-1',
      changes: [
        { field: 'Location', oldValue: 'Room A', newValue: 'Room C' },
        { field: 'StartAt', oldValue: '2026-12-21T09:00:00Z', newValue: '2026-12-21T11:00:00Z' },
        { field: 'Instructor', oldValue: null, newValue: 'Dr. Lee' },
        { field: 'dueDate', oldValue: 'Friday', newValue: 'Monday' },
      ],
    }),
  );

  assert.deepEqual(rows, [
    { label: 'Location', before: 'Room A', after: 'Room C' },
    {
      label: 'Start',
      before: '2026-12-21 09:00 UTC',
      after: '2026-12-21 11:00 UTC',
    },
    { label: 'Instructor', before: '—', after: 'Dr. Lee' },
    { label: 'Due date', before: 'Friday', after: 'Monday' },
  ]);
});

test('summarizeProposalDiff renders only the after value for create proposals', () => {
  const rows = summarizeProposalDiff(
    record({
      targetId: null,
      targetType: 'course',
      changes: [{ field: 'Name', oldValue: null, newValue: 'Algorithms' }],
    }),
  );

  assert.deepEqual(rows, [
    { label: 'Name', before: null, after: 'Algorithms' },
  ]);
});

test('summarizeProposalDiff handles empty changes without throwing', () => {
  assert.deepEqual(summarizeProposalDiff(record({ changes: [] })), []);
});
