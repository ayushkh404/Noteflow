const crypto = require('node:crypto');

const SESSION_COOKIE_NAME = 'noteflow_session';
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const PENDING_REGISTRATION_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes
const RESET_TOKEN_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const MAX_OTP_ATTEMPTS = 5;

/**
 * Generate a cryptographically secure 6-digit numeric OTP string.
 */
function generateOtp() {
  return crypto.randomInt(100000, 1000000).toString();
}

/**
 * Hash an OTP using scrypt with a unique random salt so plaintext OTPs are never stored.
 */
function hashOtp(otp) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(otp, salt, 32).toString('hex');
  return { hash, salt };
}

/**
 * Verify a candidate OTP against its stored scrypt hash using timing-safe comparison.
 */
function verifyOtpHash(candidateOtp, storedHash, storedSalt) {
  if (typeof candidateOtp !== 'string' || !storedHash || !storedSalt) {
    return false;
  }
  const derived = crypto.scryptSync(candidateOtp, storedSalt, 32);
  const expected = Buffer.from(storedHash, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Create a SHA-256 hash for opaque session tokens, reset tokens, or cooldown keys.
 */
function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

/**
 * Generate a cryptographically secure opaque token (for sessions or password reset).
 */
function generateOpaqueToken() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Parse Cookie header into a key/value object without requiring an extra package.
 */
function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return cookies;
  }
  for (const pair of cookieHeader.split(';')) {
    const separatorIdx = pair.indexOf('=');
    if (separatorIdx === -1) continue;
    const key = pair.slice(0, separatorIdx).trim();
    const val = pair.slice(separatorIdx + 1).trim();
    if (key) {
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

/**
 * Set the HttpOnly session cookie on the Express response.
 */
function setSessionCookie(res, rawToken) {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'none',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_DURATION_MS,
    path: '/',
  });
}

/**
 * Clear the HttpOnly session cookie on logout or password reset.
 */
function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'none',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  });
}

/**
 * Normalize and validate an email address.
 */
function normalizeEmail(email) {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase();
}

function isValidEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  return typeof email === 'string' && email.length <= 254 && emailRegex.test(email);
}

/**
 * Validate password complexity rules consistently across signup and reset.
 */
function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include uppercase, lowercase, and at least one number.';
  }
  return null;
}

module.exports = {
  SESSION_COOKIE_NAME,
  SESSION_DURATION_MS,
  OTP_EXPIRY_MS,
  RESEND_COOLDOWN_MS,
  PENDING_REGISTRATION_EXPIRY_MS,
  RESET_TOKEN_EXPIRY_MS,
  MAX_OTP_ATTEMPTS,
  generateOtp,
  hashOtp,
  verifyOtpHash,
  sha256,
  generateOpaqueToken,
  parseCookies,
  setSessionCookie,
  clearSessionCookie,
  normalizeEmail,
  isValidEmail,
  validatePassword,
};
