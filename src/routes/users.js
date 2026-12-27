const router = require('express').Router();
const bcrypt = require('bcrypt'), crypto = require('crypto');
const db = require('../db');
const U = require('../util');
const { requireLogin, requireRole } = require('../middleware/auth');
router.use(requireLogin);
const temp = () => 'Fyp@' + crypto.randomInt(1000, 9999);
const dup = (e, res) => e.code === 'ER_DUP_ENTRY' ? res.status(409).json({ error: 'That email or roll number is already in use.' }) : null;

router.get('/', U.wrap(async (req, res) => {
  const role = req.query.role === 'supervisor' ? 'supervisor' : 'student', admin = req.session.user.role === 'admin';
  if (role === 'student' && !admin) return res.status(403).json({ error: 'Not allowed.' });
  const rows = (await db.query(role === 'supervisor'
    ? "SELECT u.id, u.full_name, u.email, u.phone, u.capacity, u.active, (SELECT COUNT(*) FROM projects WHERE supervisor_id=u.id) AS load_count FROM users u WHERE u.role='supervisor' ORDER BY u.full_name"
    : "SELECT u.id, u.full_name, u.email, u.roll_no, u.phone, u.active, (SELECT p.title FROM project_members m JOIN projects p ON p.id=m.project_id WHERE m.student_id=u.id LIMIT 1) AS project_title FROM users u WHERE u.role='student' ORDER BY u.full_name"))[0];
  res.json(admin ? rows : rows.filter(r => r.active).map(r => ({ id: r.id, full_name: r.full_name, capacity: r.capacity, load_count: r.load_count })));
}));
router.post('/', requireRole('admin'), U.wrap(async (req, res) => {
  const b = req.body, role = b.role === 'supervisor' ? 'supervisor' : 'student', name = String(b.full_name || '').trim(), email = String(b.email || '').trim().toLowerCase(), roll = String(b.roll_no || '').trim();
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a name and a valid email.' });
  if (role === 'student' && !roll) return res.status(400).json({ error: 'Enter the roll number.' });
  const pw = temp();
  try {
    const [r] = await db.query('INSERT INTO users (full_name,email,roll_no,password_hash,role,capacity) VALUES (?,?,?,?,?,?)', [name, email, roll || null, await bcrypt.hash(pw, 10), role, parseInt(b.capacity, 10) || 5]);
    await U.log(req.session.user.id, `${req.session.user.name} created the ${role} account for ${name}`);
    res.json({ id: r.insertId, temp_password: pw });
  } catch (e) { if (!dup(e, res)) throw e; }
}));
router.put('/:id', requireRole('admin'), U.wrap(async (req, res) => {
  const b = req.body, id = parseInt(req.params.id, 10) || 0, name = String(b.full_name || '').trim(), email = String(b.email || '').trim().toLowerCase();
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a name and a valid email.' });
  if (id === req.session.user.id && String(b.active) === '0') return res.status(400).json({ error: 'You cannot disable your own account.' });
  try {
    await db.query('UPDATE users SET full_name=?, email=?, roll_no=COALESCE(?,roll_no), phone=?, capacity=COALESCE(?,capacity), active=? WHERE id=? AND role<>\'admin\'',
      [name, email, String(b.roll_no || '').trim() || null, String(b.phone || '').trim() || null, parseInt(b.capacity, 10) || null, String(b.active) === '0' ? 0 : 1, id]);
    await U.log(req.session.user.id, `${req.session.user.name} updated the account of ${name}`);
    res.json({ ok: true });
  } catch (e) { if (!dup(e, res)) throw e; }
}));
router.post('/:id/reset', requireRole('admin'), U.wrap(async (req, res) => {
  const pw = temp();
  const [r] = await db.query("UPDATE users SET password_hash=? WHERE id=? AND role<>'admin'", [await bcrypt.hash(pw, 10), parseInt(req.params.id, 10) || 0]);
  if (!r.affectedRows) return res.status(404).json({ error: 'User not found.' });
  res.json({ temp_password: pw });
}));
module.exports = router;
