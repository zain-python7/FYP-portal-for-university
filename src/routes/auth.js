const router = require('express').Router();
const bcrypt = require('bcrypt');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { wrap } = require('../util');
const { requireLogin } = require('../middleware/auth');

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: { error: 'Too many attempts. Try again in 15 minutes.' } });

router.post('/login', loginLimiter, wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(), password = String(req.body.password || '');
  if (!email || !password) return res.status(400).json({ error: 'Enter both your email and password.' });
  const [[user]] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'Email or password is incorrect.' });
  if (user.active === 0) return res.status(403).json({ error: 'This account is disabled. Contact the FYP office.' });
  req.session.regenerate(() => {
    req.session.user = { id: user.id, name: user.full_name, role: user.role };
    res.json({ user: req.session.user });
  });
}));
router.post('/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
router.get('/me', requireLogin, wrap(async (req, res) => {
  const [[u]] = await db.query('SELECT id, full_name AS name, role, email, roll_no, phone FROM users WHERE id=?', [req.session.user.id]);
  res.json({ user: u });
}));
router.put('/me', requireLogin, wrap(async (req, res) => {
  const name = String(req.body.full_name || '').trim();
  if (!name) return res.status(400).json({ error: 'Enter your full name.' });
  await db.query('UPDATE users SET full_name=?, phone=? WHERE id=?', [name, String(req.body.phone || '').trim() || null, req.session.user.id]);
  req.session.user.name = name; res.json({ ok: true });
}));
router.post('/password', requireLogin, wrap(async (req, res) => {
  const [[u]] = await db.query('SELECT password_hash FROM users WHERE id=?', [req.session.user.id]);
  if (!(await bcrypt.compare(String(req.body.current || ''), u.password_hash))) return res.status(400).json({ error: 'Your current password is not correct.' });
  const n = String(req.body.next || '');
  if (n.length < 8) return res.status(400).json({ error: 'Use at least 8 characters for the new password.' });
  await db.query('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(n, 10), req.session.user.id]);
  res.json({ ok: true });
}));
module.exports = router;
