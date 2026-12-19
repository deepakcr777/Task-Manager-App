require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const session = require('express-session');
const PgStore = require('connect-pg-simple')(session);
const pool = require('./db');
const { verifyCsrf } = require('./middleware/auth');

const isProd = process.env.NODE_ENV === 'production';
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  console.error('SESSION_SECRET must be set (32+ characters). See backend/.env.example');
  process.exit(1);
}
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set.'); process.exit(1); }

const app = express();
app.set('trust proxy', 1); // Render terminates TLS in front of the app

const csp = helmet.contentSecurityPolicy.getDefaultDirectives();
csp['script-src'] = ["'self'", 'https://unpkg.com']; // Lucide icons
if (!isProd) csp['upgrade-insecure-requests'] = null;
app.use(helmet({ contentSecurityPolicy: { directives: csp }, crossOriginResourcePolicy: { policy: 'cross-origin' } }));

const origins = (process.env.FRONTEND_ORIGIN || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
app.use(cors({
  origin: (origin, cb) => (!origin || origins.includes(origin) ? cb(null, true) : cb(new Error('CORS_BLOCKED'))),
  credentials: true,
}));
app.use(express.json({ limit: '50kb' }));

app.locals.cookieOpts = { httpOnly: true, secure: isProd, sameSite: isProd ? 'none' : 'lax', path: '/' };
app.use(session({
  store: new PgStore({ pool, tableName: 'session' }),
  name: 'tm.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { ...app.locals.cookieOpts, maxAge: 2 * 60 * 60 * 1000 },
}));

app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/api', verifyCsrf);
app.use('/api/auth', require('./routes/auth'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// Also serve the frontend, so one Render service can host everything.
app.use(express.static(path.join(__dirname, '..', 'frontend')));

app.use((err, req, res, next) => {
  if (err.message === 'CORS_BLOCKED') return res.status(403).json({ error: 'This origin is not allowed.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our side. Try again.' });
});

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`Taskflow running on http://localhost:${port}`));
