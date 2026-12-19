/* App shell: routing, dashboard, analytics, profile and settings. */
(function () {
  const { api, esc, today, toast, icons, setBusy, showErrors, fmt } = App;
  const titles = { dashboard: 'Dashboard', tasks: 'My tasks', calendar: 'Calendar', analytics: 'Analytics', profile: 'Profile', settings: 'Settings' };
  let user = null, current = 'dashboard';
  const $ = (id) => document.getElementById(id);

  function setUser(u) {
    user = u;
    $('meName').textContent = u.fullName;
    $('meUser').textContent = '@' + u.username;
    $('avatar').textContent = u.fullName.trim().charAt(0).toUpperCase();
  }

  const statCard = (cls, icon, label, n) => `<div class="stat glass ${cls}"><small><i data-lucide="${icon}"></i>${label}</small><b>${n}</b></div>`;

  async function viewDashboard(el) {
    const t = today();
    const [s, recent, upcoming] = await Promise.all([
      api('/tasks/stats?today=' + t),
      api('/tasks?sort=created_at&order=desc&limit=5&today=' + t),
      api(`/tasks?status=pending&dueFrom=${t}&sort=due_date&order=asc&limit=5&today=${t}`),
    ]);
    const first = user.fullName.split(' ')[0];
    const date = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    el.innerHTML = `<div class="hello"><h2>Welcome back, ${esc(first)}</h2><p>${date}</p></div>
      <div class="grid-stats">${statCard('', 'list-checks', 'Total tasks', s.total)}${statCard('good', 'circle-check', 'Completed', s.completed)}${statCard('', 'clock', 'Pending', s.pending)}${statCard('bad', 'triangle-alert', 'Overdue', s.overdue)}</div>
      <div class="panel glass" style="margin-bottom:1rem"><div class="bar-top"><span>Completion</span><span>${s.percent}%</span></div><div class="bar" role="progressbar" aria-valuenow="${s.percent}" aria-valuemin="0" aria-valuemax="100"><span data-w="${s.percent}"></span></div></div>
      <div class="cols"><div class="panel glass"><h2>Recent tasks</h2><div class="tasks list">${recent.tasks.length ? recent.tasks.map(Tasks.item).join('') : Tasks.empty('Nothing here yet', 'Tasks you add will show up here.', true)}</div></div>
      <div class="panel glass"><h2>Upcoming deadlines</h2><div class="tasks list">${upcoming.tasks.length ? upcoming.tasks.map(Tasks.item).join('') : Tasks.empty('No deadlines ahead', 'Give a task a due date and it will appear here.')}</div></div></div>`;
    requestAnimationFrame(() => requestAnimationFrame(() => el.querySelectorAll('.bar>span').forEach((b) => (b.style.width = b.dataset.w + '%'))));
  }

  async function viewAnalytics(el) {
    const s = await api('/tasks/stats?today=' + today());
    const pri = { high: 0, medium: 0, low: 0 };
    s.pendingByPriority.forEach((p) => (pri[p.priority] = p.n));
    const maxP = Math.max(1, ...Object.values(pri));
    const row = (label, n, max, extra) => `<div class="hbar"><span class="t" title="${esc(label)}">${esc(label)}</span><div class="bar"><span data-w="${max ? (n / max) * 100 : 0}"></span></div><span class="num">${extra || n}</span></div>`;
    el.innerHTML = `<div class="grid-stats">${statCard('good', 'circle-check', 'Completion rate', s.percent + '%')}${statCard('', 'clock', 'Pending', s.pending)}${statCard('bad', 'triangle-alert', 'Overdue', s.overdue)}</div>
      <div class="cols"><div class="panel glass"><h2>Progress by category</h2>${s.byCategory.length ? s.byCategory.map((c) => row(c.category, c.completed, c.total, c.completed + '/' + c.total)).join('') : '<p class="muted">Add tasks with categories to see progress here.</p>'}</div>
      <div class="panel glass"><h2>Pending by priority</h2>${row('High', pri.high, maxP)}${row('Medium', pri.medium, maxP)}${row('Low', pri.low, maxP)}</div></div>`;
    requestAnimationFrame(() => requestAnimationFrame(() => el.querySelectorAll('.bar>span').forEach((b) => (b.style.width = b.dataset.w + '%'))));
  }

  function viewProfile(el) {
    el.innerHTML = `<div class="panel glass form-narrow"><h2>Your details</h2><p class="muted" style="margin-top:-.5rem">Member since ${fmt(String(user.createdAt).slice(0, 10))}</p>
      <div class="alert error" id="pAlert" hidden role="alert"></div>
      <form id="profileForm" novalidate>
      <div class="field"><label for="fullName">Full name</label><input id="fullName" name="fullName" value="${esc(user.fullName)}"><small class="err" data-for="fullName"></small></div>
      <div class="field"><label for="username">Username</label><input id="username" name="username" value="${esc(user.username)}"><small class="err" data-for="username"></small></div>
      <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" value="${esc(user.email)}"><small class="err" data-for="email"></small></div>
      <button class="btn primary" type="submit">Save changes</button></form></div>`;
    const f = $('profileForm');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = f.querySelector('button');
      setBusy(btn, true, 'Saving…');
      try {
        const d = await api('/auth/profile', { method: 'PUT', body: { fullName: f.fullName.value, username: f.username.value, email: f.email.value } });
        setUser(d.user); showErrors(f, {}, $('pAlert'), ''); toast('Profile saved');
      } catch (err) { showErrors(f, err.errors, $('pAlert'), err.error); }
      setBusy(btn, false);
    });
  }

  function viewSettings(el) {
    const theme = document.documentElement.dataset.theme;
    el.innerHTML = `<div class="stack form-narrow">
      <div class="panel glass"><h2>Appearance</h2><div class="theme-pick" role="radiogroup" aria-label="Theme">
        <label><input type="radio" name="theme" value="dark" ${theme === 'dark' ? 'checked' : ''}> <i data-lucide="moon"></i> Dark</label>
        <label><input type="radio" name="theme" value="light" ${theme === 'light' ? 'checked' : ''}> <i data-lucide="sun"></i> Light</label></div></div>
      <div class="panel glass"><h2>Change password</h2><div class="alert error" id="sAlert" hidden role="alert"></div>
        <form id="pwForm" novalidate>
        <div class="field"><label for="currentPassword">Current password</label><input id="currentPassword" name="currentPassword" type="password" autocomplete="current-password"><small class="err" data-for="currentPassword"></small></div>
        <div class="field"><label for="newPassword">New password</label><input id="newPassword" name="newPassword" type="password" autocomplete="new-password"><small class="err" data-for="newPassword"></small></div>
        <button class="btn primary" type="submit">Update password</button></form></div>
      <div class="panel glass"><h2>Session</h2><p class="muted">Signing out ends this session on this device.</p><button class="btn danger" id="logout2"><i data-lucide="log-out"></i>Log out</button></div></div>`;
    el.querySelectorAll('[name=theme]').forEach((r) => r.addEventListener('change', () => {
      document.documentElement.dataset.theme = r.value; localStorage.setItem('tm-theme', r.value);
    }));
    $('logout2').addEventListener('click', logout);
    const f = $('pwForm');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = f.querySelector('button');
      setBusy(btn, true, 'Updating…');
      try {
        const d = await api('/auth/password', { method: 'PUT', body: { currentPassword: f.currentPassword.value, newPassword: f.newPassword.value } });
        f.reset(); showErrors(f, {}, $('sAlert'), ''); toast(d.message);
      } catch (err) { showErrors(f, err.errors, $('sAlert'), err.error); }
      setBusy(btn, false);
    });
  }

  async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); } catch (e) { /* fall through to login */ }
    location.href = 'login.html';
  }

  async function render() {
    const name = (location.hash || '#dashboard').slice(1);
    current = titles[name] ? name : 'dashboard';
    $('viewTitle').textContent = titles[current];
    document.title = titles[current] + ' · Taskflow';
    document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === current));
    $('newTaskBtn').hidden = ['profile', 'settings'].includes(current);
    closeMenu();
    const el = $('view');
    try {
      if (current === 'dashboard') await viewDashboard(el);
      else if (current === 'tasks') Tasks.renderTasks(el);
      else if (current === 'calendar') await Tasks.renderCalendar(el);
      else if (current === 'analytics') await viewAnalytics(el);
      else if (current === 'profile') viewProfile(el);
      else viewSettings(el);
    } catch (e) { if (e.status !== 401) el.innerHTML = Tasks.empty('Could not load this page', esc(e.error || 'Try again.')); }
    icons();
  }

  const closeMenu = () => { $('sidebar').classList.remove('open'); $('scrim').classList.remove('show'); };

  document.addEventListener('DOMContentLoaded', async () => {
    if (document.body.dataset.page !== 'app') return;
    try { setUser((await api('/auth/me')).user); } catch (e) { return; } // api() already redirects on 401
    $('boot').remove();
    $('logoutBtn').addEventListener('click', logout);
    $('newTaskBtn').addEventListener('click', () => Tasks.openModal(null));
    $('menuBtn').addEventListener('click', () => { $('sidebar').classList.add('open'); $('scrim').classList.add('show'); });
    $('scrim').addEventListener('click', closeMenu);
    window.addEventListener('hashchange', render);
    document.addEventListener('tasks:changed', () => { if (['dashboard', 'tasks', 'calendar', 'analytics'].includes(current)) render(); });
    render();
  });
})();
