// End-to-end API checks. Run with the server up:  npm test
// Needs the same .env as the server (it talks to the database for the reset and expiry checks).
require('dotenv').config();
const crypto = require('crypto');
const pool = require('../db');
const BASE = process.env.TEST_BASE || `http://localhost:${process.env.PORT || 4000}`;

class Client {
  constructor() { this.cookie = ''; this.csrf = ''; }
  async req(method, path, body, { csrf = true } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.cookie) headers.cookie = this.cookie;
    if (csrf && this.csrf) headers['x-csrf-token'] = this.csrf;
    const r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.getSetCookie();
    if (sc.length) this.cookie = sc.map((c) => c.split(';')[0]).join('; ');
    const data = await r.json().catch(() => ({}));
    if (data.csrfToken) this.csrf = data.csrfToken;
    return { status: r.status, data, headers: r.headers, rawCookie: sc };
  }
  async init() { await this.req('GET', '/api/auth/csrf'); return this; }
}

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`); };

(async () => {
  const id = Date.now().toString(36);
  const A = { fullName: 'Alice Test', username: 'alice_' + id, email: `alice_${id}@example.com`, password: 'Passw0rdA', confirmPassword: 'Passw0rdA', terms: true };
  const B = { fullName: 'Bob Test', username: 'bob_' + id, email: `bob_${id}@example.com`, password: 'Passw0rdB', confirmPassword: 'Passw0rdB', terms: true };
  const a = await new Client().init(), b = await new Client().init();
  let r;

  r = await new Client().req('POST', '/api/auth/register', A);
  check('POST without CSRF token is rejected (403)', r.status === 403, r.status);

  r = await a.req('POST', '/api/auth/register', { ...A, password: 'weak', confirmPassword: 'weak' });
  check('weak password rejected (400)', r.status === 400 && r.data.errors.password, JSON.stringify(r.data));
  r = await a.req('POST', '/api/auth/register', { ...A, terms: false });
  check('terms required (400)', r.status === 400 && r.data.errors.terms);

  r = await a.req('POST', '/api/auth/register', A);
  check('register Alice (201)', r.status === 201 && r.data.user.email === A.email, JSON.stringify(r.data));
  check('response never includes password or hash', !JSON.stringify(r.data).match(/password|hash/i));
  const ck = r.rawCookie.join(';');
  check('session cookie is HttpOnly', /HttpOnly/i.test(ck) && /tm\.sid=/.test(ck));
  const { rows: u } = await pool.query('SELECT password_hash FROM users WHERE email=$1', [A.email]);
  check('password stored as bcrypt hash', /^\$2[aby]\$12\$/.test(u[0].password_hash) && !u[0].password_hash.includes(A.password));

  r = await new (Client)().init().then((c) => c.req('POST', '/api/auth/register', { ...A, username: 'other_' + id }));
  check('duplicate email rejected (409)', r.status === 409 && r.data.errors.email, JSON.stringify(r.data));
  r = await new (Client)().init().then((c) => c.req('POST', '/api/auth/register', { ...A, email: `x_${id}@example.com`, username: A.username.toUpperCase() }));
  check('duplicate username (case-insensitive) rejected (409)', r.status === 409 && r.data.errors.username, JSON.stringify(r.data));

  r = await b.req('POST', '/api/auth/register', B);
  check('register Bob (201)', r.status === 201);

  r = await new Client().req('GET', '/api/tasks');
  check('tasks API requires login (401)', r.status === 401);

  const t = await a.req('POST', '/api/tasks', { title: 'Alice secret task', description: 'private', category: 'Work', priority: 'high', dueDate: '2020-01-01' });
  check('Alice creates a task (201)', t.status === 201 && t.data.task.priority === 'high', JSON.stringify(t.data));
  const tid = t.data.task.id;
  r = await a.req('POST', '/api/tasks', { title: '' });
  check('empty title rejected (400)', r.status === 400 && r.data.errors.title);
  r = await a.req('POST', '/api/tasks', { title: 'x', priority: 'urgent' });
  check('invalid priority rejected (400)', r.status === 400);
  r = await a.req('POST', '/api/tasks', { title: 'x', dueDate: '2026-02-31' });
  check('impossible date rejected (400)', r.status === 400);
  r = await a.req('POST', '/api/tasks', { title: "Robert'); DROP TABLE tasks;--" });
  check('SQL-injection-looking title stored as plain text', r.status === 201);

  r = await b.req('GET', '/api/tasks');
  check("Bob can't see Alice's tasks", r.status === 200 && r.data.tasks.length === 0, JSON.stringify(r.data));
  r = await b.req('PUT', `/api/tasks/${tid}`, { title: 'hacked' });
  check("Bob can't edit Alice's task (404)", r.status === 404);
  r = await b.req('PATCH', `/api/tasks/${tid}/status`, { status: 'completed' });
  check("Bob can't complete Alice's task (404)", r.status === 404);
  r = await b.req('DELETE', `/api/tasks/${tid}`);
  check("Bob can't delete Alice's task (404)", r.status === 404);

  r = await a.req('GET', '/api/tasks/stats?today=2026-12-19');
  check('stats count overdue', r.data.total === 2 && r.data.overdue === 1 && r.data.pending === 2, JSON.stringify(r.data));
  r = await a.req('PATCH', `/api/tasks/${tid}/status`, { status: 'completed' });
  check('complete task', r.status === 200 && r.data.task.status === 'completed');
  r = await a.req('GET', '/api/tasks/stats?today=2026-12-19');
  check('completed task no longer overdue; 50%', r.data.overdue === 0 && r.data.percent === 50, JSON.stringify(r.data));
  r = await a.req('PATCH', `/api/tasks/${tid}/status`, { status: 'pending' });
  check('reopen task', r.data.task.status === 'pending');
  r = await a.req('PUT', `/api/tasks/${tid}`, { title: 'Renamed', category: 'Home', priority: 'low', dueDate: '', description: '' });
  check('edit task', r.status === 200 && r.data.task.title === 'Renamed' && r.data.task.dueDate === null);
  r = await a.req('GET', '/api/tasks?q=renam&priority=low&category=home&sort=priority&order=desc');
  check('search + filter + sort', r.data.tasks.length === 1);
  r = await a.req('GET', "/api/tasks?q=%25");
  check('search wildcard is escaped', r.data.tasks.length === 0);

  r = await a.req('POST', '/api/auth/login', { identifier: A.username, password: 'wrong' });
  check('wrong password rejected (401)', r.status === 401);
  r = await a.req('POST', '/api/auth/login', { identifier: 'nobody_' + id, password: 'whatever1A' });
  check('unknown user gives the same message', r.status === 401 && r.data.error === 'Incorrect email/username or password.');

  const a2 = await new Client().init();
  r = await a2.req('POST', '/api/auth/login', { identifier: A.username, password: A.password });
  check('login by username (200)', r.status === 200);
  r = await new Client().init().then((c) => c.req('POST', '/api/auth/login', { identifier: A.email.toUpperCase(), password: A.password, remember: true }));
  check('login by email, case-insensitive, remember me (200)', r.status === 200);
  check('remember-me cookie lasts ~30 days', /Max-Age=2[5-9]\d{5}|Expires=/i.test(r.rawCookie.join(';')), r.rawCookie.join(';'));

  r = await a2.req('POST', '/api/auth/forgot-password', { email: A.email });
  const r2 = await a2.req('POST', '/api/auth/forgot-password', { email: 'nobody@example.com' });
  check('forgot-password gives identical answer for known/unknown emails', r.status === 200 && JSON.stringify(r.data) === JSON.stringify(r2.data));
  const token = crypto.randomBytes(32).toString('hex'); // stand-in for the emailed token
  await pool.query('DELETE FROM password_resets WHERE user_id=(SELECT id FROM users WHERE email=$1)', [A.email]);
  await pool.query("INSERT INTO password_resets (user_id, token_hash, expires_at) SELECT id, $2, now()+interval '1 hour' FROM users WHERE email=$1", [A.email, crypto.createHash('sha256').update(token).digest('hex')]);
  r = await a2.req('POST', '/api/auth/reset-password', { token: 'f'.repeat(64), password: 'NewPassw0rd' });
  check('bad reset token rejected (400)', r.status === 400);
  r = await a2.req('POST', '/api/auth/reset-password', { token, password: 'NewPassw0rd' });
  check('password reset (200)', r.status === 200, JSON.stringify(r.data));
  r = await new Client().init().then((c) => c.req('POST', '/api/auth/reset-password', { token, password: 'AnotherPassw0rd' }));
  check('reset token is single-use (400)', r.status === 400);
  r = await a.req('GET', '/api/auth/me');
  check('reset signs out existing sessions (401)', r.status === 401);
  r = await new Client().init().then((c) => c.req('POST', '/api/auth/login', { identifier: A.email, password: A.password }));
  check('old password no longer works', r.status === 401);
  const a3 = await new Client().init();
  r = await a3.req('POST', '/api/auth/login', { identifier: A.email, password: 'NewPassw0rd' });
  check('new password works', r.status === 200);
  await pool.query("INSERT INTO password_resets (user_id, token_hash, expires_at) SELECT id, $2, now()-interval '1 minute' FROM users WHERE email=$1", [A.email, crypto.createHash('sha256').update('e'.repeat(64)).digest('hex')]);
  r = await a3.req('POST', '/api/auth/reset-password', { token: 'e'.repeat(64), password: 'NewPassw0rd2' });
  check('expired reset token rejected (400)', r.status === 400);

  r = await a3.req('PUT', '/api/auth/profile', { fullName: 'Alice Renamed', username: B.username, email: A.email });
  check("can't take another user's username (409)", r.status === 409);
  r = await a3.req('PUT', '/api/auth/profile', { fullName: 'Alice Renamed', username: A.username, email: A.email });
  check('profile update', r.status === 200 && r.data.user.fullName === 'Alice Renamed');
  r = await a3.req('PUT', '/api/auth/password', { currentPassword: 'nope', newPassword: 'Another1Pass' });
  check('change password needs current password (400)', r.status === 400);

  r = await a3.req('POST', '/api/auth/logout');
  check('logout', r.status === 200);
  r = await a3.req('GET', '/api/tasks');
  check('after logout tasks are blocked (401)', r.status === 401);

  const a4 = await new Client().init();
  await a4.req('POST', '/api/auth/login', { identifier: A.email, password: 'NewPassw0rd' });
  check('session works before expiry', (await a4.req('GET', '/api/auth/me')).status === 200);
  await pool.query("UPDATE session SET expire = now() - interval '1 minute' WHERE (sess->>'userId')::int = (SELECT id FROM users WHERE email=$1)", [A.email]);
  check('expired session is rejected (401)', (await a4.req('GET', '/api/auth/me')).status === 401);

  r = await b.req('GET', '/api/tasks');
  check("Bob's own data intact", r.status === 200);

  await pool.query('DELETE FROM users WHERE email = ANY($1)', [[A.email, B.email]]);
  await pool.end();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
