import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCreateNoteBody } from '../src/features/notes/notesPayload.ts';

test('buildCreateNoteBody omits allowAgentRead when unspecified so backend preference applies', () => {
  const body = buildCreateNoteBody({ title: 'New note', content: 'Body' });
  assert.equal('allowAgentRead' in body, false);
});

test('buildCreateNoteBody preserves explicit allowAgentRead overrides', () => {
  const privateBody = buildCreateNoteBody({
    title: 'Private note',
    content: 'Body',
    allowAgentRead: false,
  });
  assert.equal(privateBody.allowAgentRead, false);

  const publicBody = buildCreateNoteBody({
    title: 'Public note',
    content: 'Body',
    allowAgentRead: true,
  });
  assert.equal(publicBody.allowAgentRead, true);
});
