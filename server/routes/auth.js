const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../database/db');
const { cleanupExpiredAuthRecords } = require('../database/db');
const { requireAuth } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const {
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
} = require('../utils/security');
const {
  isSmtpConfigured,
  sendRegistrationOtpEmail,
  sendPasswordResetOtpEmail,
} = require('../utils/emailService');

const router = express.Router();

// Rate limiters for auth and OTP endpoints
const otpRequestLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: 'Too many OTP requests from this IP. Please try again in a few minutes.',
});

const otpVerifyLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many verification attempts. Please wait a few minutes and try again.',
});

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: 'Too many login attempts. Please wait a few minutes and try again.',
});

// Track forgot-password resend cooldown uniformly for both registered and unregistered emails
// so cooldown timing never leaks whether an account exists.
const forgotCooldowns = new Map();

function createSessionForUser(res, userId) {
  const rawToken = generateOpaqueToken();
  const tokenHash = sha256(rawToken);
  const expiresAt = Date.now() + SESSION_DURATION_MS;

  db.prepare(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES (?, ?, ?)`
  ).run(userId, tokenHash, expiresAt);

  setSessionCookie(res, rawToken);
}

function smtpNotConfiguredResponse(res) {
  return res.status(503).json({
    error:
      'Email delivery is not configured on the server. Please set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM in server/.env and restart the backend.',
  });
}

function getRemainingCooldownSeconds(lastSentAt) {
  if (!lastSentAt) return 0;
  const elapsed = Date.now() - lastSentAt;
  if (elapsed >= RESEND_COOLDOWN_MS) return 0;
  return Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
}

/**
 * POST /api/auth/register
 * Step 1 of signup: validate inputs, hash password, send 6-digit OTP via SMTP,
 * and store temporary pending registration (NO active user created yet).
 */
router.post('/register', otpRequestLimiter, async (req, res, next) => {
  try {
    cleanupExpiredAuthRecords();

    const { name, email: rawEmail, password, confirmPassword } = req.body || {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const email = normalizeEmail(rawEmail);

    if (cleanName.length < 2 || cleanName.length > 80) {
      return res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
    }

    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const passwordError = validatePassword(password);
    if (passwordError) {
      return res.status(400).json({ error: passwordError });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    // Enforce unique verified email addresses
    const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingUser) {
      return res.status(409).json({
        error: 'An account with this email already exists. Please log in instead.',
      });
    }

    // Refuse to fake email delivery if SMTP credentials are missing
    if (!isSmtpConfigured()) {
      return smtpNotConfiguredResponse(res);
    }

    // Enforce 60-second resend cooldown
    const latestOtp = db
      .prepare(
        `SELECT last_sent_at FROM email_otps
         WHERE email = ? AND purpose = 'registration'
         ORDER BY id DESC LIMIT 1`
      )
      .get(email);

    const retryAfterSeconds = getRemainingCooldownSeconds(latestOtp?.last_sent_at);
    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds} seconds before requesting a new verification code.`,
        retryAfterSeconds,
      });
    }

    // Hash password BEFORE storing even in the temporary pending registration table
    const passwordHash = await bcrypt.hash(password, 10);
    const otp = generateOtp();
    const { hash: otpHash, salt: otpSalt } = hashOtp(otp);

    // Send real email first so failed SMTP calls do not leave stale OTPs behind
    try {
      await sendRegistrationOtpEmail(email, cleanName, otp);
    } catch (emailErr) {
      console.error('Registration email delivery failed:', emailErr.message);
      return res.status(502).json({
        error:
          'Failed to send verification email. Please verify the SMTP settings in server/.env and try again.',
      });
    }

    const now = Date.now();
    const pendingExpiresAt = now + PENDING_REGISTRATION_EXPIRY_MS;
    const otpExpiresAt = now + OTP_EXPIRY_MS;

    // Save or refresh pending registration
    db.prepare(
      `INSERT INTO pending_registrations (name, email, password_hash, expires_at, updated_at)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(email) DO UPDATE SET
         name = excluded.name,
         password_hash = excluded.password_hash,
         expires_at = excluded.expires_at,
         updated_at = CURRENT_TIMESTAMP`
    ).run(cleanName, email, passwordHash, pendingExpiresAt);

    // Invalidate all previous registration OTPs for this email
    db.prepare("DELETE FROM email_otps WHERE email = ? AND purpose = 'registration'").run(email);

    // Store ONLY the scrypt hash and salt of the new OTP
    db.prepare(
      `INSERT INTO email_otps (email, purpose, otp_hash, otp_salt, attempts, max_attempts, expires_at, last_sent_at)
       VALUES (?, 'registration', ?, ?, 0, ?, ?, ?)`
    ).run(email, otpHash, otpSalt, MAX_OTP_ATTEMPTS, otpExpiresAt, now);

    res.status(200).json({
      message: `Verification code sent to ${email}. It expires in 5 minutes.`,
      email,
      expiresInSeconds: Math.floor(OTP_EXPIRY_MS / 1000),
      cooldownSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/resend-registration-otp
 * Resend a fresh 6-digit OTP for an existing pending registration (60s cooldown).
 */
router.post('/resend-registration-otp', otpRequestLimiter, async (req, res, next) => {
  try {
    cleanupExpiredAuthRecords();

    const email = normalizeEmail(req.body?.email);
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    const pending = db
      .prepare('SELECT id, name, email, expires_at FROM pending_registrations WHERE email = ?')
      .get(email);

    if (!pending || pending.expires_at <= Date.now()) {
      return res.status(400).json({
        error: 'Your pending registration has expired or was not found. Please sign up again.',
      });
    }

    if (!isSmtpConfigured()) {
      return smtpNotConfiguredResponse(res);
    }

    const latestOtp = db
      .prepare(
        `SELECT last_sent_at FROM email_otps
         WHERE email = ? AND purpose = 'registration'
         ORDER BY id DESC LIMIT 1`
      )
      .get(email);

    const retryAfterSeconds = getRemainingCooldownSeconds(latestOtp?.last_sent_at);
    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds} seconds before resending the OTP.`,
        retryAfterSeconds,
      });
    }

    const otp = generateOtp();
    const { hash: otpHash, salt: otpSalt } = hashOtp(otp);

    try {
      await sendRegistrationOtpEmail(email, pending.name, otp);
    } catch (emailErr) {
      console.error('Resend registration email failed:', emailErr.message);
      return res.status(502).json({
        error: 'Failed to resend verification email. Please check SMTP configuration and try again.',
      });
    }

    const now = Date.now();
    const pendingExpiresAt = now + PENDING_REGISTRATION_EXPIRY_MS;
    const otpExpiresAt = now + OTP_EXPIRY_MS;

    // Extend pending registration expiry and invalidate previous OTPs
    db.prepare(
      'UPDATE pending_registrations SET expires_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(pendingExpiresAt, pending.id);
    db.prepare("DELETE FROM email_otps WHERE email = ? AND purpose = 'registration'").run(email);

    db.prepare(
      `INSERT INTO email_otps (email, purpose, otp_hash, otp_salt, attempts, max_attempts, expires_at, last_sent_at)
       VALUES (?, 'registration', ?, ?, 0, ?, ?, ?)`
    ).run(email, otpHash, otpSalt, MAX_OTP_ATTEMPTS, otpExpiresAt, now);

    res.status(200).json({
      message: `A new verification code has been sent to ${email}.`,
      email,
      expiresInSeconds: Math.floor(OTP_EXPIRY_MS / 1000),
      cooldownSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/verify-registration-otp
 * Verify the 6-digit registration OTP, create the active user account in SQLite,
 * delete pending/OTP records, and establish an authenticated session.
 */
router.post('/verify-registration-otp', otpVerifyLimiter, (req, res, next) => {
  try {
    cleanupExpiredAuthRecords();

    const email = normalizeEmail(req.body?.email);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';

    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: 'Please enter the exact 6-digit verification code.' });
    }

    const pending = db
      .prepare(
        'SELECT id, name, email, password_hash, expires_at FROM pending_registrations WHERE email = ?'
      )
      .get(email);

    if (!pending || pending.expires_at <= Date.now()) {
      return res.status(400).json({
        error: 'No active pending registration found for this email. Please sign up again.',
      });
    }

    const otpRecord = db
      .prepare(
        `SELECT id, otp_hash, otp_salt, attempts, max_attempts, expires_at, used_at
         FROM email_otps
         WHERE email = ? AND purpose = 'registration' AND used_at IS NULL
         ORDER BY id DESC LIMIT 1`
      )
      .get(email);

    if (!otpRecord) {
      return res.status(400).json({
        error: 'This verification code has already been used or invalidated. Please request a new OTP.',
      });
    }

    const now = Date.now();
    if (otpRecord.expires_at <= now) {
      db.prepare('UPDATE email_otps SET used_at = ? WHERE id = ?').run(now, otpRecord.id);
      return res.status(400).json({
        error: 'Your verification code has expired. Please request a new OTP.',
      });
    }

    if (otpRecord.attempts >= otpRecord.max_attempts) {
      db.prepare('UPDATE email_otps SET used_at = ? WHERE id = ?').run(now, otpRecord.id);
      return res.status(429).json({
        error: 'Maximum incorrect attempts reached (5). Please request a new OTP.',
      });
    }

    const isMatch = verifyOtpHash(otp, otpRecord.otp_hash, otpRecord.otp_salt);
    if (!isMatch) {
      const nextAttempts = otpRecord.attempts + 1;
      const remaining = Math.max(0, otpRecord.max_attempts - nextAttempts);

      if (nextAttempts >= otpRecord.max_attempts) {
        db.prepare('UPDATE email_otps SET attempts = ?, used_at = ? WHERE id = ?').run(
          nextAttempts,
          now,
          otpRecord.id
        );
        return res.status(429).json({
          error: 'Maximum incorrect attempts reached (5). This OTP is now invalid. Please request a new one.',
        });
      }

      db.prepare('UPDATE email_otps SET attempts = ? WHERE id = ?').run(nextAttempts, otpRecord.id);
      return res.status(400).json({
        error: `Incorrect verification code. ${remaining} ${
          remaining === 1 ? 'attempt' : 'attempts'
        } remaining.`,
      });
    }

    // Double-check unique email constraint before inserting verified account
    const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingUser) {
      db.prepare('DELETE FROM pending_registrations WHERE id = ?').run(pending.id);
      db.prepare("DELETE FROM email_otps WHERE email = ? AND purpose = 'registration'").run(email);
      return res.status(409).json({
        error: 'An account with this email already exists. Please log in instead.',
      });
    }

    // Create the verified user account
    const insertResult = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, email_verified)
         VALUES (?, ?, ?, 1)`
      )
      .run(pending.name, pending.email, pending.password_hash);

    const newUser = db
      .prepare('SELECT id, name, email, created_at FROM users WHERE id = ?')
      .get(insertResult.lastInsertRowid);

    // Prevent OTP reuse and clean up temporary pending registration data
    db.prepare('DELETE FROM pending_registrations WHERE id = ?').run(pending.id);
    db.prepare("DELETE FROM email_otps WHERE email = ? AND purpose = 'registration'").run(email);

    // Create authenticated session immediately and set HttpOnly cookie
    createSessionForUser(res, newUser.id);

    res.status(201).json({
      message: 'Email verified and account created successfully!',
      user: newUser,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/login
 * Authenticate an existing verified user and issue a session cookie.
 */
router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    cleanupExpiredAuthRecords();

    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || !password) {
      return res.status(400).json({ error: 'Please enter both your email and password.' });
    }

    const user = db
      .prepare('SELECT id, name, email, password_hash, email_verified, created_at FROM users WHERE email = ?')
      .get(email);

    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    createSessionForUser(res, user.id);

    res.status(200).json({
      message: 'Logged in successfully.',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        created_at: user.created_at,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/logout
 * Delete the current session from SQLite and clear the session cookie.
 */
router.post('/logout', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];

  if (rawToken) {
    const tokenHash = sha256(rawToken);
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  clearSessionCookie(res);
  res.status(200).json({ message: 'Logged out successfully.' });
});

/**
 * GET /api/auth/me
 * Return the currently authenticated user.
 */
router.get('/me', requireAuth, (req, res) => {
  res.status(200).json({ user: req.user });
});

/**
 * POST /api/auth/forgot-password
 * Send a 6-digit password reset OTP via SMTP.
 * Uses a generic response so callers cannot discover whether an email is registered.
 */
router.post('/forgot-password', otpRequestLimiter, async (req, res, next) => {
  try {
    cleanupExpiredAuthRecords();

    const email = normalizeEmail(req.body?.email);
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    // Refuse to fake email delivery if SMTP credentials are missing
    if (!isSmtpConfigured()) {
      return smtpNotConfiguredResponse(res);
    }

    // Enforce 60s cooldown uniformly regardless of whether the account exists
    const emailKey = sha256(email);
    const lastSent = forgotCooldowns.get(emailKey);
    const retryAfterSeconds = getRemainingCooldownSeconds(lastSent);
    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds} seconds before requesting another reset code.`,
        retryAfterSeconds,
      });
    }

    const user = db.prepare('SELECT id, name, email FROM users WHERE email = ?').get(email);
    const now = Date.now();

    if (user) {
      const otp = generateOtp();
      const { hash: otpHash, salt: otpSalt } = hashOtp(otp);

      try {
        await sendPasswordResetOtpEmail(user.email, user.name, otp);
      } catch (emailErr) {
        console.error('Password reset email delivery failed:', emailErr.message);
        return res.status(502).json({
          error:
            'Failed to send password reset email. Please verify the SMTP settings in server/.env and try again.',
        });
      }

      // Invalidate any previous reset OTPs/tokens for this user
      db.prepare('DELETE FROM password_reset_otps WHERE user_id = ?').run(user.id);

      db.prepare(
        `INSERT INTO password_reset_otps (user_id, email, otp_hash, otp_salt, attempts, max_attempts, expires_at, last_sent_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?)`
      ).run(user.id, user.email, otpHash, otpSalt, MAX_OTP_ATTEMPTS, now + OTP_EXPIRY_MS, now);
    }

    forgotCooldowns.set(emailKey, now);

    // Prune stale cooldown entries occasionally
    for (const [k, ts] of forgotCooldowns.entries()) {
      if (now - ts > RESEND_COOLDOWN_MS * 5) {
        forgotCooldowns.delete(k);
      }
    }

    res.status(200).json({
      message:
        'If an account is registered with that email address, we have sent a 6-digit password reset code.',
      email,
      expiresInSeconds: Math.floor(OTP_EXPIRY_MS / 1000),
      cooldownSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/verify-reset-otp
 * Verify the 6-digit password reset OTP and issue a short-lived one-time reset token.
 */
router.post('/verify-reset-otp', otpVerifyLimiter, (req, res, next) => {
  try {
    cleanupExpiredAuthRecords();

    const email = normalizeEmail(req.body?.email);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';

    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: 'Please enter the exact 6-digit verification code.' });
    }

    const record = db
      .prepare(
        `SELECT id, user_id, otp_hash, otp_salt, attempts, max_attempts, expires_at, used_at
         FROM password_reset_otps
         WHERE email = ? AND used_at IS NULL
         ORDER BY id DESC LIMIT 1`
      )
      .get(email);

    if (!record) {
      return res.status(400).json({
        error: 'Invalid or expired verification code. Please request a new OTP.',
      });
    }

    const now = Date.now();
    if (record.expires_at <= now) {
      db.prepare('UPDATE password_reset_otps SET used_at = ? WHERE id = ?').run(now, record.id);
      return res.status(400).json({
        error: 'Your reset code has expired. Please request a new OTP.',
      });
    }

    if (record.attempts >= record.max_attempts) {
      db.prepare('UPDATE password_reset_otps SET used_at = ? WHERE id = ?').run(now, record.id);
      return res.status(429).json({
        error: 'Maximum incorrect attempts reached (5). Please request a new OTP.',
      });
    }

    const isMatch = verifyOtpHash(otp, record.otp_hash, record.otp_salt);
    if (!isMatch) {
      const nextAttempts = record.attempts + 1;
      const remaining = Math.max(0, record.max_attempts - nextAttempts);

      if (nextAttempts >= record.max_attempts) {
        db.prepare('UPDATE password_reset_otps SET attempts = ?, used_at = ? WHERE id = ?').run(
          nextAttempts,
          now,
          record.id
        );
        return res.status(429).json({
          error: 'Maximum incorrect attempts reached (5). This OTP is now invalid. Please request a new one.',
        });
      }

      db.prepare('UPDATE password_reset_otps SET attempts = ? WHERE id = ?').run(
        nextAttempts,
        record.id
      );
      return res.status(400).json({
        error: `Incorrect verification code. ${remaining} ${
          remaining === 1 ? 'attempt' : 'attempts'
        } remaining.`,
      });
    }

    // Invalidate OTP (prevent reuse) and issue a short-lived hashed reset token
    const resetToken = generateOpaqueToken();
    const resetTokenHash = sha256(resetToken);
    const resetTokenExpiresAt = now + RESET_TOKEN_EXPIRY_MS;

    db.prepare(
      `UPDATE password_reset_otps
       SET used_at = ?, reset_token_hash = ?, reset_token_expires_at = ?
       WHERE id = ?`
    ).run(now, resetTokenHash, resetTokenExpiresAt, record.id);

    res.status(200).json({
      message: 'Verification successful. Please choose a new password.',
      resetToken,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/reset-password
 * Update the user's password using a valid verified resetToken, invalidate all reset records,
 * and revoke all existing login sessions for that user.
 */
router.post('/reset-password', otpVerifyLimiter, async (req, res, next) => {
  try {
    cleanupExpiredAuthRecords();

    const { resetToken, password, confirmPassword } = req.body || {};

    if (typeof resetToken !== 'string' || resetToken.trim().length < 32) {
      return res.status(400).json({
        error: 'Invalid or missing password reset token. Please verify your OTP again.',
      });
    }

    const passwordError = validatePassword(password);
    if (passwordError) {
      return res.status(400).json({ error: passwordError });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    const tokenHash = sha256(resetToken.trim());
    const now = Date.now();

    const resetRecord = db
      .prepare(
        `SELECT id, user_id, reset_token_expires_at
         FROM password_reset_otps
         WHERE reset_token_hash = ?`
      )
      .get(tokenHash);

    if (!resetRecord || !resetRecord.reset_token_expires_at || resetRecord.reset_token_expires_at <= now) {
      return res.status(400).json({
        error: 'Your password reset session has expired or is invalid. Please request a new OTP.',
      });
    }

    const newPasswordHash = await bcrypt.hash(password, 10);

    // Update user password
    db.prepare(
      'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(newPasswordHash, resetRecord.user_id);

    // Invalidate all OTPs and reset tokens for this user
    db.prepare('DELETE FROM password_reset_otps WHERE user_id = ?').run(resetRecord.user_id);

    // Invalidate all existing login sessions for this user
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(resetRecord.user_id);
    clearSessionCookie(res);

    res.status(200).json({
      message: 'Your password has been reset successfully. Please log in with your new password.',
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
