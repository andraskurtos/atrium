import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMailboxPayload,
  defaultMailboxPort,
  draftFromMailbox,
  emptyMailboxDraft,
  validateMailboxDraft,
} from '../src/features/email/emailHelpers.ts';

test('defaultMailboxPort switches between SSL (993) and plain (143) defaults', () => {
  assert.equal(defaultMailboxPort(true), 993);
  assert.equal(defaultMailboxPort(false), 143);
});

test('emptyMailboxDraft defaults to SSL 993 with both toggles enabled', () => {
  const draft = emptyMailboxDraft();
  assert.equal(draft.port, '993');
  assert.equal(draft.useSsl, true);
  assert.equal(draft.summariesEnabled, true);
  assert.equal(draft.suggestionsEnabled, true);
  assert.equal(draft.password, '');
});

test('validateMailboxDraft requires label, host, port, username, and password on create', () => {
  assert.equal(validateMailboxDraft(emptyMailboxDraft(), { requirePassword: true }), 'Label is required.');
  assert.equal(
    validateMailboxDraft({ ...emptyMailboxDraft(), label: 'Uni' }, { requirePassword: true }),
    'IMAP host is required.',
  );
  assert.equal(
    validateMailboxDraft(
      { ...emptyMailboxDraft(), label: 'Uni', host: 'imap.example.edu', port: '70000' },
      { requirePassword: true },
    ),
    'Port must be between 1 and 65535.',
  );
  assert.equal(
    validateMailboxDraft(
      { ...emptyMailboxDraft(), label: 'Uni', host: 'imap.example.edu', username: 'me@example.edu' },
      { requirePassword: true },
    ),
    'App password is required.',
  );
  assert.equal(
    validateMailboxDraft(
      {
        ...emptyMailboxDraft(),
        label: 'Uni',
        host: 'imap.example.edu',
        username: 'me@example.edu',
        password: 'secret',
      },
      { requirePassword: true },
    ),
    null,
  );
});

test('validateMailboxDraft allows a blank password when editing an existing mailbox', () => {
  const draft = {
    ...emptyMailboxDraft(),
    label: 'Uni',
    host: 'imap.example.edu',
    username: 'me@example.edu',
  };
  assert.equal(validateMailboxDraft(draft, { requirePassword: false }), null);
});

test('validateMailboxDraft rejects hosts with whitespace', () => {
  const draft = {
    ...emptyMailboxDraft(),
    label: 'Uni',
    host: 'imap example.edu',
    username: 'me@example.edu',
    password: 'secret',
  };
  assert.equal(validateMailboxDraft(draft, { requirePassword: true }), 'IMAP host cannot contain spaces.');
});

test('buildMailboxPayload trims fields and includes password only when requested', () => {
  const draft = {
    ...emptyMailboxDraft(),
    label: '  Uni Mail  ',
    host: ' imap.example.edu ',
    port: '143',
    username: ' student@example.edu ',
    password: ' app-secret ',
    useSsl: false,
    summariesEnabled: false,
    suggestionsEnabled: true,
  };

  assert.deepEqual(buildMailboxPayload(draft, { includePassword: true }), {
    label: 'Uni Mail',
    host: 'imap.example.edu',
    port: 143,
    username: 'student@example.edu',
    password: 'app-secret',
    useSsl: false,
    summariesEnabled: false,
    suggestionsEnabled: true,
  });

  assert.deepEqual(buildMailboxPayload(draft, { includePassword: false }), {
    label: 'Uni Mail',
    host: 'imap.example.edu',
    port: 143,
    username: 'student@example.edu',
    useSsl: false,
    summariesEnabled: false,
    suggestionsEnabled: true,
  });

  const blankPasswordUpdate = buildMailboxPayload(
    { ...draft, password: '   ' },
    { includePassword: true },
  );
  assert.equal('password' in blankPasswordUpdate, false);
});

test('draftFromMailbox never copies the stored password', () => {
  const draft = draftFromMailbox({
    id: 'mailbox-1',
    label: 'Uni Mail',
    host: 'imap.example.edu',
    port: 993,
    username: 'student@example.edu',
    useSsl: true,
    summariesEnabled: true,
    suggestionsEnabled: false,
    hasPassword: true,
    lastSyncAt: null,
    createdAt: '2026-12-18T00:00:00Z',
    updatedAt: '2026-12-18T00:00:00Z',
  });
  assert.equal(draft.label, 'Uni Mail');
  assert.equal(draft.port, '993');
  assert.equal(draft.password, '');
  assert.equal(draft.suggestionsEnabled, false);
});
