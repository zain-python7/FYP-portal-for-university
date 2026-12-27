const router = require('express').Router();
const db = require('../db');
const { requireLogin } = require('../middleware/auth');

// One endpoint, three role-specific views of the same data.
router.get('/', requireLogin, async (req, res, next) => {
  try {
    const { id, role } = req.session.user;

    if (role === 'student') {
      const [projects] = await db.query(
        `SELECT p.id, p.title, p.status, u.full_name AS supervisor
           FROM projects p JOIN project_members m ON m.project_id = p.id
           LEFT JOIN users u ON u.id = p.supervisor_id WHERE m.student_id = ?`, [id]);
      const pid = projects[0]?.id;
      const [milestones] = pid ? await db.query(
        'SELECT title, due_date, status FROM milestones WHERE project_id = ? ORDER BY due_date', [pid]) : [[]];
      const [feedback] = pid ? await db.query(
        'SELECT comment, follow_up, created_at FROM feedback WHERE project_id = ? ORDER BY created_at DESC LIMIT 3', [pid]) : [[]];
      return res.json({ role, project: projects[0] || null, milestones, feedback });
    }

    if (role === 'supervisor') {
      const [projects] = await db.query(
        `SELECT p.id, p.title, p.status,
                (SELECT COUNT(*) FROM milestones WHERE project_id = p.id AND status <> 'done') AS open_milestones,
                (SELECT COUNT(*) FROM submissions WHERE project_id = p.id AND review_status = 'submitted') AS awaiting_review
           FROM projects p WHERE p.supervisor_id = ?`, [id]);
      return res.json({ role, projects });
    }

    const [[counts]] = await db.query(
      `SELECT (SELECT COUNT(*) FROM users WHERE role='student') AS students,
              (SELECT COUNT(*) FROM users WHERE role='supervisor') AS supervisors,
              (SELECT COUNT(*) FROM projects) AS projects,
              (SELECT COUNT(*) FROM projects WHERE supervisor_id IS NULL) AS unassigned,
              (SELECT COUNT(*) FROM milestones WHERE status <> 'done' AND due_date < CURDATE()) AS overdue`);
    res.json({ role, counts });
  } catch (e) { next(e); }
});

module.exports = router;
