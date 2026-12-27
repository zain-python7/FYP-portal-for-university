const router = require('express').Router();
const path = require('path'), fs = require('fs');
const db = require('../db');
const U = require('../util');
const { requireLogin, requireRole } = require('../middleware/auth');
router.use(requireLogin);
const q = async (s, a = []) => (await db.query(s, a))[0];
const idOf = req => parseInt(req.params.id, 10) || 0;
const AWAIT = "('submitted','under_review')";

router.get('/files/:id', U.wrap(async (req, res) => {
  const [[s]] = await db.query('SELECT * FROM submissions WHERE id=?', [idOf(req)]);
  if (!s || !s.stored_name) return res.status(404).send('File not available.');
  if (!(await U.getProject(req.session.user, s.project_id))) return res.status(403).send('You do not have access to this file.');
  const fp = path.join(U.UP, path.basename(s.stored_name));
  if (!fs.existsSync(fp)) return res.status(404).send('File not found on the server.');
  res.setHeader('Content-Type', /\.pdf$/i.test(s.stored_name) ? 'application/pdf' : 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `${req.query.dl === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(s.file_name)}`);
  res.sendFile(fp);
}));

router.get('/submissions', U.wrap(async (req, res) => {
  const [w, pa] = U.scope(req.session.user);
  res.json(await q(`SELECT s.id, s.file_name, s.version, s.kind, s.review_status, s.submitted_at, s.project_id, s.stored_name IS NOT NULL AS has_file, p.title AS project, u.full_name AS by_name
    FROM submissions s JOIN projects p ON p.id=s.project_id JOIN users u ON u.id=s.submitted_by WHERE ${w}
    ${req.query.status === 'awaiting' ? `AND s.kind='document' AND s.review_status IN ${AWAIT}` : ''} ORDER BY s.submitted_at DESC, s.id DESC`, pa));
}));
router.patch('/submissions/:id', requireRole('supervisor', 'admin'), U.wrap(async (req, res) => {
  const [[s]] = await db.query('SELECT * FROM submissions WHERE id=?', [idOf(req)]);
  const p = s && await U.getProject(req.session.user, s.project_id);
  if (!p) return res.status(404).json({ error: 'Submission not found.' });
  const st = req.body.review_status;
  if (!['under_review', 'accepted', 'revision_needed'].includes(st)) return res.status(400).json({ error: 'Invalid status.' });
  await db.query('UPDATE submissions SET review_status=? WHERE id=?', [st, s.id]);
  await U.notifyMany(await U.members(p.id), `${s.file_name} was marked "${st === 'accepted' ? 'accepted' : st === 'revision_needed' ? 'revision needed' : 'under review'}"`, '#/documents');
  await U.log(req.session.user.id, `${req.session.user.name} marked ${s.file_name} as ${st.replace('_', ' ')}`);
  res.json({ ok: true });
}));

router.get('/milestones', U.wrap(async (req, res) => {
  const [w, pa] = U.scope(req.session.user);
  res.json(await q(`SELECT m.id, m.title, m.due_date, m.status, m.notes, m.project_id, p.title AS project FROM milestones m JOIN projects p ON p.id=m.project_id WHERE ${w} ORDER BY m.due_date, m.id`, pa));
}));
router.patch('/milestones/:id', U.wrap(async (req, res) => {
  const u = req.session.user, [[m]] = await db.query('SELECT * FROM milestones WHERE id=?', [idOf(req)]);
  const p = m && await U.getProject(u, m.project_id);
  if (!p) return res.status(404).json({ error: 'Milestone not found.' });
  if (!['pending', 'in_progress', 'done'].includes(req.body.status)) return res.status(400).json({ error: 'Choose a status.' });
  await db.query('UPDATE milestones SET status=?, notes=? WHERE id=?', [req.body.status, String(req.body.notes || '').trim() || null, m.id]);
  if (u.role === 'student' && p.supervisor_id) await U.notify(p.supervisor_id, `${u.name} updated "${m.title}" to ${req.body.status.replace('_', ' ')}`, `#/project/${p.id}`);
  await U.log(u.id, `${u.name} set "${m.title}" to ${req.body.status.replace('_', ' ')} (${p.title})`);
  res.json({ ok: true });
}));

router.get('/feedback', U.wrap(async (req, res) => {
  const [w, pa] = U.scope(req.session.user);
  res.json(await q(`SELECT f.id, f.comment, f.follow_up, f.created_at, p.id AS project_id, p.title AS project, u.full_name AS by_name FROM feedback f JOIN projects p ON p.id=f.project_id JOIN users u ON u.id=f.supervisor_id WHERE ${w} ORDER BY f.created_at DESC, f.id DESC`, pa));
}));

router.get('/deadlines', U.wrap(async (req, res) => res.json(await q('SELECT id, title, applies_to, due_date FROM deadlines ORDER BY due_date'))));
const dl = (req, res) => {
  const t = String(req.body.title || '').trim(), d = String(req.body.due_date || '');
  if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(d)) { res.status(400).json({ error: 'Enter a title and a due date.' }); return null; }
  return [t, d, String(req.body.applies_to || 'All projects')];
};
router.post('/deadlines', requireRole('admin'), U.wrap(async (req, res) => {
  const v = dl(req, res); if (!v) return;
  const [r] = await db.query('INSERT INTO deadlines (title,due_date,applies_to) VALUES (?,?,?)', v);
  await db.query("INSERT INTO milestones (project_id,title,due_date,deadline_id) SELECT id,?,?,? FROM projects WHERE status IN ('approved','in_progress')", [v[0], v[1], r.insertId]);
  await db.query("INSERT INTO notifications (user_id,message,link) SELECT m.student_id,?,'#/milestones' FROM project_members m JOIN projects p ON p.id=m.project_id WHERE p.status IN ('approved','in_progress')", [`New deadline: ${v[0]} on ${v[1]}`]);
  await U.log(req.session.user.id, `${req.session.user.name} added the deadline "${v[0]}"`);
  res.json({ id: r.insertId });
}));
router.put('/deadlines/:id', requireRole('admin'), U.wrap(async (req, res) => {
  const v = dl(req, res); if (!v) return;
  await db.query('UPDATE deadlines SET title=?, due_date=?, applies_to=? WHERE id=?', [...v, idOf(req)]);
  await db.query('UPDATE milestones SET title=?, due_date=? WHERE deadline_id=?', [v[0], v[1], idOf(req)]);
  await U.log(req.session.user.id, `${req.session.user.name} changed the deadline "${v[0]}"`);
  res.json({ ok: true });
}));
router.delete('/deadlines/:id', requireRole('admin'), U.wrap(async (req, res) => {
  await db.query('DELETE FROM milestones WHERE deadline_id=?', [idOf(req)]);
  await db.query('DELETE FROM deadlines WHERE id=?', [idOf(req)]);
  await U.log(req.session.user.id, `${req.session.user.name} removed a deadline`);
  res.json({ ok: true });
}));

router.get('/notifications', U.wrap(async (req, res) => {
  const items = await q('SELECT id, message, link, is_read, created_at FROM notifications WHERE user_id=? ORDER BY created_at DESC, id DESC LIMIT 50', [req.session.user.id]);
  res.json({ items, unread: items.filter(i => !i.is_read).length });
}));
router.get('/notifications/count', U.wrap(async (req, res) => res.json({ unread: (await q('SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND is_read=0', [req.session.user.id]))[0].n })));
router.post('/notifications/read-all', U.wrap(async (req, res) => { await db.query('UPDATE notifications SET is_read=1 WHERE user_id=?', [req.session.user.id]); res.json({ ok: true }); }));
router.post('/notifications/:id/read', U.wrap(async (req, res) => { await db.query('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?', [idOf(req), req.session.user.id]); res.json({ ok: true }); }));

router.get('/search', U.wrap(async (req, res) => {
  const t = String(req.query.q || '').trim(); if (t.length < 2) return res.json({ projects: [], documents: [], people: [] });
  const u = req.session.user, [w, pa] = U.scope(u), like = `%${t}%`;
  const projects = await q(`SELECT p.id, p.title, (SELECT GROUP_CONCAT(x.full_name SEPARATOR ', ') FROM project_members m JOIN users x ON x.id=m.student_id WHERE m.project_id=p.id) AS students
    FROM projects p WHERE ${w} AND (p.title LIKE ? OR p.abstract LIKE ? OR EXISTS (SELECT 1 FROM project_members m JOIN users x ON x.id=m.student_id WHERE m.project_id=p.id AND x.full_name LIKE ?)) LIMIT 8`, [...pa, like, like, like]);
  const documents = await q(`SELECT s.id, s.file_name, s.version, s.project_id, p.title AS project FROM submissions s JOIN projects p ON p.id=s.project_id WHERE ${w} AND s.file_name LIKE ? LIMIT 8`, [...pa, like]);
  let people = [];
  if (u.role === 'admin') people = await q('SELECT id, full_name, role, email FROM users WHERE full_name LIKE ? OR email LIKE ? OR roll_no LIKE ? LIMIT 8', [like, like, like]);
  else if (u.role === 'supervisor') people = await q(`SELECT DISTINCT x.id, x.full_name, x.role, x.email FROM users x JOIN project_members m ON m.student_id=x.id JOIN projects p ON p.id=m.project_id WHERE ${w} AND (x.full_name LIKE ? OR x.roll_no LIKE ?) LIMIT 8`, [...pa, like, like]);
  res.json({ projects, documents, people });
}));

const weeks = rows => { const out = [0, 0, 0, 0, 0], now = Date.now(); rows.forEach(r => { const i = 4 - Math.floor((now - new Date(r.t)) / (7 * 864e5)); if (i >= 0 && i < 5) out[i]++; }); return out.map((v, i) => ({ label: i === 4 ? 'This week' : `${4 - i}w ago`, value: v })); };
router.get('/overview', requireRole('supervisor', 'admin'), U.wrap(async (req, res) => {
  const u = req.session.user, [w, pa] = U.scope(u), n = async (s, a = pa) => (await q(s, a))[0].n;
  const stats = {
    projects: await n(`SELECT COUNT(*) AS n FROM projects p WHERE ${w}`),
    proposals: await n(`SELECT COUNT(*) AS n FROM projects p WHERE ${w} AND p.status='proposed'`),
    docs: await n(`SELECT COUNT(*) AS n FROM submissions s JOIN projects p ON p.id=s.project_id WHERE ${w} AND s.kind='document' AND s.review_status IN ${AWAIT}`),
    open: await n(`SELECT COUNT(*) AS n FROM milestones m JOIN projects p ON p.id=m.project_id WHERE ${w} AND m.status<>'done'`),
    overdue: await n(`SELECT COUNT(*) AS n FROM milestones m JOIN projects p ON p.id=m.project_id WHERE ${w} AND m.status<>'done' AND m.due_date<CURDATE()`),
  };
  const queue = await q(`SELECT p.id, p.title, (SELECT GROUP_CONCAT(x.full_name SEPARATOR ', ') FROM project_members m JOIN users x ON x.id=m.student_id WHERE m.project_id=p.id) AS students FROM projects p WHERE ${w} AND p.status='proposed' ORDER BY p.created_at LIMIT 5`, pa);
  const docs = await q(`SELECT s.id, s.file_name, s.project_id, p.title AS project FROM submissions s JOIN projects p ON p.id=s.project_id WHERE ${w} AND s.kind='document' AND s.review_status IN ${AWAIT} ORDER BY s.submitted_at DESC LIMIT 5`, pa);
  const out = { stats, queue, docs };
  if (u.role === 'admin') {
    stats.students = await n("SELECT COUNT(*) AS n FROM users WHERE role='student'", []);
    stats.supervisors = await n("SELECT COUNT(*) AS n FROM users WHERE role='supervisor'", []);
    stats.unassigned = await n("SELECT COUNT(*) AS n FROM projects WHERE supervisor_id IS NULL AND status NOT IN ('rejected','completed')", []);
    out.bars = weeks(await q('SELECT submitted_at AS t FROM submissions WHERE submitted_at > NOW() - INTERVAL 35 DAY'));
    out.attention = [
      ...(await q("SELECT id, title FROM projects WHERE supervisor_id IS NULL AND status NOT IN ('rejected','completed') ORDER BY created_at LIMIT 4")).map(p => ({ id: p.id, title: p.title, sub: 'No supervisor assigned', badge: 'Assign', kind: 'late', href: `#/assignment/${p.id}` })),
      ...(await q("SELECT DISTINCT p.id, p.title FROM projects p JOIN milestones m ON m.project_id=p.id WHERE m.status<>'done' AND m.due_date<CURDATE() LIMIT 4")).map(p => ({ id: p.id, title: p.title, sub: 'Has an overdue milestone', badge: 'Overdue', kind: 'late', href: `#/project/${p.id}` })),
    ];
  }
  res.json(out);
}));

router.get('/activity', requireRole('admin'), U.wrap(async (req, res) => res.json({
  bars: weeks(await q('SELECT created_at AS t FROM feedback WHERE created_at > NOW() - INTERVAL 35 DAY')),
  items: await q('SELECT a.id, a.text, a.created_at, u.full_name AS who FROM activity a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC, a.id DESC LIMIT 30'),
})));
router.get('/settings', U.wrap(async (req, res) => res.json(await U.settings())));
router.put('/settings', requireRole('admin'), U.wrap(async (req, res) => {
  const b = req.body, g = +b.max_group, f = +b.max_file_mb;
  if (!(g >= 1 && g <= 6)) return res.status(400).json({ error: 'Max group size must be between 1 and 6.' });
  if (!(f >= 1 && f <= 25)) return res.status(400).json({ error: 'Max file size must be between 1 and 25 MB.' });
  const types = String(b.allowed_types || '').toLowerCase().split(/[ ,]+/).filter(x => /^[a-z0-9]{2,5}$/.test(x));
  if (!types.length) return res.status(400).json({ error: 'List at least one file type, for example: pdf, docx.' });
  const vals = { department: String(b.department || '').trim(), academic_year: String(b.academic_year || '').trim(), max_group: String(g), max_file_mb: String(f), allowed_types: types.join(',') };
  for (const [k, v] of Object.entries(vals)) await db.query('INSERT INTO settings (k,v) VALUES (?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)', [k, v]);
  await U.log(req.session.user.id, `${req.session.user.name} changed portal settings`);
  res.json({ ok: true });
}));
router.post('/help', U.wrap(async (req, res) => {
  const s = String(req.body.subject || '').trim(), m = String(req.body.message || '').trim();
  if (!s || !m) return res.status(400).json({ error: 'Enter a subject and a message.' });
  await U.notifyMany(await U.admins(), `Help request from ${req.session.user.name}: ${s}. ${m}`.slice(0, 250));
  res.json({ ok: true });
}));
module.exports = router;
