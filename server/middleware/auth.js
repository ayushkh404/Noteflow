
const supabase = require('../database/supabase');
const {
  SESSION_COOKIE_NAME,
  parseCookies,
  sha256,
  clearSessionCookie,
} = require('../utils/security');

async function requireAuth(req, res, next) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];

    if (!rawToken) {
      return res.status(401).json({
        error: 'Authentication required. Please log in.',
      });
    }

    const tokenHash = sha256(rawToken);
    const now = Date.now();

    const { data: session, error } = await supabase
      .from('sessions')
      .select('id, expires_at, user:users(id, name, email, created_at)')
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (error) throw error;

    if (!session || Number(session.expires_at) <= now) {
      if (session) {
        const { error: deleteError } = await supabase
          .from('sessions')
          .delete()
          .eq('id', session.id);

        if (deleteError) throw deleteError;
      }

      clearSessionCookie(res);

      return res.status(401).json({
        error: 'Your session has expired. Please log in again.',
      });
    }

    if (!session.user) {
      clearSessionCookie(res);
      return res.status(401).json({
        error: 'Your session is invalid. Please log in again.',
      });
    }

    req.user = {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      created_at: session.user.created_at,
    };

    req.sessionTokenHash = tokenHash;

    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { requireAuth };
