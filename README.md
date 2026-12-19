# Taskflow – full-stack Task Manager

Node.js + Express + PostgreSQL backend, vanilla HTML/CSS/JS frontend. Session auth (HTTP-only cookie), bcrypt, CSRF tokens, rate limiting, per-user data isolation.

```
Task-Manager-App/
├── frontend/   login, register, forgot/reset password, index.html (app: dashboard, tasks, calendar, analytics, profile, settings)
├── backend/    server.js, db.js, mailer.js, middleware/, routes/, controllers/, scripts/initDb.js, test/smoke.js
└── database/   schema.sql
```

## Run locally in VS Code

1. Install **Node 18+** and **PostgreSQL 14+**.
2. Create the database: `createdb taskflow` (or use pgAdmin).
3. In a VS Code terminal:
   ```bash
   cd backend
   npm install
   cp .env.example .env        # then edit DATABASE_URL and SESSION_SECRET
   npm run db:init             # applies ../database/schema.sql
   npm run dev
   ```
4. Open **http://localhost:4000** (the backend also serves the frontend). 
   Alternatively use the *Live Server* extension on `frontend/` (port 5500); `config.js` points it at `localhost:4000` and `.env.example` already allows that origin.
5. Password reset: without SMTP settings the reset link is **printed in the backend terminal**.

## Test

With the server running: `cd backend && npm test`. 48 checks cover registration, duplicate email/username, bcrypt storage, login, logout, CSRF rejection, password reset (single-use, expiry, sign-out of other sessions), session expiry, task CRUD, validation, search/filter/sort, and that user B can never read, edit, complete or delete user A's tasks. Set `RATE_LIMIT_OFF=true` in `.env` for test runs only (ignored in production).

## API (all JSON; state-changing requests need header `X-CSRF-Token`)

| Method & path | Purpose |
|---|---|
| GET `/api/auth/csrf` | Get CSRF token (call first; login/register return a fresh one) |
| POST `/api/auth/register` | `fullName, username, email, password, confirmPassword, terms` → 201 + session |
| POST `/api/auth/login` | `identifier` (email or username), `password`, `remember` |
| POST `/api/auth/logout` | End session |
| GET `/api/auth/me` | Current user (401 if not logged in) |
| PUT `/api/auth/profile` | `fullName, username, email` |
| PUT `/api/auth/password` | `currentPassword, newPassword` |
| POST `/api/auth/forgot-password` | `email` – same response whether or not the account exists |
| POST `/api/auth/reset-password` | `token, password` – token is single-use, valid 1 hour |
| GET `/api/tasks` | Query: `q, status (pending/completed/overdue), priority, category, dueFrom, dueTo, sort (due_date/priority/created_at/title), order, limit, today` |
| GET `/api/tasks/stats` | Totals, overdue, completion %, per-category and per-priority counts |
| POST `/api/tasks` | `title, description, category, priority, dueDate, status` |
| PUT `/api/tasks/:id` | Full update |
| PATCH `/api/tasks/:id/status` | `status`: pending or completed |
| DELETE `/api/tasks/:id` | Delete |

Errors: `{ "error": "message", "errors": { "field": "message" } }`. Status codes: 400 validation, 401 not logged in, 403 CSRF/CORS, 404 not found (also for other users' tasks), 409 duplicate, 429 rate limited.

## Deploy

### Option A (recommended): everything on Render
Cookies work best when the page and API share one origin, because browsers increasingly block cross-site cookies.

1. Push this folder to GitHub (`.env` is git-ignored).
2. Render → **New → PostgreSQL**. Copy the *Internal Database URL*.
3. Render → **New → Web Service** from your repo: Root Directory `backend`, Build `npm install`, Start `npm start`.
4. Environment variables:
   `NODE_ENV=production`, `DATABASE_URL=<internal url>`, `DATABASE_SSL=true` (use `false` for the internal URL if connections fail), `SESSION_SECRET=<64 random hex chars>`, `FRONTEND_ORIGIN=https://<your-service>.onrender.com`, `FRONTEND_URL=https://<your-service>.onrender.com`, plus `SMTP_*` and `MAIL_FROM` so reset emails really send.
5. In the Render shell (or locally with the external URL) run `npm run db:init` once.
6. Open `https://<your-service>.onrender.com`, register, log in. Leave `API_BASE` as is (`''` → same origin).

### Option B: frontend on GitHub Pages, API on Render
1. Do steps 1–5 above, but set `FRONTEND_ORIGIN=https://<user>.github.io` (origin only, no path) and `FRONTEND_URL=https://<user>.github.io/<repo>`.
2. Edit `frontend/config.js`: replace `https://YOUR-APP-NAME.onrender.com` with your Render URL.
3. GitHub repo → Settings → Pages → deploy the `frontend` folder (e.g. a `gh-pages` branch containing its contents).
4. Cookies are `Secure; SameSite=None` in production. Safari and some privacy settings block third-party cookies, so logins may fail there; Option A avoids this.

Render free instances sleep when idle, so the first request after a pause can take about a minute.

## Security notes
- Passwords: bcrypt (cost 12), 8–72 chars with upper, lower and a number. Responses never include hashes.
- Sessions: server-side in PostgreSQL, HTTP-only cookie, `Secure` in production, id rotated on login, 2 h idle expiry (30 days with "keep me signed in").
- CSRF token on every non-GET request, strict CORS allow-list, Helmet headers and CSP, 50 KB body limit.
- Rate limits: login 10/15 min, register 10/h, forgot 5/15 min, reset 10/15 min (per IP).
- All SQL is parameterized; every task query includes `user_id` from the session. Reset tokens are stored only as SHA-256 hashes.
- Google login is intentionally not included: it needs your own OAuth client credentials to be real.
