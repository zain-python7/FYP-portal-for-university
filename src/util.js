const path = require('path');
const db = require('./db');
exports.UP = path.join(__dirname, '..', 'uploads');
exports.wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
exports.notify = (uid, msg, link) => db.query('INSERT INTO notifications (user_id,message,link) VALUES (?,?,?)', [uid, msg, link || null]);
exports.notifyMany = async (ids, msg, link) => { for (const id of ids) await exports.notify(id, msg, link); };
exports.log = (uid, text) => db.query('INSERT INTO activity (user_id,text) VALUES (?,?)', [uid, text]);
exports.admins = async () => (await db.query("SELECT id FROM users WHERE role='admin'"))[0].map(r => r.id);
exports.members = async pid => (await db.query('SELECT student_id FROM project_members WHERE project_id=?', [pid]))[0].map(r => r.student_id);
exports.settings = async () => {
  const s = { department: 'Computer Science', academic_year: '2026-27', max_group: '3', max_file_mb: '10', allowed_types: 'pdf,docx' };
  (await db.query('SELECT k,v FROM settings'))[0].forEach(r => { s[r.k] = r.v; });
  return s;
};
// SQL fragment limiting rows to what the signed-in user may see (alias p = projects)
exports.scope = u => u.role === 'admin' ? ['1=1', []]
  : u.role === 'supervisor' ? ['p.supervisor_id=?', [u.id]]
  : ['p.id IN (SELECT project_id FROM project_members WHERE student_id=?)', [u.id]];
exports.getProject = async (u, id) => {
  if (!id) return null;
  const [[p]] = await db.query('SELECT p.*, s.full_name AS supervisor_name FROM projects p LEFT JOIN users s ON s.id=p.supervisor_id WHERE p.id=?', [id]);
  if (!p) return null;
  if (u.role === 'admin') return p;
  if (u.role === 'supervisor') return p.supervisor_id === u.id ? p : null;
  return (await db.query('SELECT 1 FROM project_members WHERE project_id=? AND student_id=?', [id, u.id]))[0].length ? p : null;
};
