const bcrypt = require('bcrypt');
const crypto = require('crypto');
const pool = require('../db');
const { csrfToken } = require('../middleware/auth');
const { sendResetEmail } = require('../mailer');

const ROUNDS = 12;
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', ROUNDS);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_RE = /^[A-Za-z0-9_]{3,30}$/;
const SESSION_MS = 2 * 60 * 60 * 1000;          // idle timeout without "remember me"
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;   // "remember me"

const h = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const pub = (u) => ({ id: u.id, fullName: u.full_name, username: u.username, email: u.email, createdAt: u.created_at });

function validateProfile(b) {
  const e = {};
  const name = str(b.fullName), username = str(b.username), email = str(b.email);
  if (name.length < 2 || name.length > 80) e.fullName = 'Enter your full name (2–80 characters).';
  if (!USERNAME_RE.test(username)) e.username = 'Username must be 3–30 letters, numbers or underscores.';
  if (!EMAIL_RE.test(email) || email.length > 254) e.email = 'Enter a valid email address.';
  return e;
}
function passwordError(p) {
  if (typeof p !== 'string' || p.length < 8 || p.length > 72) return 'Password must be 8–72 characters.';
  if (!/[a-z]/.test(p) || !/[A-Z]/.test(p) || !/\d/.test(p)) return 'Use upper and lower case letters and a number.';
  return null;
}
function duplicateError(err) {
  const field = err.constraint === 'users_email_uq' ? 'email' : 'username';
  const msg = field === 'email' ? 'An account with this email already exists.' : 'That username is taken.';
  return { error: msg, errors: { [field]: msg } };
}
const startSession = (req, user, remember) =>
  new Promise((ok, fail) =>
    req.session.regenerate((err) => {          // new session id on login (prevents fixation)
      if (err) return fail(err);
      req.session.userId = user.id;
      req.session.cookie.maxAge = remember ? REMEMBER_MS : SESSION_MS;
      ok();
    })
  );

exports.csrf = (req, res) => res.json({ csrfToken: csrfToken(req) });

exports.register = h(async (req, res) => {
  const b = req.body || {};
  const errors = validateProfile(b);
  const pe = passwordError(b.password);
  if (pe) errors.password = pe;
  if (b.password !== b.confirmPassword) errors.confirmPassword = 'Passwords do not match.';
  if (b.terms !== true) errors.terms = 'Accept the terms to create an account.';
  if (Object.keys(errors).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', errors });

  const hash = await bcrypt.hash(b.password, ROUNDS);
  try {
    const { rows } = await pool.query(
      'INSERT INTO users (full_name, username, email, password_hash) VALUES ($1,$2,$3,$4) RETURNING *',
      [str(b.fullName), str(b.username), str(b.email).toLowerCase(), hash]
    );
    await startSession(req, rows[0], false);
    res.status(201).json({ user: pub(rows[0]), csrfToken: csrfToken(req) });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json(duplicateError(err));
    throw err;
  }
});

exports.login = h(async (req, res) => {
  const id = str(req.body && req.body.identifier);
  const password = req.body && req.body.password;
  if (!id || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Enter your email or username and your password.' });
  }
  const { rows } = await pool.query('SELECT * FROM users WHERE lower(email)=lower($1) OR lower(username)=lower($1)', [id]);
  const user = rows[0];
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) return res.status(401).json({ error: 'Incorrect email/username or password.' });
  await startSession(req, user, req.body.remember === true);
  res.json({ user: pub(user), csrfToken: csrfToken(req) });
});

exports.logout = (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('tm.sid', req.app.locals.cookieOpts);
    res.json({ ok: true });
  });
};

exports.me = h(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM users WHERE id=$1', [req.session.userId]);
  if (!rows[0]) return req.session.destroy(() => res.status(401).json({ error: 'Please log in to continue.', code: 'UNAUTHENTICATED' }));
  res.json({ user: pub(rows[0]) });
});

exports.updateProfile = h(async (req, res) => {
  const b = req.body || {};
  const errors = validateProfile(b);
  if (Object.keys(errors).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', errors });
  try {
    const { rows } = await pool.query(
      'UPDATE users SET full_name=$1, username=$2, email=$3 WHERE id=$4 RETURNING *',
      [str(b.fullName), str(b.username), str(b.email).toLowerCase(), req.session.userId]
    );
    res.json({ user: pub(rows[0]) });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json(duplicateError(err));
    throw err;
  }
});

exports.changePassword = h(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.session.userId]);
  if (typeof currentPassword !== 'string' || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
    return res.status(400).json({ error: 'Current password is incorrect.', errors: { currentPassword: 'Current password is incorrect.' } });
  }
  const pe = passwordError(newPassword);
  if (pe) return res.status(400).json({ error: pe, errors: { newPassword: pe } });
  await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(newPassword, ROUNDS), req.session.userId]);
  await pool.query("DELETE FROM session WHERE (sess->>'userId')::int=$1 AND sid<>$2", [req.session.userId, req.sessionID]);
  res.json({ message: 'Password updated. Other devices were signed out.' });
});

exports.forgot = h(async (req, res) => {
  const generic = { message: 'If that email is registered, a reset link is on its way.' };
  const email = str(req.body && req.body.email).toLowerCase();
  if (!EMAIL_RE.test(email)) return res.json(generic);
  const { rows } = await pool.query('SELECT id, full_name, email FROM users WHERE email=$1', [email]);
  if (rows[0]) {
    const token = crypto.randomBytes(32).toString('hex');
    await pool.query('DELETE FROM password_resets WHERE user_id=$1', [rows[0].id]);
    await pool.query("INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '1 hour')", [rows[0].id, sha(token)]);
    const base = (process.env.FRONTEND_URL || 'http://localhost:4000').replace(/\/$/, '');
    sendResetEmail(rows[0], `${base}/reset-password.html?token=${token}`).catch((e) => console.error('Mail error:', e.message));
  }
  res.json(generic); // same answer whether or not the account exists
});

exports.reset = h(async (req, res) => {
  const { token, password } = req.body || {};
  const pe = passwordError(password);
  if (pe) return res.status(400).json({ error: pe, errors: { password: pe } });
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
  const { rows } = await pool.query('SELECT user_id FROM password_resets WHERE token_hash=$1 AND expires_at > now()', [sha(token)]);
  if (!rows[0]) return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
  const uid = rows[0].user_id;
  await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(password, ROUNDS), uid]);
  await pool.query('DELETE FROM password_resets WHERE user_id=$1', [uid]);
  await pool.query("DELETE FROM session WHERE (sess->>'userId')::int=$1", [uid]);
  res.json({ message: 'Password updated. You can log in now.' });
});
