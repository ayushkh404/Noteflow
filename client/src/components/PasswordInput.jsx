import { useState } from 'react';
import { EyeIcon, EyeOffIcon, LockIcon } from './Icons';

/**
 * Evaluate password strength on a 0–4 scale for live visual feedback.
 */
export function getPasswordStrength(password) {
  if (!password) return { score: 0, label: '', colorClass: '' };

  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password) || password.length >= 12) score += 1;

  if (score <= 1) return { score: 1, label: 'Weak', colorClass: 'weak' };
  if (score === 2) return { score: 2, label: 'Fair', colorClass: 'fair' };
  if (score === 3) return { score: 3, label: 'Good', colorClass: 'good' };
  return { score: 4, label: 'Strong', colorClass: 'strong' };
}

export default function PasswordInput({
  id,
  label,
  value,
  onChange,
  placeholder = 'Enter your password',
  disabled = false,
  error = '',
  showStrength = false,
  autoComplete = 'current-password',
}) {
  const [visible, setVisible] = useState(false);
  const strength = showStrength ? getPasswordStrength(value) : null;

  return (
    <div className="form-group">
      <label htmlFor={id} className="form-label">
        {label}
      </label>

      <div className={`input-with-icon ${error ? 'has-error' : ''}`}>
        <span className="input-leading-icon" aria-hidden="true">
          <LockIcon size={17} />
        </span>
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          className="auth-input"
          placeholder={placeholder}
          value={value}
          onChange={onChange}
          disabled={disabled}
          autoComplete={autoComplete}
        />
        <button
          type="button"
          className="password-toggle-btn"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          tabIndex={0}
        >
          {visible ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
        </button>
      </div>

      {showStrength && value && (
        <div className="strength-meter" aria-live="polite">
          <div className="strength-bars">
            {[1, 2, 3, 4].map((step) => (
              <span
                key={step}
                className={`strength-bar ${strength.score >= step ? strength.colorClass : ''}`}
              />
            ))}
          </div>
          <span className={`strength-label ${strength.colorClass}`}>
            Strength: {strength.label}
          </span>
        </div>
      )}

      {showStrength && !error && (
        <span className="field-hint">
          Use 8+ characters with uppercase, lowercase, and at least one number.
        </span>
      )}

      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
