const router = require('express').Router();
const path = require('path'), fs = require('fs'), crypto = require('crypto'), multer = require('multer');
const db = require('../db');
const U = require('../util');
const { requireLogin, requireRole } = require('../middleware/auth');
fs.mkdirSync(U.UP, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({ destination: U.UP, filename: (req, f, cb) => cb(null, Date.now() + '-' + crypto.randomBytes(5).toString('hex') + path.extname(f.originalname).toLowerCase()) }),
  limits: { fileSize: 25 * 1048576 },
});
const up = (req, res, next) => upload.single('file')(req, res, e => e ? res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? 'That file is too large.' : 'Upload failed. Try again.' }) : next());
const idOf = req => parseInt(req.params.id, 10) || 0;
const nf = res => res.status(404).json({ error: 'Project not found or you do not have access.' });
router.use(requireLogin);

const LIST = `SELECT p.id, p.title, p.status, p.domain, p.created_at, p.supervisor_id, p.preferred_supervisor_id,
  s.full_name AS supervisor, pr.full_name AS preferred,
  (SELECT GROUP_CONCAT(u.full_name SEPARATOR ', ') FROM project_members m JOIN users u ON u.id=m.student_id WHERE m.project_id=p.id) AS students,
  (SELECT COUNT(*) FROM project_members WHERE project_id=p.id) AS group_size,
  (SELECT COUNT(*) FROM milestones WHERE project_id=p.id) AS ms_total,
  (SELECT COUNT(*) FROM milestones WHERE project_id=p.id AND status='done') AS ms_done,
  (SELECT COUNT(*) FROM milestones WHERE project_id=p.id AND status<>'done' AND due_date<CURDATE()) AS overdue,
  (SELECT COUNT(*) FROM submissions WHERE project_id=p.id AND review_status IN ('submitted','under_review')) AS awaiting
  FROM projects p LEFT JOIN users s ON s.id=p.supervisor_id LEFT JOIN users pr ON pr.id=p.preferred_supervisor_id`;

async function detail(user, id) {
  const p = await U.getProject(user, id); if (!p) return null;
  const q = async (s, a) => (await db.query(s, a))[0];
  return {
    project: p,
    members: await q('SELECT u.id, u.full_name, u.roll_no FROM project_members m JOIN users u ON u.id=m.student_id WHERE m.project_id=? ORDER BY u.id', [id]),
    milestones: await q('SELECT id, title, due_date, status, notes FROM milestones WHERE project_id=? ORDER BY due_date, id', [id]),
    submissions: await q(`SELECT s.id, s.file_name, s.version, s.kind, s.review_status, s.note, s.submitted_at, s.milestone_id, s.stored_name IS NOT NULL AS has_file, u.full_name AS by_name, m.title AS milestone
      FROM submissions s JOIN users u ON u.id=s.submitted_by LEFT JOIN milestones m ON m.id=s.milestone_id WHERE s.project_id=? ORDER BY s.submitted_at DESC, s.id DESC`, [id]),
    feedback: await q('SELECT f.id, f.comment, f.follow_up, f.created_at, u.full_name AS by_name FROM feedback f JOIN users u ON u.id=f.supervisor_id WHERE f.project_id=? ORDER BY f.created_at DESC, f.id DESC', [id]),
  };
}

router.get('/', U.wrap(async (req, res) => {
  const [w, pa] = U.scope(req.session.user);
  res.json((await db.query(`${LIST} WHERE ${w} ORDER BY p.created_at DESC, p.id DESC`, pa))[0]);
}));
router.get('/mine', requireRole('student'), U.wrap(async (req, res) => {
  const [[m]] = await db.query('SELECT project_id FROM project_members WHERE student_id=? LIMIT 1', [req.session.user.id]);
  res.json(m ? await detail(req.session.user, m.project_id) : null);
}));
router.get('/:id', U.wrap(async (req, res) => { const d = await detail(req.session.user, idOf(req)); d ? res.json(d) : nf(res); }));

router.post('/', requireRole('student'), U.wrap(async (req, res) => {
  const u = req.session.user, b = req.body, S = await U.settings();
  const title = String(b.title || '').trim(), abstract = String(b.abstract || '').trim();
  if (!title || !abstract) return res.status(400).json({ error: 'Enter a project title and an abstract.' });
  if ((await db.query('SELECT 1 FROM project_members WHERE student_id=?', [u.id]))[0].length) return res.status(409).json({ error: 'You are already part of a project.' });
  const rolls = [b.member2, b.member3].map(x => String(x || '').trim()).filter(Boolean), ids = [];
  if (1 + rolls.length > +S.max_group) return res.status(400).json({ error: `Groups can have at most ${S.max_group} students.` });
  for (const r of rolls) {
    const [[s]] = await db.query("SELECT id FROM users WHERE roll_no=? AND role='student'", [r]);
    if (!s) return res.status(400).json({ error: `No student found with roll number ${r}.` });
    if (s.id === u.id || ids.includes(s.id)) return res.status(400).json({ error: `Roll number ${r} is listed twice.` });
    if ((await db.query('SELECT 1 FROM project_members WHERE student_id=?', [s.id]))[0].length) return res.status(409).json({ error: `${r} is already in another project.` });
    ids.push(s.id);
  }
  const [r] = await db.query("INSERT INTO projects (title,abstract,domain,preferred_supervisor_id,status) VALUES (?,?,?,?,'proposed')", [title, abstract, b.domain || null, parseInt(b.preferred, 10) || null]);
  for (const sid of [u.id, ...ids]) await db.query('INSERT INTO project_members VALUES (?,?)', [r.insertId, sid]);
  await U.notifyMany(await U.admins(), `New project registered: ${title}`, `#/project/${r.insertId}`);
  for (const sid of ids) await U.notify(sid, `You were added to the project "${title}"`, '#/myfyp');
  await U.log(u.id, `${u.name} registered the project "${title}"`);
  res.json({ id: r.insertId });
}));

router.put('/:id', requireRole('student'), U.wrap(async (req, res) => {
  const id = idOf(req), p = await U.getProject(req.session.user, id); if (!p) return nf(res);
  if (!['proposed', 'changes_requested', 'rejected'].includes(p.status)) return res.status(400).json({ error: 'This project can no longer be edited.' });
  const title = String(req.body.title || '').trim(), abstract = String(req.body.abstract || '').trim();
  if (!title || !abstract) return res.status(400).json({ error: 'Enter a project title and an abstract.' });
  await db.query('UPDATE projects SET title=?, abstract=?, domain=?, preferred_supervisor_id=? WHERE id=?', [title, abstract, req.body.domain || null, parseInt(req.body.preferred, 10) || null, id]);
  await U.log(req.session.user.id, `${req.session.user.name} updated the project "${title}"`);
  res.json({ ok: true });
}));

router.post('/:id/submissions', requireRole('student'), up, U.wrap(async (req, res) => {
  const f = req.file, rm = () => f && fs.unlink(f.path, () => {}), u = req.session.user, id = idOf(req);
  const p = await U.getProject(u, id); if (!p) { rm(); return nf(res); }
  if (!f) return res.status(400).json({ error: 'Choose a file to upload.' });
  const S = await U.settings(), ext = path.extname(f.originalname).slice(1).toLowerCase();
  if (!S.allowed_types.split(',').map(x => x.trim().toLowerCase()).includes(ext)) { rm(); return res.status(400).json({ error: `Only these file types are allowed: ${S.allowed_types}.` }); }
  if (f.size > S.max_file_mb * 1048576) { rm(); return res.status(400).json({ error: `Files can be at most ${S.max_file_mb} MB.` }); }
  const kind = req.body.kind === 'proposal' ? 'proposal' : 'document';
  const [[v]] = await db.query('SELECT COALESCE(MAX(version),0)+1 AS v FROM submissions WHERE project_id=? AND file_name=?', [id, f.originalname]);
  const [r] = await db.query('INSERT INTO submissions (project_id,milestone_id,file_name,version,review_status,submitted_by,stored_name,kind,note,mime) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [id, parseInt(req.body.milestone_id, 10) || null, f.originalname, v.v, 'submitted', u.id, f.filename, kind, String(req.body.note || '').trim() || null, f.mimetype]);
  if (kind === 'proposal' && ['changes_requested', 'rejected'].includes(p.status)) await db.query("UPDATE projects SET status='proposed' WHERE id=?", [id]);
  await U.notifyMany(p.supervisor_id ? [p.supervisor_id] : await U.admins(), `${u.name} submitted ${f.originalname} (${p.title})`, `#/project/${id}`);
  await U.log(u.id, `${u.name} submitted ${f.originalname} v${v.v}`);
  res.json({ id: r.insertId, version: v.v });
}));

router.post('/:id/decision', requireRole('supervisor', 'admin'), U.wrap(async (req, res) => {
  const u = req.session.user, id = idOf(req), p = await U.getProject(u, id); if (!p) return nf(res);
  const d = req.body.decision, c = String(req.body.comment || '').trim();
  const map = { approve: ['in_progress', 'accepted', 'approved'], changes: ['changes_requested', 'revision_needed', 'sent back for changes'], reject: ['rejected', 'revision_needed', 'rejected'] };
  if (!map[d]) return res.status(400).json({ error: 'Choose a decision.' });
  if (!p.supervisor_id) return res.status(400).json({ error: 'Assign a supervisor before reviewing this proposal.' });
  if (d !== 'approve' && !c) return res.status(400).json({ error: 'Write a comment so the students know what to change.' });
  await db.query('UPDATE projects SET status=? WHERE id=?', [map[d][0], id]);
  await db.query("UPDATE submissions SET review_status=? WHERE project_id=? AND kind='proposal' AND review_status IN ('submitted','under_review')", [map[d][1], id]);
  if (d === 'approve') {
    if (!(await db.query('SELECT 1 FROM milestones WHERE project_id=?', [id]))[0].length)
      await db.query('INSERT INTO milestones (project_id,title,due_date,deadline_id) SELECT ?,title,due_date,id FROM deadlines', [id]);
    await db.query("UPDATE milestones SET status='done' WHERE project_id=? AND title LIKE 'Proposal%' AND status='pending'", [id]);
  }
  if (c) await db.query('INSERT INTO feedback (project_id,supervisor_id,comment,follow_up) VALUES (?,?,?,?)', [id, p.supervisor_id, c, d === 'changes' ? 'Update your proposal and upload it again' : null]);
  await U.notifyMany(await U.members(id), `Your proposal "${p.title}" was ${map[d][2]}`, '#/myfyp');
  await U.log(u.id, `${u.name} ${map[d][2]} the proposal "${p.title}"`);
  res.json({ status: map[d][0] });
}));

router.post('/:id/feedback', requireRole('supervisor', 'admin'), U.wrap(async (req, res) => {
  const u = req.session.user, id = idOf(req), p = await U.getProject(u, id); if (!p) return nf(res);
  const c = String(req.body.comment || '').trim(); if (!c) return res.status(400).json({ error: 'Write your feedback first.' });
  await db.query('INSERT INTO feedback (project_id,supervisor_id,comment,follow_up) VALUES (?,?,?,?)', [id, p.supervisor_id || u.id, c, String(req.body.follow_up || '').trim() || null]);
  await U.notifyMany(await U.members(id), `New feedback on "${p.title}"`, '#/feedback');
  await U.log(u.id, `${u.name} gave feedback on "${p.title}"`);
  res.json({ ok: true });
}));

router.post('/:id/assign', requireRole('admin'), U.wrap(async (req, res) => {
  const u = req.session.user, id = idOf(req), p = await U.getProject(u, id); if (!p) return nf(res);
  const [[s]] = await db.query("SELECT id, full_name, capacity FROM users WHERE id=? AND role='supervisor' AND active=1", [parseInt(req.body.supervisor_id, 10) || 0]);
  if (!s) return res.status(400).json({ error: 'Choose a supervisor.' });
  if (s.id !== p.supervisor_id) {
    const [[c]] = await db.query('SELECT COUNT(*) AS n FROM projects WHERE supervisor_id=?', [s.id]);
    if (c.n >= s.capacity) return res.status(400).json({ error: `${s.full_name} already supervises ${c.n} of ${s.capacity} projects.` });
  }
  await db.query('UPDATE projects SET supervisor_id=? WHERE id=?', [s.id, id]);
  await U.notify(s.id, `You were assigned the project "${p.title}"`, `#/project/${id}`);
  await U.notifyMany(await U.members(id), `${s.full_name} is now the supervisor of "${p.title}"`, '#/myfyp');
  await U.log(u.id, `${u.name} assigned ${s.full_name} to "${p.title}"`);
  res.json({ ok: true });
}));
module.exports = router;
