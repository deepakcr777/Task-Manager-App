const crypto = require('crypto');

exports.requireAuth = (req, res, next) => {
  if (req.session && req.session.userId) return next();
  res.status(401).json({ error: 'Please log in to continue.', code: 'UNAUTHENTICATED' });
};

// CSRF: a random token lives in the server-side session and must be echoed in
// the X-CSRF-Token header on every state-changing request.
exports.csrfToken = (req) => {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  return req.session.csrf;
};

exports.verifyCsrf = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const sent = Buffer.from(req.get('x-csrf-token') || '');
  const real = Buffer.from((req.session && req.session.csrf) || '');
  if (real.length && sent.length === real.length && crypto.timingSafeEqual(sent, real)) return next();
  res.status(403).json({ error: 'Your security token expired. Please try again.', code: 'CSRF' });
};
