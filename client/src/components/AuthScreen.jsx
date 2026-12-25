import { useEffect, useState } from 'react';
import OtpInput from './OtpInput';
import PasswordInput from './PasswordInput';
import {
  AlertIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  ClockIcon,
  LogoIcon,
  MailIcon,
  ShieldIcon,
  UserIcon,
} from './Icons';

function formatCountdown(totalSeconds) {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

async function readApiError(response, fallback) {
  try {
    const data = await response.json();
    return data;
  } catch {
    return { error: fallback };
  }
}

export default function AuthScreen({ authBaseUrl, onAuthenticated, initialBanner }) {
  // 'login' | 'register' | 'verify-registration' | 'forgot-password' | 'verify-reset' | 'reset-password'
  const [step, setStep] = useState('login');

  // Shared form fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');

  // Timers (seconds)
  const [expirySeconds, setExpirySeconds] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  // Feedback & loading states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState(initialBanner || '');

  useEffect(() => {
    if (initialBanner) {
      setSuccessMessage(initialBanner);
    }
  }, [initialBanner]);

  // Countdown tick for OTP expiry (5 min) and resend cooldown (60 sec)
  useEffect(() => {
    const isOtpStep = step === 'verify-registration' || step === 'verify-reset';
    if (!isOtpStep) return;

    const timer = setInterval(() => {
      setExpirySeconds((prev) => (prev > 0 ? prev - 1 : 0));
      setCooldownSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(timer);
  }, [step]);

  const clearFeedback = () => {
    setErrorMessage('');
    setSuccessMessage('');
  };

  const switchStep = (nextStep) => {
    clearFeedback();
    setOtp('');
    setStep(nextStep);
  };

  /**
   * 1. LOGIN
   */
  const handleLogin = async (e) => {
    e.preventDefault();
    clearFeedback();

    if (!email.trim() || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(`${authBaseUrl}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: email.trim(), password }),
      });

      if (!response.ok) {
        const data = await readApiError(response, 'Unable to log in. Please try again.');
        setErrorMessage(data.error || 'Invalid email or password.');
        return;
      }

      const data = await response.json();
      setPassword('');
      onAuthenticated(data.user, 'Welcome back to NoteFlow!');
    } catch {
      setErrorMessage(
        'Cannot connect to the backend server. Please make sure the Express server is running on port 5000.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * 2. REGISTER — sends real 6-digit OTP via Nodemailer SMTP
   */
  const handleRegister = async (e) => {
    e.preventDefault();
    clearFeedback();

    if (name.trim().length < 2) {
      setErrorMessage('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!email.trim()) {
      setErrorMessage('Please enter your email address.');
      return;
    }
    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(`${authBaseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
          confirmPassword,
        }),
      });

      const data = await readApiError(response, 'Unable to start registration.');

      if (!response.ok) {
        setErrorMessage(data.error || 'Registration failed.');
        if (data.retryAfterSeconds) {
          setCooldownSeconds(data.retryAfterSeconds);
        }
        return;
      }

      setEmail(data.email || email.trim());
      setPassword('');
      setConfirmPassword('');
      setOtp('');
      setExpirySeconds(data.expiresInSeconds || 300);
      setCooldownSeconds(data.cooldownSeconds || 60);
      setSuccessMessage(data.message || 'Verification code sent to your email.');
      setStep('verify-registration');
    } catch {
      setErrorMessage(
        'Cannot connect to the backend server. Please make sure the Express server is running on port 5000.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * 3. VERIFY REGISTRATION OTP
   */
  const handleVerifyRegistrationOtp = async (e) => {
    e.preventDefault();
    clearFeedback();

    if (!/^\d{6}$/.test(otp)) {
      setErrorMessage('Please enter all 6 digits of your verification code.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(`${authBaseUrl}/verify-registration-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: email.trim(), otp }),
      });

      const data = await readApiError(response, 'Verification failed.');
      if (!response.ok) {
        setErrorMessage(data.error || 'Invalid verification code.');
        return;
      }

      onAuthenticated(data.user, 'Email verified! Welcome to NoteFlow.');
    } catch {
      setErrorMessage('Cannot connect to the server to verify your code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * 4. RESEND REGISTRATION OTP
   */
  const handleResendRegistrationOtp = async () => {
    if (cooldownSeconds > 0 || isResending) return;
    clearFeedback();
    setIsResending(true);

    try {
      const response = await fetch(`${authBaseUrl}/resend-registration-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: email.trim() }),
      });

      const data = await readApiError(response, 'Unable to resend verification code.');
      if (!response.ok) {
        setErrorMessage(data.error || 'Failed to resend code.');
        if (data.retryAfterSeconds) {
          setCooldownSeconds(data.retryAfterSeconds);
        }
        return;
      }

      setOtp('');
      setExpirySeconds(data.expiresInSeconds || 300);
      setCooldownSeconds(data.cooldownSeconds || 60);
      setSuccessMessage(data.message || 'A new verification code has been sent.');
    } catch {
      setErrorMessage('Cannot connect to the server to resend your code.');
    } finally {
      setIsResending(false);
    }
  };

  /**
   * 5. FORGOT PASSWORD — send reset OTP
   */
  const handleForgotPassword = async (e) => {
    e?.preventDefault();
    clearFeedback();

    if (!email.trim()) {
      setErrorMessage('Please enter your registered email address.');
      return;
    }

    const isResendAction = step === 'verify-reset';
    if (isResendAction) {
      setIsResending(true);
    } else {
      setIsSubmitting(true);
    }

    try {
      const response = await fetch(`${authBaseUrl}/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: email.trim() }),
      });

      const data = await readApiError(response, 'Unable to process password reset request.');
      if (!response.ok) {
        setErrorMessage(data.error || 'Request failed.');
        if (data.retryAfterSeconds) {
          setCooldownSeconds(data.retryAfterSeconds);
        }
        return;
      }

      setOtp('');
      setExpirySeconds(data.expiresInSeconds || 300);
      setCooldownSeconds(data.cooldownSeconds || 60);
      setSuccessMessage(
        data.message ||
          'If an account is registered with that email address, a 6-digit password reset code has been sent.'
      );
      setStep('verify-reset');
    } catch {
      setErrorMessage('Cannot connect to the backend server. Please try again.');
    } finally {
      setIsSubmitting(false);
      setIsResending(false);
    }
  };

  /**
   * 6. VERIFY PASSWORD RESET OTP
   */
  const handleVerifyResetOtp = async (e) => {
    e.preventDefault();
    clearFeedback();

    if (!/^\d{6}$/.test(otp)) {
      setErrorMessage('Please enter all 6 digits of your reset code.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(`${authBaseUrl}/verify-reset-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: email.trim(), otp }),
      });

      const data = await readApiError(response, 'Verification failed.');
      if (!response.ok) {
        setErrorMessage(data.error || 'Invalid or expired reset code.');
        return;
      }

      setResetToken(data.resetToken);
      setPassword('');
      setConfirmPassword('');
      setSuccessMessage('Code verified! Choose a strong new password below.');
      setStep('reset-password');
    } catch {
      setErrorMessage('Cannot connect to the server to verify your reset code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * 7. RESET PASSWORD
   */
  const handleResetPassword = async (e) => {
    e.preventDefault();
    clearFeedback();

    if (password.length < 8) {
      setErrorMessage('New password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(`${authBaseUrl}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ resetToken, password, confirmPassword }),
      });

      const data = await readApiError(response, 'Unable to reset password.');
      if (!response.ok) {
        setErrorMessage(data.error || 'Password reset failed.');
        return;
      }

      setResetToken('');
      setPassword('');
      setConfirmPassword('');
      setOtp('');
      setStep('login');
      setSuccessMessage(
        data.message || 'Password reset successfully! Log in with your new password.'
      );
    } catch {
      setErrorMessage('Cannot connect to the server to reset your password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="bg-glow bg-glow-blue" aria-hidden="true" />
      <div className="bg-glow bg-glow-purple" aria-hidden="true" />

      <div className="auth-card">
        {/* Brand header */}
        <div className="auth-brand">
          <div className="brand-logo" aria-hidden="true">
            <LogoIcon size={22} />
          </div>
          <div>
            <span className="brand-name auth-brand-name">NoteFlow</span>
            <span className="brand-tagline">Secure Personal Notes</span>
          </div>
        </div>

        {/* Status feedback banners */}
        {errorMessage && (
          <div className="inline-alert error" role="alert">
            <AlertIcon size={18} />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="inline-alert success" role="status">
            <CheckCircleIcon size={18} />
            <span>{successMessage}</span>
          </div>
        )}

        {/* LOGIN */}
        {step === 'login' && (
          <form onSubmit={handleLogin} className="auth-form" noValidate>
            <div className="auth-heading">
              <h1>Welcome back</h1>
              <p>Log in to access your private notes synced with SQLite.</p>
            </div>

            <div className="form-group">
              <label htmlFor="login-email" className="form-label">
                Email Address
              </label>
              <div className="input-with-icon">
                <span className="input-leading-icon" aria-hidden="true">
                  <MailIcon size={17} />
                </span>
                <input
                  id="login-email"
                  type="email"
                  className="auth-input"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <PasswordInput
              id="login-password"
              label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isSubmitting}
              autoComplete="current-password"
            />

            <div className="auth-inline-row">
              <button
                type="button"
                className="text-link"
                onClick={() => switchStep('forgot-password')}
              >
                Forgot Password?
              </button>
            </div>

            <button type="submit" className="btn btn-primary auth-submit" disabled={isSubmitting}>
              {isSubmitting && <span className="btn-spinner" aria-hidden="true" />}
              {isSubmitting ? 'Signing in...' : 'Log In'}
            </button>

            <p className="auth-switch">
              Don&apos;t have an account?{' '}
              <button
                type="button"
                className="text-link strong"
                onClick={() => {
                  setPassword('');
                  setConfirmPassword('');
                  switchStep('register');
                }}
              >
                Create Account
              </button>
            </p>
          </form>
        )}

        {/* REGISTER */}
        {step === 'register' && (
          <form onSubmit={handleRegister} className="auth-form" noValidate>
            <div className="auth-heading">
              <h1>Create your account</h1>
              <p>We&apos;ll send a 6-digit OTP to verify your email address.</p>
            </div>

            <div className="form-group">
              <label htmlFor="reg-name" className="form-label">
                Full Name
              </label>
              <div className="input-with-icon">
                <span className="input-leading-icon" aria-hidden="true">
                  <UserIcon size={17} />
                </span>
                <input
                  id="reg-name"
                  type="text"
                  className="auth-input"
                  placeholder="Alex Johnson"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="reg-email" className="form-label">
                Email Address
              </label>
              <div className="input-with-icon">
                <span className="input-leading-icon" aria-hidden="true">
                  <MailIcon size={17} />
                </span>
                <input
                  id="reg-email"
                  type="email"
                  className="auth-input"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <PasswordInput
              id="reg-password"
              label="Password"
              placeholder="Create a strong password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isSubmitting}
              showStrength
              autoComplete="new-password"
            />

            <PasswordInput
              id="reg-confirm"
              label="Confirm Password"
              placeholder="Re-enter your password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={isSubmitting}
              autoComplete="new-password"
            />

            <button type="submit" className="btn btn-primary auth-submit" disabled={isSubmitting}>
              {isSubmitting && <span className="btn-spinner" aria-hidden="true" />}
              {isSubmitting ? 'Sending Verification Code...' : 'Send OTP & Continue'}
            </button>

            <p className="auth-switch">
              Already have an account?{' '}
              <button
                type="button"
                className="text-link strong"
                onClick={() => switchStep('login')}
              >
                Log In
              </button>
            </p>
          </form>
        )}

        {/* VERIFY REGISTRATION OTP */}
        {step === 'verify-registration' && (
          <form onSubmit={handleVerifyRegistrationOtp} className="auth-form" noValidate>
            <div className="otp-shield-icon">
              <ShieldIcon size={26} />
            </div>

            <div className="auth-heading center">
              <h1>Verify your email</h1>
              <p>
                Enter the 6-digit code sent to{' '}
                <strong className="email-highlight">{email}</strong>
              </p>
              <button
                type="button"
                className="text-link change-email-btn"
                onClick={() => switchStep('register')}
              >
                Change email address
              </button>
            </div>

            <OtpInput value={otp} onChange={setOtp} disabled={isSubmitting} />

            <div className={`otp-timer-pill ${expirySeconds === 0 ? 'expired' : ''}`}>
              <ClockIcon size={14} />
              <span>
                {expirySeconds > 0
                  ? `Code expires in ${formatCountdown(expirySeconds)}`
                  : 'Code expired — please request a new OTP'}
              </span>
            </div>

            <button
              type="submit"
              className="btn btn-primary auth-submit"
              disabled={isSubmitting || otp.length !== 6}
            >
              {isSubmitting && <span className="btn-spinner" aria-hidden="true" />}
              {isSubmitting ? 'Verifying...' : 'Verify OTP'}
            </button>

            <div className="resend-row">
              <span>Didn&apos;t receive the code?</span>
              <button
                type="button"
                className="text-link strong"
                onClick={handleResendRegistrationOtp}
                disabled={cooldownSeconds > 0 || isResending}
              >
                {isResending
                  ? 'Sending...'
                  : cooldownSeconds > 0
                    ? `Resend OTP in ${cooldownSeconds}s`
                    : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}

        {/* FORGOT PASSWORD */}
        {step === 'forgot-password' && (
          <form onSubmit={handleForgotPassword} className="auth-form" noValidate>
            <button
              type="button"
              className="btn btn-ghost auth-back-btn"
              onClick={() => switchStep('login')}
            >
              <ArrowLeftIcon size={15} />
              Back to Login
            </button>

            <div className="auth-heading">
              <h1>Forgot password?</h1>
              <p>Enter your registered email and we&apos;ll send a 6-digit reset OTP.</p>
            </div>

            <div className="form-group">
              <label htmlFor="forgot-email" className="form-label">
                Registered Email Address
              </label>
              <div className="input-with-icon">
                <span className="input-leading-icon" aria-hidden="true">
                  <MailIcon size={17} />
                </span>
                <input
                  id="forgot-email"
                  type="email"
                  className="auth-input"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <button type="submit" className="btn btn-primary auth-submit" disabled={isSubmitting}>
              {isSubmitting && <span className="btn-spinner" aria-hidden="true" />}
              {isSubmitting ? 'Sending Reset Code...' : 'Send Reset OTP'}
            </button>
          </form>
        )}

        {/* VERIFY RESET OTP */}
        {step === 'verify-reset' && (
          <form onSubmit={handleVerifyResetOtp} className="auth-form" noValidate>
            <div className="otp-shield-icon purple">
              <ShieldIcon size={26} />
            </div>

            <div className="auth-heading center">
              <h1>Enter reset code</h1>
              <p>
                Enter the 6-digit password reset code sent to{' '}
                <strong className="email-highlight">{email}</strong>
              </p>
              <button
                type="button"
                className="text-link change-email-btn"
                onClick={() => switchStep('forgot-password')}
              >
                Change email address
              </button>
            </div>

            <OtpInput value={otp} onChange={setOtp} disabled={isSubmitting} />

            <div className={`otp-timer-pill ${expirySeconds === 0 ? 'expired' : ''}`}>
              <ClockIcon size={14} />
              <span>
                {expirySeconds > 0
                  ? `Code expires in ${formatCountdown(expirySeconds)}`
                  : 'Code expired — please request a new OTP'}
              </span>
            </div>

            <button
              type="submit"
              className="btn btn-primary auth-submit"
              disabled={isSubmitting || otp.length !== 6}
            >
              {isSubmitting && <span className="btn-spinner" aria-hidden="true" />}
              {isSubmitting ? 'Verifying...' : 'Verify OTP'}
            </button>

            <div className="resend-row">
              <span>Didn&apos;t receive the code?</span>
              <button
                type="button"
                className="text-link strong"
                onClick={handleForgotPassword}
                disabled={cooldownSeconds > 0 || isResending}
              >
                {isResending
                  ? 'Sending...'
                  : cooldownSeconds > 0
                    ? `Resend OTP in ${cooldownSeconds}s`
                    : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}

        {/* RESET PASSWORD */}
        {step === 'reset-password' && (
          <form onSubmit={handleResetPassword} className="auth-form" noValidate>
            <div className="auth-heading">
              <h1>Set a new password</h1>
              <p>Choose a strong new password for your NoteFlow account.</p>
            </div>

            <PasswordInput
              id="reset-password"
              label="New Password"
              placeholder="Enter new password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isSubmitting}
              showStrength
              autoComplete="new-password"
            />

            <PasswordInput
              id="reset-confirm"
              label="Confirm New Password"
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={isSubmitting}
              autoComplete="new-password"
            />

            <button type="submit" className="btn btn-primary auth-submit" disabled={isSubmitting}>
              {isSubmitting && <span className="btn-spinner" aria-hidden="true" />}
              {isSubmitting ? 'Updating Password...' : 'Reset Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
