/* Shared helpers (window.App) + logic for the login, register, forgot and reset pages. */
(function () {
  const API = window.API_BASE || '';
  let csrf = null;

  const saved = localStorage.getItem('tm-theme');
  document.documentElement.dataset.theme = saved === 'light' ? 'light' : 'dark';

  async function getCsrf(force) {
    if (csrf && !force) return csrf;
    const r = await fetch(API + '/api/auth/csrf', { credentials: 'include' });
    csrf = (await r.json()).csrfToken;
    return csrf;
  }

  async function api(path, opts) {
    const { method = 'GET', body, retry = true } = opts || {};
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    let r;
    try {
      if (method !== 'GET') headers['X-CSRF-Token'] = await getCsrf();
      r = await fetch(API + '/api' + path, { method, headers, credentials: 'include', body: body ? JSON.stringify(body) : undefined });
    } catch (e) {
      throw { status: 0, error: 'Cannot reach the server. Check your connection and try again.' };
    }
    const data = await r.json().catch(() => ({}));
    if (r.status === 403 && data.code === 'CSRF' && retry) { await getCsrf(true); return api(path, { method, body, retry: false }); }
    if (r.status === 401 && document.body.dataset.page === 'app') { location.href = 'login.html?expired=1'; throw { status: 401, error: 'Session expired.' }; }
    if (!r.ok) throw Object.assign({}, data, { status: r.status, error: data.error || 'Something went wrong. Try again.' });
    if (data.csrfToken) csrf = data.csrfToken;
    return data;
  }

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => iso(new Date());
  const fmt = (s) => { if (!s) return ''; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
  const icons = () => window.lucide && window.lucide.createIcons();

  function toast(msg, type) {
    const box = document.getElementById('toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (type || 'success');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  function setBusy(btn, busy, label) {
    if (busy) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin"></span>' + (label || 'Working…'); }
    else { btn.disabled = false; btn.innerHTML = btn.dataset.label || btn.innerHTML; icons(); }
  }

  function showErrors(form, errors, alertEl, message) {
    form.querySelectorAll('.err').forEach((e) => (e.textContent = ''));
    form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
    Object.entries(errors || {}).forEach(([k, v]) => {
      const s = form.querySelector('.err[data-for="' + k + '"]');
      if (s) s.textContent = v;
      const i = form.querySelector('[name="' + k + '"]') || form.querySelector('#' + k);
      if (i) i.setAttribute('aria-invalid', 'true');
    });
    if (alertEl) {
      alertEl.hidden = !message;
      alertEl.className = 'alert error';
      alertEl.textContent = message || '';
    }
    const first = form.querySelector('[aria-invalid]');
    if (first) first.focus();
  }

  function strength(p) {
    let s = 0;
    if (p.length >= 8) s++;
    if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
    if (/\d/.test(p)) s++;
    if (/[^A-Za-z0-9]/.test(p) || p.length >= 14) s++;
    return p ? Math.max(1, s) : 0;
  }
  function bindMeter(input) {
    const bars = document.querySelectorAll('#meter i'), label = document.getElementById('meterLabel');
    if (!bars.length) return;
    const names = ['', 'Weak', 'Fair', 'Good', 'Strong'], cols = ['', '#fb7185', '#fbbf24', '#60a5fa', '#34d399'];
    input.addEventListener('input', () => {
      const s = strength(input.value);
      bars.forEach((b, i) => (b.style.background = i < s ? cols[s] : ''));
      label.textContent = s ? 'Password strength: ' + names[s] : 'Use 8+ characters with upper case, lower case and a number.';
    });
  }

  window.App = { api, esc, today, iso, fmt, toast, icons, setBusy, showErrors, strength, bindMeter };

  document.addEventListener('DOMContentLoaded', async () => {
    icons();
    const page = document.body.dataset.page;
    if (page === 'app') return;

    document.querySelectorAll('.toggle-pw').forEach((btn) =>
      btn.addEventListener('click', () => {
        const input = btn.parentElement.querySelector('input');
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        btn.innerHTML = '<i data-lucide="' + (show ? 'eye-off' : 'eye') + '"></i>';
        icons();
      })
    );
    const pw = document.getElementById('password');
    if (pw && (page === 'register' || page === 'reset')) bindMeter(pw);

    const alertEl = document.getElementById('formAlert');
    const say = (msg, ok) => { alertEl.hidden = false; alertEl.className = 'alert ' + (ok ? 'ok' : 'error'); alertEl.textContent = msg; };

    if (page === 'login' || page === 'register') {
      try { await api('/auth/me'); location.replace('index.html'); return; } catch (e) { /* not logged in */ }
    }
    if (page === 'login' && new URLSearchParams(location.search).has('expired')) say('Your session expired. Log in again to continue.');

    const form = document.querySelector('form');
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = form.querySelector('button[type=submit]');
      const v = (n) => (form.elements[n] ? form.elements[n].value : '');
      const errors = {};
      let path, body, busy = 'Working…';

      if (page === 'login') {
        if (!v('identifier').trim()) errors.identifier = 'Enter your email or username.';
        if (!v('password')) errors.password = 'Enter your password.';
        path = '/auth/login'; busy = 'Logging in…';
        body = { identifier: v('identifier').trim(), password: v('password'), remember: form.elements.remember.checked };
      } else if (page === 'register') {
        if (v('fullName').trim().length < 2) errors.fullName = 'Enter your full name.';
        if (!/^[A-Za-z0-9_]{3,30}$/.test(v('username').trim())) errors.username = 'Use 3–30 letters, numbers or underscores.';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('email').trim())) errors.email = 'Enter a valid email address.';
        if (strength(v('password')) < 3 || v('password').length < 8) errors.password = 'Use 8+ characters with upper case, lower case and a number.';
        if (v('password') !== v('confirmPassword')) errors.confirmPassword = 'Passwords do not match.';
        if (!form.elements.terms.checked) errors.terms = 'Accept the terms to create an account.';
        path = '/auth/register'; busy = 'Creating account…';
        body = { fullName: v('fullName'), username: v('username'), email: v('email'), password: v('password'), confirmPassword: v('confirmPassword'), terms: form.elements.terms.checked };
      } else if (page === 'forgot') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('email').trim())) errors.email = 'Enter a valid email address.';
        path = '/auth/forgot-password'; busy = 'Sending…';
        body = { email: v('email').trim() };
      } else if (page === 'reset') {
        const token = new URLSearchParams(location.search).get('token') || '';
        if (!token) return say('This reset link is incomplete. Request a new one.');
        if (strength(v('password')) < 3 || v('password').length < 8) errors.password = 'Use 8+ characters with upper case, lower case and a number.';
        if (v('password') !== v('confirmPassword')) errors.confirmPassword = 'Passwords do not match.';
        path = '/auth/reset-password'; busy = 'Saving…';
        body = { token, password: v('password') };
      }

      showErrors(form, errors, alertEl, Object.keys(errors).length ? 'Please fix the highlighted fields.' : '');
      if (Object.keys(errors).length) return;

      App.setBusy(btn, true, busy);
      try {
        const data = await api(path, { method: 'POST', body });
        if (page === 'login' || page === 'register') return location.replace('index.html');
        say(data.message, true);
        if (page === 'reset') setTimeout(() => (location.href = 'login.html'), 1800);
        else form.reset();
      } catch (e) {
        showErrors(form, e.errors, alertEl, e.error);
      }
      App.setBusy(btn, false);
    });
  });
})();
