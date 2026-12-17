interface PasswordRulesProps {
  hasMinLength: boolean;
  hasMixedChars: boolean;
  passwordsMatch: boolean;
}

export function PasswordRules({
  hasMinLength,
  hasMixedChars,
  passwordsMatch,
}: PasswordRulesProps) {
  return (
    <ul className="password-rules" aria-label="Password requirements">
      <li className={hasMinLength ? 'is-met' : ''}>
        <span
          className="status-dot"
          data-state={hasMinLength ? 'ok' : 'offline'}
          aria-hidden="true"
        />
        <span>At least 12 characters</span>
      </li>
      <li className={hasMixedChars ? 'is-met' : ''}>
        <span
          className="status-dot"
          data-state={hasMixedChars ? 'ok' : 'offline'}
          aria-hidden="true"
        />
        <span>Uppercase, lowercase, and number or symbol</span>
      </li>
      <li className={passwordsMatch ? 'is-met' : ''}>
        <span
          className="status-dot"
          data-state={passwordsMatch ? 'ok' : 'offline'}
          aria-hidden="true"
        />
        <span>Matches confirmation</span>
      </li>
    </ul>
  );
}
