const pool = require('../db');

const PRIORITIES = ['low', 'medium', 'high'];
const STATUSES = ['pending', 'completed'];
const h = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const dateOk = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const today = (req) => (dateOk(req.query.today) ? req.query.today : new Date().toISOString().slice(0, 10));
const validId = (id) => /^\d{1,9}$/.test(id) && Number(id) > 0;
const out = (r) => ({
  id: r.id, title: r.title, description: r.description, category: r.category, priority: r.priority,
  dueDate: r.due_date, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
});

function clean(b = {}) {
  const e = {};
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  const description = typeof b.description === 'string' ? b.description.trim() : '';
  const category = (typeof b.category === 'string' && b.category.trim()) || 'General';
  const priority = b.priority || 'medium';
  const due = b.dueDate || null;
  const status = b.status || 'pending';
  if (!title || title.length > 120) e.title = 'Add a title (up to 120 characters).';
  if (description.length > 2000) e.description = 'Description must be 2000 characters or fewer.';
  if (category.length > 40) e.category = 'Category must be 40 characters or fewer.';
  if (!PRIORITIES.includes(priority)) e.priority = 'Choose low, medium or high.';
  if (due !== null && !dateOk(due)) e.dueDate = 'Enter a valid date.';
  if (!STATUSES.includes(status)) e.status = 'Invalid status.';
  return { e, v: { title, description, category, priority, due, status } };
}
const bad = (res, errors) => res.status(400).json({ error: 'Please fix the highlighted fields.', errors });

exports.list = h(async (req, res) => {
  const q = req.query;
  const where = ['user_id = $1'];
  const p = [req.session.userId];
  const add = (sql, v) => { p.push(v); where.push(sql.split('?').join('$' + p.length)); };

  if (q.q) add('(title ILIKE ? OR description ILIKE ?)', '%' + String(q.q).slice(0, 100).replace(/[\\%_]/g, '\\$&') + '%');
  if (q.status === 'overdue') { where.push("status = 'pending'"); add('due_date < ?', today(req)); }
  else if (STATUSES.includes(q.status)) add('status = ?', q.status);
  if (PRIORITIES.includes(q.priority)) add('priority = ?', q.priority);
  if (q.category) add('lower(category) = lower(?)', String(q.category).slice(0, 40));
  if (dateOk(q.dueFrom)) add('due_date >= ?', q.dueFrom);
  if (dateOk(q.dueTo)) add('due_date <= ?', q.dueTo);

  const sorts = {
    due_date: 'due_date', created_at: 'created_at', title: 'lower(title)',
    priority: "CASE priority WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END",
  };
  const col = sorts[q.sort] || sorts.created_at;
  const dir = q.order === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(parseInt(q.limit, 10) || 500, 500);
  const { rows } = await pool.query(
    `SELECT * FROM tasks WHERE ${where.join(' AND ')} ORDER BY ${col} ${dir}${q.sort === 'due_date' ? ' NULLS LAST' : ''}, id DESC LIMIT ${limit}`, p);
  res.json({ tasks: rows.map(out) });
});

exports.stats = h(async (req, res) => {
  const uid = req.session.userId;
  const [t, cat, pri] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status='completed')::int AS completed,
              COUNT(*) FILTER (WHERE status='pending')::int AS pending,
              COUNT(*) FILTER (WHERE status='pending' AND due_date < $2)::int AS overdue
         FROM tasks WHERE user_id=$1`, [uid, today(req)]),
    pool.query(
      `SELECT category, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='completed')::int AS completed
         FROM tasks WHERE user_id=$1 GROUP BY category ORDER BY total DESC, category LIMIT 12`, [uid]),
    pool.query(`SELECT priority, COUNT(*)::int AS n FROM tasks WHERE user_id=$1 AND status='pending' GROUP BY priority`, [uid]),
  ]);
  const s = t.rows[0];
  res.json({ ...s, percent: s.total ? Math.round((s.completed / s.total) * 100) : 0, byCategory: cat.rows, pendingByPriority: pri.rows });
});

exports.create = h(async (req, res) => {
  const { e, v } = clean(req.body);
  if (Object.keys(e).length) return bad(res, e);
  const { rows } = await pool.query(
    'INSERT INTO tasks (user_id,title,description,category,priority,due_date,status) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [req.session.userId, v.title, v.description, v.category, v.priority, v.due, v.status]);
  res.status(201).json({ task: out(rows[0]) });
});

exports.update = h(async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: 'Task not found.' });
  const { e, v } = clean(req.body);
  if (Object.keys(e).length) return bad(res, e);
  const { rows } = await pool.query(
    `UPDATE tasks SET title=$1, description=$2, category=$3, priority=$4, due_date=$5, status=$6, updated_at=now()
      WHERE id=$7 AND user_id=$8 RETURNING *`,
    [v.title, v.description, v.category, v.priority, v.due, v.status, req.params.id, req.session.userId]);
  if (!rows[0]) return res.status(404).json({ error: 'Task not found.' });
  res.json({ task: out(rows[0]) });
});

exports.setStatus = h(async (req, res) => {
  const status = req.body && req.body.status;
  if (!validId(req.params.id) || !STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid request.' });
  const { rows } = await pool.query(
    'UPDATE tasks SET status=$1, updated_at=now() WHERE id=$2 AND user_id=$3 RETURNING *',
    [status, req.params.id, req.session.userId]);
  if (!rows[0]) return res.status(404).json({ error: 'Task not found.' });
  res.json({ task: out(rows[0]) });
});

exports.remove = h(async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: 'Task not found.' });
  const r = await pool.query('DELETE FROM tasks WHERE id=$1 AND user_id=$2', [req.params.id, req.session.userId]);
  if (!r.rowCount) return res.status(404).json({ error: 'Task not found.' });
  res.json({ ok: true });
});
