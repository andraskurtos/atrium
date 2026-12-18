import test from 'node:test';
import assert from 'node:assert/strict';
import {
  digestDayHeading,
  digestItemCountLabel,
  digestSenderLabel,
  nextDigestHistoryLimit,
  resolveDigestCardView,
  showLoadMoreDigestHistory,
} from '../src/features/email/digestHelpers.ts';

test('digestDayHeading combines relative day label and ISO date key', () => {
  assert.equal(digestDayHeading('2026-12-18', '2026-12-18'), 'Today · 2026-12-18');
  assert.equal(digestDayHeading('2026-12-17', '2026-12-18'), 'Yesterday · 2026-12-17');
  assert.equal(digestDayHeading('2026-12-10', '2026-12-18'), 'Past day · 2026-12-10');
  assert.equal(digestDayHeading('2026-12-25', '2026-12-18'), 'Upcoming · 2026-12-25');
});

test('digestItemCountLabel pluralizes and clamps negative counts', () => {
  assert.equal(digestItemCountLabel(0), '0 items');
  assert.equal(digestItemCountLabel(1), '1 item');
  assert.equal(digestItemCountLabel(4), '4 items');
  assert.equal(digestItemCountLabel(-2), '0 items');
});

test('digestSenderLabel prefers sender name and falls back to address or placeholder', () => {
  const base = {
    senderName: 'Registrar',
    senderAddress: 'registrar@example.edu',
  };
  assert.equal(digestSenderLabel(base), 'Registrar');
  assert.equal(digestSenderLabel({ ...base, senderName: '   ' }), 'registrar@example.edu');
  assert.equal(
    digestSenderLabel({ ...base, senderName: '', senderAddress: '' }),
    'Unknown sender',
  );
});

function digest(dateKey) {
  return {
    id: `id-${dateKey}`,
    dateKey,
    overallSummary: 'summary',
    items: [],
    generatedAt: '2026-12-18T12:00:00Z',
    trigger: 'manual',
    itemCount: 0,
  };
}

test('resolveDigestCardView shows the requested digest for its date without fallback', () => {
  const requested = digest('2026-12-17');
  const view = resolveDigestCardView('Yesterday · 2026-12-17', requested, digest('2026-12-16'));
  assert.equal(view.digest, requested);
  assert.equal(view.isLatestFallback, false);
  assert.equal(view.badgeLabel, 'Yesterday · 2026-12-17');
  assert.equal(view.fallbackNotice, null);
});

test('resolveDigestCardView falls back to the latest digest and labels its date', () => {
  const latest = digest('2026-12-16');
  const view = resolveDigestCardView('Today · 2026-12-18', null, latest);
  assert.equal(view.digest, latest);
  assert.equal(view.isLatestFallback, true);
  assert.equal(view.badgeLabel, 'Latest · 2026-12-16');
  assert.equal(view.fallbackNotice, 'Showing the latest digest from 2026-12-16.');
});

test('resolveDigestCardView returns an empty state when no digest or history exists', () => {
  const view = resolveDigestCardView('Today · 2026-12-18', null, null);
  assert.equal(view.digest, null);
  assert.equal(view.isLatestFallback, false);
  assert.equal(view.badgeLabel, 'Today · 2026-12-18');
  assert.equal(view.fallbackNotice, null);
});

test('nextDigestHistoryLimit steps by 30 and clamps at backend MaxHistoryLimit 90', () => {
  assert.equal(nextDigestHistoryLimit(30), 60);
  assert.equal(nextDigestHistoryLimit(60), 90);
  assert.equal(nextDigestHistoryLimit(90), 90);
  assert.equal(nextDigestHistoryLimit(120), 90);
});

test('showLoadMoreDigestHistory only offers more when a full page loaded below the cap', () => {
  assert.equal(showLoadMoreDigestHistory(30, 30), true);
  assert.equal(showLoadMoreDigestHistory(60, 60), true);
  assert.equal(showLoadMoreDigestHistory(29, 30), false);
  assert.equal(showLoadMoreDigestHistory(0, 30), false);
  assert.equal(showLoadMoreDigestHistory(90, 90), false);
  assert.equal(showLoadMoreDigestHistory(60, 90), false);
});
