import test from 'node:test';
import assert from 'node:assert/strict';

const { errorMessage } = await import('../src/shared/lib/errorMessage.ts');

test('errorMessage returns the message of an Error', () => {
  assert.equal(errorMessage(new Error('Something broke'), 'Fallback'), 'Something broke');
});

test('errorMessage returns the fallback for non-Error thrown values', () => {
  assert.equal(errorMessage('plain string', 'Fallback'), 'Fallback');
  assert.equal(errorMessage({ message: 'not an Error' }, 'Fallback'), 'Fallback');
  assert.equal(errorMessage(null, 'Fallback'), 'Fallback');
  assert.equal(errorMessage(undefined, 'Fallback'), 'Fallback');
});

test('errorMessage preserves Error subclasses and empty messages', () => {
  class ApiError extends Error {}
  assert.equal(errorMessage(new ApiError('API failure'), 'Fallback'), 'API failure');
  assert.equal(errorMessage(new Error(''), 'Fallback'), '');
});
