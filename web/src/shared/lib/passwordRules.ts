export const PASSWORD_MIN_LENGTH = 12;

export interface PasswordRuleState {
  hasMinLength: boolean;
  hasMixedChars: boolean;
  passwordsMatch: boolean;
}

export function hasMinPasswordLength(password: string): boolean {
  return password.length >= PASSWORD_MIN_LENGTH;
}

export function hasMixedPasswordCharacters(password: string): boolean {
  return (
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)
  );
}

export function passwordsMatch(password: string, confirmPassword: string): boolean {
  return password.length > 0 && password === confirmPassword;
}

export function evaluatePasswordRules(
  password: string,
  confirmPassword: string,
): PasswordRuleState {
  return {
    hasMinLength: hasMinPasswordLength(password),
    hasMixedChars: hasMixedPasswordCharacters(password),
    passwordsMatch: passwordsMatch(password, confirmPassword),
  };
}
