import test from 'node:test';
import assert from 'node:assert/strict';

const {
  PASSWORD_MIN_LENGTH,
  hasMinPasswordLength,
  hasMixedPasswordCharacters,
  passwordsMatch,
  evaluatePasswordRules,
} = await import('../src/features/account/passwordRules.ts');

test('PASSWORD_MIN_LENGTH is 12', () => {
  assert.equal(PASSWORD_MIN_LENGTH, 12);
});

test('hasMinPasswordLength requires at least 12 characters', () => {
  assert.equal(hasMinPasswordLength(''), false);
  assert.equal(hasMinPasswordLength('Short1Aa'), false);
  assert.equal(hasMinPasswordLength('Abcdefghij1!'), true);
  assert.equal(hasMinPasswordLength('Abcdefghijk1'), true);
});

test('hasMixedPasswordCharacters requires lowercase, uppercase and digit or symbol', () => {
  assert.equal(hasMixedPasswordCharacters(''), false);
  assert.equal(hasMixedPasswordCharacters('alllowercase12345'), false);
  assert.equal(hasMixedPasswordCharacters('ALLUPPERCASE12345'), false);
  assert.equal(hasMixedPasswordCharacters('LowerUpperOnlyxx'), false);
  assert.equal(hasMixedPasswordCharacters('LowerUpper1234xx'), true);
  assert.equal(hasMixedPasswordCharacters('LowerUpper!!!!xx'), true);
  assert.equal(hasMixedPasswordCharacters('LowerUpperxxxxxx'), false);
});

test('passwordsMatch requires a non-empty password matching confirmation', () => {
  assert.equal(passwordsMatch('', ''), false);
  assert.equal(passwordsMatch('Secret12345!', ''), false);
  assert.equal(passwordsMatch('Secret12345!', 'Secret12345!'), true);
  assert.equal(passwordsMatch('Secret12345!', 'Secret12345?'), false);
});

test('evaluatePasswordRules reports all three rule states', () => {
  assert.deepEqual(evaluatePasswordRules('', ''), {
    hasMinLength: false,
    hasMixedChars: false,
    passwordsMatch: false,
  });

  assert.deepEqual(evaluatePasswordRules('Weak', 'Weak'), {
    hasMinLength: false,
    hasMixedChars: false,
    passwordsMatch: true,
  });

  assert.deepEqual(evaluatePasswordRules('StrongPass123!', 'StrongPass123!'), {
    hasMinLength: true,
    hasMixedChars: true,
    passwordsMatch: true,
  });

  assert.deepEqual(evaluatePasswordRules('StrongPass123!', 'OtherPass123!'), {
    hasMinLength: true,
    hasMixedChars: true,
    passwordsMatch: false,
  });
});
