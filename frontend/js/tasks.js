/* Task list, grid, calendar and the add/edit dialog. */
(function () {
  const { api, esc, today, iso, fmt, toast, icons, setBusy, showErrors } = App;
  const cache = new Map();
  const ui = { layout: localStorage.getItem('tm-layout') || 'list', q: '', status: '', priority: '', category: '', sort: 'due_date', order: 'asc' };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const overdue = (t) => t.status === 'pending' && t.dueDate && t.dueDate < today();
  const changed = () => document.dispatchEvent(new Event('tasks:changed'));

  function item(t) {
    cache.set(t.id, t);
    const od = overdue(t), done = t.status === 'completed';
    return `<article class="task ${done ? 'done' : ''}" data-id="${t.id}">
      <button class="check" data-action="toggle" aria-label="${done ? 'Reopen task' : 'Complete task'}"><i data-lucide="check"></i></button>
      <div class="task-body"><h3>${esc(t.title)}</h3>${t.description ? `<p>${esc(t.description)}</p>` : ''}
        <div class="meta"><span class="chip pri-${t.priority}">${cap(t.priority)}</span><span class="chip">${esc(t.category)}</span>
        ${t.dueDate ? `<span class="due ${od ? 'overdue' : ''}"><i data-lucide="calendar"></i>${fmt(t.dueDate)}${od ? ' · overdue' : ''}</span>` : ''}</div></div>
      <div class="task-actions"><button class="icon-btn" data-action="edit" aria-label="Edit task"><i data-lucide="pencil"></i></button>
      <button class="icon-btn danger" data-action="delete" aria-label="Delete task"><i data-lucide="trash-2"></i></button></div></article>`;
  }
  const empty = (title, text, cta) => `<div class="empty glass"><h3>${title}</h3><p>${text}</p>${cta ? '<button class="btn primary" data-action="new"><i data-lucide="plus"></i>Add a task</button>' : ''}</div>`;

  /* ---------- dialog ---------- */
  const dlg = () => document.getElementById('taskDialog');
  async function loadCategories() {
    try {
      const s = await api('/tasks/stats?today=' + today());
      document.getElementById('catList').innerHTML = s.byCategory.map((c) => `<option value="${esc(c.category)}">`).join('');
    } catch (e) { /* datalist is optional */ }
  }
  function openModal(task, defaults) {
    const f = document.getElementById('taskForm');
    showErrors(f, {}, document.getElementById('taskAlert'), '');
    const t = task || Object.assign({ title: '', description: '', category: '', priority: 'medium', dueDate: '', status: 'pending' }, defaults);
    document.getElementById('dlgTitle').textContent = task ? 'Edit task' : 'New task';
    document.getElementById('tId').value = task ? task.id : '';
    document.getElementById('tTitle').value = t.title;
    document.getElementById('tDesc').value = t.description;
    document.getElementById('tCat').value = t.category === 'General' && !task ? '' : t.category;
    document.getElementById('tPri').value = t.priority;
    document.getElementById('tDue').value = t.dueDate || '';
    document.getElementById('tStatus').value = t.status;
    loadCategories();
    dlg().showModal();
    document.getElementById('tTitle').focus();
  }

  /* ---------- tasks view ---------- */
  function renderTasks(el) {
    el.innerHTML = `<div class="toolbar">
      <div class="search"><i data-lucide="search"></i><input id="fq" type="search" placeholder="Search tasks" aria-label="Search tasks" value="${esc(ui.q)}"></div>
      <select id="fs" aria-label="Filter by status"><option value="">All statuses</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="overdue">Overdue</option></select>
      <select id="fp" aria-label="Filter by priority"><option value="">Any priority</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>
      <input id="fc" style="width:150px" placeholder="Category" aria-label="Filter by category" value="${esc(ui.category)}">
      <select id="fo" aria-label="Sort tasks"><option value="due_date|asc">Due date, soonest</option><option value="due_date|desc">Due date, latest</option><option value="priority|desc">Priority, high first</option><option value="created_at|desc">Newest</option><option value="title|asc">Title A–Z</option></select>
      <div class="seg" role="group" aria-label="Layout"><button data-layout="list" aria-label="List view" class="${ui.layout === 'list' ? 'on' : ''}"><i data-lucide="list"></i></button><button data-layout="grid" aria-label="Grid view" class="${ui.layout === 'grid' ? 'on' : ''}"><i data-lucide="layout-grid"></i></button></div>
    </div><div id="results"></div>`;
    el.querySelector('#fs').value = ui.status; el.querySelector('#fp').value = ui.priority; el.querySelector('#fo').value = ui.sort + '|' + ui.order;
    let timer;
    el.querySelector('#fq').addEventListener('input', (e) => { ui.q = e.target.value; clearTimeout(timer); timer = setTimeout(load, 250); });
    el.querySelector('#fc').addEventListener('input', (e) => { ui.category = e.target.value; clearTimeout(timer); timer = setTimeout(load, 250); });
    el.querySelector('#fs').addEventListener('change', (e) => { ui.status = e.target.value; load(); });
    el.querySelector('#fp').addEventListener('change', (e) => { ui.priority = e.target.value; load(); });
    el.querySelector('#fo').addEventListener('change', (e) => { [ui.sort, ui.order] = e.target.value.split('|'); load(); });
    el.querySelectorAll('[data-layout]').forEach((b) => b.addEventListener('click', () => {
      ui.layout = b.dataset.layout; localStorage.setItem('tm-layout', ui.layout);
      el.querySelectorAll('[data-layout]').forEach((x) => x.classList.toggle('on', x === b)); load();
    }));
    icons();
    load();
  }
  let seq = 0;
  async function load() {
    const box = document.getElementById('results');
    if (!box) return;
    const my = ++seq;
    box.innerHTML = '<div class="tasks list"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>';
    const p = new URLSearchParams({ sort: ui.sort, order: ui.order, today: today() });
    ['q', 'status', 'priority', 'category'].forEach((k) => ui[k] && p.set(k, ui[k]));
    try {
      const { tasks } = await api('/tasks?' + p);
      if (my !== seq) return;
      const filtered = ui.q || ui.status || ui.priority || ui.category;
      box.innerHTML = tasks.length
        ? `<div class="tasks ${ui.layout}">${tasks.map(item).join('')}</div>`
        : filtered ? empty('No tasks match', 'Try a different search or clear a filter.') : empty('No tasks yet', 'Add your first task to start planning your day.', true);
      icons();
    } catch (e) { if (my === seq) box.innerHTML = empty('Could not load tasks', esc(e.error)); }
  }

  /* ---------- calendar ---------- */
  let month = new Date(); month.setDate(1);
  async function renderCalendar(el) {
    const y = month.getFullYear(), m = month.getMonth(), last = new Date(y, m + 1, 0).getDate();
    el.innerHTML = `<div class="cal-head"><button class="icon-btn" data-cal="-1" aria-label="Previous month"><i data-lucide="chevron-left"></i></button>
      <h2>${month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
      <button class="btn" data-cal="0">Today</button><button class="icon-btn" data-cal="1" aria-label="Next month"><i data-lucide="chevron-right"></i></button></div><div id="calBox" class="skel" style="height:420px"></div>`;
    icons();
    el.querySelectorAll('[data-cal]').forEach((b) => b.addEventListener('click', () => {
      const n = Number(b.dataset.cal);
      if (n === 0) { month = new Date(); month.setDate(1); } else month = new Date(y, m + n, 1);
      renderCalendar(el);
    }));
    let tasks = [];
    try { tasks = (await api(`/tasks?dueFrom=${iso(new Date(y, m, 1))}&dueTo=${iso(new Date(y, m, last))}&sort=due_date&order=asc`)).tasks; }
    catch (e) { return (el.querySelector('#calBox').outerHTML = empty('Could not load the calendar', esc(e.error))); }
    const by = {};
    tasks.forEach((t) => { cache.set(t.id, t); (by[t.dueDate] = by[t.dueDate] || []).push(t); });
    let html = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="dow">${d}</div>`).join('');
    html += '<div class="day blank"></div>'.repeat((new Date(y, m, 1).getDay() + 6) % 7);
    for (let d = 1; d <= last; d++) {
      const key = iso(new Date(y, m, d)), list = by[key] || [];
      html += `<div class="day ${key === today() ? 'today' : ''}" data-date="${key}"><span class="n">${d}</span>
        ${list.slice(0, 3).map((t) => `<button class="ev pri-${t.priority} ${t.status === 'completed' ? 'done' : ''}" data-id="${t.id}" title="${esc(t.title)}">${esc(t.title)}</button>`).join('')}
        ${list.length > 3 ? `<span class="more">+${list.length - 3} more</span>` : ''}</div>`;
    }
    el.querySelector('#calBox').outerHTML = `<div class="cal">${html}</div>`;
    el.querySelector('.cal').addEventListener('click', (e) => {
      const ev = e.target.closest('.ev');
      if (ev) return openModal(cache.get(Number(ev.dataset.id)));
      const day = e.target.closest('.day[data-date]');
      if (day) openModal(null, { dueDate: day.dataset.date });
    });
  }

  /* ---------- actions (event delegation) ---------- */
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    if (btn.dataset.action === 'new') return openModal(null);
    const row = btn.closest('.task');
    const t = row && cache.get(Number(row.dataset.id));
    if (!t) return;
    try {
      if (btn.dataset.action === 'edit') openModal(t);
      if (btn.dataset.action === 'toggle') {
        const next = t.status === 'completed' ? 'pending' : 'completed';
        await api(`/tasks/${t.id}/status`, { method: 'PATCH', body: { status: next } });
        toast(next === 'completed' ? 'Task completed' : 'Task reopened'); changed();
      }
      if (btn.dataset.action === 'delete' && confirm(`Delete "${t.title}"? This can't be undone.`)) {
        await api(`/tasks/${t.id}`, { method: 'DELETE' });
        toast('Task deleted'); changed();
      }
    } catch (err) { toast(err.error, 'error'); }
  });

  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('taskForm');
    if (!form) return;
    document.getElementById('tCancel').addEventListener('click', () => dlg().close());
    dlg().addEventListener('click', (e) => { if (e.target === dlg()) dlg().close(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('tId').value, btn = document.getElementById('tSave');
      const body = {
        title: document.getElementById('tTitle').value, description: document.getElementById('tDesc').value,
        category: document.getElementById('tCat').value, priority: document.getElementById('tPri').value,
        dueDate: document.getElementById('tDue').value || null, status: document.getElementById('tStatus').value,
      };
      if (!body.title.trim()) return showErrors(form, { title: 'Add a title for this task.' }, document.getElementById('taskAlert'), '');
      setBusy(btn, true, 'Saving…');
      try {
        await api(id ? '/tasks/' + id : '/tasks', { method: id ? 'PUT' : 'POST', body });
        dlg().close(); toast(id ? 'Task saved' : 'Task added'); changed();
      } catch (err) { showErrors(form, err.errors, document.getElementById('taskAlert'), err.error); }
      setBusy(btn, false);
    });
  });

  window.Tasks = { renderTasks, renderCalendar, openModal, item, empty, overdue };
})();
