import test from 'node:test';
import assert from 'node:assert/strict';
import {
  digestDayHeading,
  digestItemCountLabel,
  digestSenderLabel,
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
