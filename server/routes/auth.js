
const express = require('express');
const bcrypt = require('bcryptjs');
const supabase = require('../database/supabase');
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

const forgotCooldowns = new Map();

async function cleanupExpiredAuthRecords() {
  const now = Date.now();

  const tasks = [
    supabase.from('sessions').delete().lte('expires_at', now),
    supabase.from('pending_registrations').delete().lte('expires_at', now),
    supabase.from('email_otps').delete().or(
      `expires_at.lte.${now},and(used_at.not.is.null,used_at.lte.${now - 600000})`
    ),
    supabase.from('password_reset_otps').delete().or(
      `and(expires_at.lte.${now},or(reset_token_expires_at.is.null,reset_token_expires_at.lte.${now}))`
    ),
  ];

  const results = await Promise.all(tasks);

  for (const result of results) {
    if (result.error) throw result.error;
  }
}

async function createSessionForUser(res, userId) {
  const rawToken = generateOpaqueToken();
  const tokenHash = sha256(rawToken);
  const expiresAt = Date.now() + SESSION_DURATION_MS;

  const { error } = await supabase
    .from('sessions')
    .insert({
      user_id: userId,
      token_hash: tokenHash,
      expires_at: expiresAt,
    });

  if (error) throw error;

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

  const elapsed = Date.now() - Number(lastSentAt);

  if (elapsed >= RESEND_COOLDOWN_MS) return 0;

  return Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
}

function sendDatabaseError(next, error) {
  next(error);
}

/**
 * POST /api/auth/register
 */
router.post('/register', otpRequestLimiter, async (req, res, next) => {
  try {
    await cleanupExpiredAuthRecords();

    const { name, email: rawEmail, password, confirmPassword } = req.body || {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const email = normalizeEmail(rawEmail);

    if (cleanName.length < 2 || cleanName.length > 80) {
      return res.status(400).json({
        error: 'Full name must be between 2 and 80 characters.',
      });
    }

    if (!isValidEmail(email)) {
      return res.status(400).json({
        error: 'Please enter a valid email address.',
      });
    }

    const passwordError = validatePassword(password);

    if (passwordError) {
      return res.status(400).json({ error: passwordError });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    const { data: existingUser, error: userError } = await supabase
      .from('users')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (userError) throw userError;

    if (existingUser) {
      return res.status(409).json({
        error: 'An account with this email already exists. Please log in instead.',
      });
    }

    if (!isSmtpConfigured()) {
      return smtpNotConfiguredResponse(res);
    }

    const { data: latestOtp, error: otpLookupError } = await supabase
      .from('email_otps')
      .select('last_sent_at')
      .eq('email', email)
      .eq('purpose', 'registration')
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (otpLookupError) throw otpLookupError;

    const retryAfterSeconds = getRemainingCooldownSeconds(latestOtp?.last_sent_at);

    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds} seconds before requesting a new verification code.`,
        retryAfterSeconds,
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const otp = generateOtp();
    const { hash: otpHash, salt: otpSalt } = hashOtp(otp);

    try {
      await sendRegistrationOtpEmail(email, cleanName, otp);
    } catch (emailErr) {
      console.error('Registration email delivery failed:', emailErr.message);

      return res.status(502).json({
        error: 'Failed to send verification email. Please verify the SMTP settings and try again.',
      });
    }

    const now = Date.now();

    const { data: pending, error: pendingLookupError } = await supabase
      .from('pending_registrations')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (pendingLookupError) throw pendingLookupError;

    const pendingValues = {
      name: cleanName,
      email,
      password_hash: passwordHash,
      expires_at: now + PENDING_REGISTRATION_EXPIRY_MS,
      updated_at: new Date().toISOString(),
    };

    let pendingResult;

    if (pending) {
      pendingResult = await supabase
        .from('pending_registrations')
        .update(pendingValues)
        .eq('id', pending.id);
    } else {
      pendingResult = await supabase
        .from('pending_registrations')
        .insert(pendingValues);
    }

    if (pendingResult.error) throw pendingResult.error;

    const { error: deleteOtpError } = await supabase
      .from('email_otps')
      .delete()
      .eq('email', email)
      .eq('purpose', 'registration');

    if (deleteOtpError) throw deleteOtpError;

    const { error: insertOtpError } = await supabase
      .from('email_otps')
      .insert({
        email,
        purpose: 'registration',
        otp_hash: otpHash,
        otp_salt: otpSalt,
        attempts: 0,
        max_attempts: MAX_OTP_ATTEMPTS,
        expires_at: now + OTP_EXPIRY_MS,
        last_sent_at: now,
      });

    if (insertOtpError) throw insertOtpError;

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
 */
router.post('/resend-registration-otp', otpRequestLimiter, async (req, res, next) => {
  try {
    await cleanupExpiredAuthRecords();

    const email = normalizeEmail(req.body?.email);

    if (!isValidEmail(email)) {
      return res.status(400).json({
        error: 'Please provide a valid email address.',
      });
    }

    const { data: pending, error: pendingError } = await supabase
      .from('pending_registrations')
      .select('id, name, email, expires_at')
      .eq('email', email)
      .maybeSingle();

    if (pendingError) throw pendingError;

    if (!pending || Number(pending.expires_at) <= Date.now()) {
      return res.status(400).json({
        error: 'Your pending registration has expired or was not found. Please sign up again.',
      });
    }

    if (!isSmtpConfigured()) {
      return smtpNotConfiguredResponse(res);
    }

    const { data: latestOtp, error: otpLookupError } = await supabase
      .from('email_otps')
      .select('last_sent_at')
      .eq('email', email)
      .eq('purpose', 'registration')
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (otpLookupError) throw otpLookupError;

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

    const { error: updatePendingError } = await supabase
      .from('pending_registrations')
      .update({
        expires_at: now + PENDING_REGISTRATION_EXPIRY_MS,
        updated_at: new Date().toISOString(),
      })
      .eq('id', pending.id);

    if (updatePendingError) throw updatePendingError;

    const { error: deleteOtpError } = await supabase
      .from('email_otps')
      .delete()
      .eq('email', email)
      .eq('purpose', 'registration');

    if (deleteOtpError) throw deleteOtpError;

    const { error: insertOtpError } = await supabase
      .from('email_otps')
      .insert({
        email,
        purpose: 'registration',
        otp_hash: otpHash,
        otp_salt: otpSalt,
        attempts: 0,
        max_attempts: MAX_OTP_ATTEMPTS,
        expires_at: now + OTP_EXPIRY_MS,
        last_sent_at: now,
      });

    if (insertOtpError) throw insertOtpError;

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
 */
router.post('/verify-registration-otp', otpVerifyLimiter, async (req, res, next) => {
  try {
    await cleanupExpiredAuthRecords();

    const email = normalizeEmail(req.body?.email);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';

    if (!isValidEmail(email)) {
      return res.status(400).json({
        error: 'Please provide a valid email address.',
      });
    }

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        error: 'Please enter the exact 6-digit verification code.',
      });
    }

    const { data: pending, error: pendingError } = await supabase
      .from('pending_registrations')
      .select('id, name, email, password_hash, expires_at')
      .eq('email', email)
      .maybeSingle();

    if (pendingError) throw pendingError;

    if (!pending || Number(pending.expires_at) <= Date.now()) {
      return res.status(400).json({
        error: 'No active pending registration found for this email. Please sign up again.',
      });
    }

    const { data: otpRecord, error: otpError } = await supabase
      .from('email_otps')
      .select('id, otp_hash, otp_salt, attempts, max_attempts, expires_at, used_at')
      .eq('email', email)
      .eq('purpose', 'registration')
      .is('used_at', null)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (otpError) throw otpError;

    if (!otpRecord) {
      return res.status(400).json({
        error: 'This verification code has already been used or invalidated. Please request a new OTP.',
      });
    }

    const now = Date.now();

    if (Number(otpRecord.expires_at) <= now) {
      const { error } = await supabase
        .from('email_otps')
        .update({ used_at: now })
        .eq('id', otpRecord.id);

      if (error) throw error;

      return res.status(400).json({
        error: 'Your verification code has expired. Please request a new OTP.',
      });
    }

    if (otpRecord.attempts >= otpRecord.max_attempts) {
      const { error } = await supabase
        .from('email_otps')
        .update({ used_at: now })
        .eq('id', otpRecord.id);

      if (error) throw error;

      return res.status(429).json({
        error: 'Maximum incorrect attempts reached (5). Please request a new OTP.',
      });
    }

    const isMatch = verifyOtpHash(otp, otpRecord.otp_hash, otpRecord.otp_salt);

    if (!isMatch) {
      const nextAttempts = otpRecord.attempts + 1;
      const remaining = Math.max(0, otpRecord.max_attempts - nextAttempts);

      const { error } = await supabase
        .from('email_otps')
        .update({
          attempts: nextAttempts,
          ...(nextAttempts >= otpRecord.max_attempts ? { used_at: now } : {}),
        })
        .eq('id', otpRecord.id);

      if (error) throw error;

      if (nextAttempts >= otpRecord.max_attempts) {
        return res.status(429).json({
          error: 'Maximum incorrect attempts reached (5). This OTP is now invalid. Please request a new one.',
        });
      }

      return res.status(400).json({
        error: `Incorrect verification code. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining.`,
      });
    }

    const { data: existingUser, error: existingUserError } = await supabase
      .from('users')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (existingUserError) throw existingUserError;

    if (existingUser) {
      await supabase.from('pending_registrations').delete().eq('id', pending.id);
      await supabase.from('email_otps').delete().eq('email', email);

      return res.status(409).json({
        error: 'An account with this email already exists. Please log in instead.',
      });
    }

    const { data: newUser, error: createUserError } = await supabase
      .from('users')
      .insert({
        name: pending.name,
        email: pending.email,
        password_hash: pending.password_hash,
        email_verified: 1,
      })
      .select('id, name, email, created_at')
      .single();

    if (createUserError) throw createUserError;

    const { error: deletePendingError } = await supabase
      .from('pending_registrations')
      .delete()
      .eq('id', pending.id);

    if (deletePendingError) throw deletePendingError;

    const { error: deleteOtpError } = await supabase
      .from('email_otps')
      .delete()
      .eq('email', email)
      .eq('purpose', 'registration');

    if (deleteOtpError) throw deleteOtpError;

    await createSessionForUser(res, newUser.id);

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
 */
router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    await cleanupExpiredAuthRecords();

    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || !password) {
      return res.status(400).json({
        error: 'Please enter both your email and password.',
      });
    }

    const { data: user, error } = await supabase
      .from('users')
      .select('id, name, email, password_hash, email_verified, created_at')
      .eq('email', email)
      .maybeSingle();

    if (error) throw error;

    if (!user) {
      return res.status(401).json({
        error: 'Invalid email or password.',
      });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password_hash);

    if (!isPasswordValid) {
      return res.status(401).json({
        error: 'Invalid email or password.',
      });
    }

    await createSessionForUser(res, user.id);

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
 */
router.post('/logout', async (req, res, next) => {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];

    if (rawToken) {
      const tokenHash = sha256(rawToken);

      const { error } = await supabase
        .from('sessions')
        .delete()
        .eq('token_hash', tokenHash);

      if (error) throw error;
    }

    clearSessionCookie(res);

    res.status(200).json({
      message: 'Logged out successfully.',
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/auth/me
 */
router.get('/me', requireAuth, (req, res) => {
  res.status(200).json({ user: req.user });
});

/**
 * POST /api/auth/forgot-password
 */
router.post('/forgot-password', otpRequestLimiter, async (req, res, next) => {
  try {
    await cleanupExpiredAuthRecords();

    const email = normalizeEmail(req.body?.email);

    if (!isValidEmail(email)) {
      return res.status(400).json({
        error: 'Please enter a valid email address.',
      });
    }

    if (!isSmtpConfigured()) {
      return smtpNotConfiguredResponse(res);
    }

    const emailKey = sha256(email);
    const lastSent = forgotCooldowns.get(emailKey);
    const retryAfterSeconds = getRemainingCooldownSeconds(lastSent);

    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds} seconds before requesting another reset code.`,
        retryAfterSeconds,
      });
    }

    const { data: user, error: userError } = await supabase
      .from('users')
      .select('id, name, email')
      .eq('email', email)
      .maybeSingle();

    if (userError) throw userError;

    const now = Date.now();

    if (user) {
      const otp = generateOtp();
      const { hash: otpHash, salt: otpSalt } = hashOtp(otp);

      try {
        await sendPasswordResetOtpEmail(user.email, user.name, otp);
      } catch (emailErr) {
        console.error('Password reset email delivery failed:', emailErr.message);

        return res.status(502).json({
          error: 'Failed to send password reset email. Please verify the SMTP settings and try again.',
        });
      }

      const { error: deleteError } = await supabase
        .from('password_reset_otps')
        .delete()
        .eq('user_id', user.id);

      if (deleteError) throw deleteError;

      const { error: insertError } = await supabase
        .from('password_reset_otps')
        .insert({
          user_id: user.id,
          email: user.email,
          otp_hash: otpHash,
          otp_salt: otpSalt,
          attempts: 0,
          max_attempts: MAX_OTP_ATTEMPTS,
          expires_at: now + OTP_EXPIRY_MS,
          last_sent_at: now,
        });

      if (insertError) throw insertError;
    }

    forgotCooldowns.set(emailKey, now);

    for (const [key, timestamp] of forgotCooldowns.entries()) {
      if (now - timestamp > RESEND_COOLDOWN_MS * 5) {
        forgotCooldowns.delete(key);
      }
    }

    res.status(200).json({
      message: 'If an account is registered with that email address, we have sent a 6-digit password reset code.',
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
 */
router.post('/verify-reset-otp', otpVerifyLimiter, async (req, res, next) => {
  try {
    await cleanupExpiredAuthRecords();

    const email = normalizeEmail(req.body?.email);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';

    if (!isValidEmail(email)) {
      return res.status(400).json({
        error: 'Please provide a valid email address.',
      });
    }

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        error: 'Please enter the exact 6-digit verification code.',
      });
    }

    const { data: record, error: lookupError } = await supabase
      .from('password_reset_otps')
      .select('id, user_id, otp_hash, otp_salt, attempts, max_attempts, expires_at, used_at')
      .eq('email', email)
      .is('used_at', null)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (lookupError) throw lookupError;

    if (!record) {
      return res.status(400).json({
        error: 'Invalid or expired verification code. Please request a new OTP.',
      });
    }

    const now = Date.now();

    if (Number(record.expires_at) <= now) {
      const { error } = await supabase
        .from('password_reset_otps')
        .update({ used_at: now })
        .eq('id', record.id);

      if (error) throw error;

      return res.status(400).json({
        error: 'Your reset code has expired. Please request a new OTP.',
      });
    }

    if (record.attempts >= record.max_attempts) {
      const { error } = await supabase
        .from('password_reset_otps')
        .update({ used_at: now })
        .eq('id', record.id);

      if (error) throw error;

      return res.status(429).json({
        error: 'Maximum incorrect attempts reached (5). Please request a new OTP.',
      });
    }

    const isMatch = verifyOtpHash(otp, record.otp_hash, record.otp_salt);

    if (!isMatch) {
      const nextAttempts = record.attempts + 1;
      const remaining = Math.max(0, record.max_attempts - nextAttempts);

      const { error } = await supabase
        .from('password_reset_otps')
        .update({
          attempts: nextAttempts,
          ...(nextAttempts >= record.max_attempts ? { used_at: now } : {}),
        })
        .eq('id', record.id);

      if (error) throw error;

      if (nextAttempts >= record.max_attempts) {
        return res.status(429).json({
          error: 'Maximum incorrect attempts reached (5). This OTP is now invalid. Please request a new one.',
        });
      }

      return res.status(400).json({
        error: `Incorrect verification code. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining.`,
      });
    }

    const resetToken = generateOpaqueToken();
    const resetTokenHash = sha256(resetToken);
    const resetTokenExpiresAt = now + RESET_TOKEN_EXPIRY_MS;

    const { error: updateError } = await supabase
      .from('password_reset_otps')
      .update({
        used_at: now,
        reset_token_hash: resetTokenHash,
        reset_token_expires_at: resetTokenExpiresAt,
      })
      .eq('id', record.id);

    if (updateError) throw updateError;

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
 */
router.post('/reset-password', otpVerifyLimiter, async (req, res, next) => {
  try {
    await cleanupExpiredAuthRecords();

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

    const { data: resetRecord, error: lookupError } = await supabase
      .from('password_reset_otps')
      .select('id, user_id, reset_token_expires_at')
      .eq('reset_token_hash', tokenHash)
      .maybeSingle();

    if (lookupError) throw lookupError;

    if (
      !resetRecord ||
      !resetRecord.reset_token_expires_at ||
      Number(resetRecord.reset_token_expires_at) <= now
    ) {
      return res.status(400).json({
        error: 'Your password reset session has expired or is invalid. Please request a new OTP.',
      });
    }

    const newPasswordHash = await bcrypt.hash(password, 10);

    const { error: updateUserError } = await supabase
      .from('users')
      .update({
        password_hash: newPasswordHash,
        updated_at: new Date().toISOString(),
      })
      .eq('id', resetRecord.user_id);

    if (updateUserError) throw updateUserError;

    const { error: deleteOtpError } = await supabase
      .from('password_reset_otps')
      .delete()
      .eq('user_id', resetRecord.user_id);

    if (deleteOtpError) throw deleteOtpError;

    const { error: deleteSessionsError } = await supabase
      .from('sessions')
      .delete()
      .eq('user_id', resetRecord.user_id);

    if (deleteSessionsError) throw deleteSessionsError;

    clearSessionCookie(res);

    res.status(200).json({
      message: 'Your password has been reset successfully. Please log in with your new password.',
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
