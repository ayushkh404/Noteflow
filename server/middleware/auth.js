const db = require('../database/db');
const { SESSION_COOKIE_NAME, parseCookies, sha256, clearSessionCookie } = require('../utils/security');

/**
 * Express middleware that requires a valid, unexpired session cookie.
 * Attaches the authenticated user object to req.user.
 */
function requireAuth(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];

  if (!rawToken) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  const tokenHash = sha256(rawToken);
  const now = Date.now();

  const session = db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, u.id, u.name, u.email, u.created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash);

  if (!session || session.expires_at <= now) {
    if (session) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(session.session_id);
    }
    clearSessionCookie(res);
    return res.status(401).json({ error: 'Your session has expired. Please log in again.' });
  }

  req.user = {
    id: session.id,
    name: session.name,
    email: session.email,
    created_at: session.created_at,
  };
  req.sessionTokenHash = tokenHash;

  next();
}

module.exports = { requireAuth };
