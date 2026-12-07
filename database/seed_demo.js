// Adds realistic demo projects, files, deadlines and notifications. Safe to run more than once: npm run db:demo
const bcrypt = require('bcrypt'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const db = require('../src/db');
const UP = path.join(__dirname, '..', 'uploads'); fs.mkdirSync(UP, { recursive: true });
const wrap = (t, n = 80) => { const out = []; let c = ''; for (const w of t.split(' ')) { if ((c + ' ' + w).trim().length > n) { out.push(c); c = w; } else c = (c + ' ' + w).trim(); } if (c) out.push(c); return out; };
function pdf(title, lines) {
  const e = s => s.replace(/[\\()]/g, '\\$&');
  let c = `BT /F1 20 Tf 60 780 Td (${e(title)}) Tj ET\n`;
  lines.forEach((l, i) => { c += `BT /F1 12 Tf 60 ${740 - i * 20} Td (${e(l)}) Tj ET\n`; });
  const o = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${Buffer.byteLength(c)}>>\nstream\n${c}endstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let out = '%PDF-1.4\n'; const off = [];
  o.forEach((x, i) => { off.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${x}\nendobj\n`; });
  const x = Buffer.byteLength(out);
  out += `xref\n0 ${o.length + 1}\n0000000000 65535 f \n` + off.map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
const user = async (name, email, roll, role) => {
  await db.query('INSERT IGNORE INTO users (full_name,email,roll_no,password_hash,role) VALUES (?,?,?,?,?)', [name, email, roll, await bcrypt.hash('Password123', 10), role]);
  return (await db.query('SELECT id FROM users WHERE email=?', [email]))[0][0].id;
};
async function sub(pid, uid, file, title, body, status, kind = 'proposal', v = 1, mid = null) {
  if ((await db.query('SELECT 1 FROM submissions WHERE project_id=? AND file_name=? AND version=?', [pid, file, v]))[0].length) return;
  const stored = Date.now() + '-' + crypto.randomBytes(5).toString('hex') + '.pdf';
  fs.writeFileSync(path.join(UP, stored), pdf(title, wrap(body)));
  await db.query('INSERT INTO submissions (project_id,milestone_id,file_name,version,review_status,submitted_by,stored_name,kind,mime) VALUES (?,?,?,?,?,?,?,?,?)', [pid, mid, file, v, status, uid, stored, kind, 'application/pdf']);
}
async function proj(title, domain, abs, sup, pref, status, members, ms = []) {
  let [[p]] = await db.query('SELECT id FROM projects WHERE title=?', [title]);
  if (!p) {
    const [r] = await db.query('INSERT INTO projects (title,domain,abstract,supervisor_id,preferred_supervisor_id,status) VALUES (?,?,?,?,?,?)', [title, domain, abs, sup, pref, status]);
    p = { id: r.insertId };
    for (const m of members) await db.query('INSERT IGNORE INTO project_members VALUES (?,?)', [p.id, m]);
    for (const [t, d, s] of ms) await db.query('INSERT INTO milestones (project_id,title,due_date,status) VALUES (?,?,?,?)', [p.id, t, d, s]);
  }
  return p.id;
}
(async () => {
  if (!(await db.query('SELECT 1 FROM deadlines'))[0].length)
    for (const [t, d] of [['Proposal submission', '2026-11-20'], ['Wireframes and prototype', '2026-12-10'], ['Core modules', '2027-01-30']])
      await db.query('INSERT INTO deadlines (title,due_date) VALUES (?,?)', [t, d]);
  await db.query('UPDATE milestones SET deadline_id=(SELECT id FROM deadlines WHERE title=milestones.title LIMIT 1) WHERE deadline_id IS NULL');
  const settings = { department: 'Computer Science', academic_year: '2026-27', max_group: '3', max_file_mb: '10', allowed_types: 'pdf,docx' };
  for (const [k, v] of Object.entries(settings)) await db.query('INSERT IGNORE INTO settings (k,v) VALUES (?,?)', [k, v]);

  const nat = (await db.query("SELECT id FROM users WHERE email='natasha@rcet.edu.pk'"))[0][0].id;
  const zain = (await db.query("SELECT id FROM users WHERE email='zain@rcet.edu.pk'"))[0][0].id;
  const imran = await user('Dr. Imran Shah', 'imran@rcet.edu.pk', null, 'supervisor');
  const hina = await user('Dr. Hina Raza', 'hina@rcet.edu.pk', null, 'supervisor');
  const S = {};
  for (const [n, r] of [['Ayesha Khan', '24-CS-101'], ['Hamza Ali', '24-CS-118'], ['Bilal Ahmed', '24-CS-217'], ['Maryam Iqbal', '24-CS-205'], ['Usman Tariq', '24-CS-290'], ['Sara Malik', '24-CS-330'], ['Noor Fatima', '24-CS-150'], ['Ali Raza', '24-CS-160'], ['Hira Javed', '24-CS-170']])
    S[n] = await user(n, n.toLowerCase().replace(' ', '.') + '@rcet.edu.pk', r, 'student');

  const zp = (await db.query("SELECT id FROM projects WHERE title='FYP Management Portal'"))[0][0]?.id;
  if (zp) {
    await db.query("UPDATE projects SET domain='Web', abstract=? WHERE id=? AND domain IS NULL", ['A user-centred web portal that brings FYP registration, milestones, documents and feedback into one place for students, supervisors and administrators. The design follows HCI principles and is evaluated with representative users.', zp]);
    const wm = (await db.query("SELECT id FROM milestones WHERE project_id=? AND title LIKE 'Wireframes%'", [zp]))[0][0]?.id;
    await sub(zp, zain, 'Proposal.pdf', 'FYP Management Portal - Proposal', 'Problem: FYP activities are managed through scattered messages and files. Solution: one web portal with role-based dashboards, milestone tracking, document submission and supervisor feedback. Evaluation: task-based usability testing with students and supervisors.', 'revision_needed', 'proposal', 1);
    await sub(zp, zain, 'Proposal.pdf', 'FYP Management Portal - Proposal (v2)', 'Revised abstract. Added usability test plan: five tasks, task success rate, error count and a short satisfaction questionnaire. Scope limited to six modules.', 'accepted', 'proposal', 2);
    await sub(zp, zain, 'Wireframes.pdf', 'FYP Management Portal - Wireframes', 'Low-fidelity wireframes for the student dashboard, milestone page, document upload and supervisor review screens. Navigation uses a persistent sidebar.', 'submitted', 'document', 1, wm);
  }
  const A = await proj('Smart Attendance System', 'AI', 'A classroom attendance system that uses face recognition from a single camera to mark attendance automatically. It reduces time lost on roll calls and prevents proxy attendance. The system stores records securely and gives teachers a weekly report.', nat, nat, 'proposed', [S['Ayesha Khan'], S['Hamza Ali']]);
  await sub(A, S['Ayesha Khan'], 'Proposal.pdf', 'Smart Attendance System - Proposal', 'Problem: manual roll calls waste about ten minutes per lecture and allow proxy attendance. Approach: a camera at the classroom door captures faces, a model matches them against enrolled students and attendance is stored in a database. Risks: lighting, privacy of face data and accuracy for similar faces. Evaluation: accuracy on a test group of thirty students.', 'submitted');
  const C = await proj('Campus Navigator', 'Mobile', 'A mobile app that guides new students around campus with indoor maps, room search and timetable-based directions.', imran, imran, 'in_progress', [S['Bilal Ahmed'], S['Maryam Iqbal'], S['Usman Tariq']],
    [['Literature review', '2026-11-10', 'pending'], ['Proposal submission', '2026-11-20', 'done'], ['Wireframes and prototype', '2026-12-10', 'in_progress'], ['Core modules', '2027-01-30', 'pending']]);
  await sub(C, S['Bilal Ahmed'], 'Proposal.pdf', 'Campus Navigator - Proposal', 'A mobile guide for new students with room search, indoor maps and timetable-based directions. Evaluation by timing how long first-year students take to find five rooms.', 'accepted');
  const L = await proj('Lab Inventory', 'Web', 'A web system that tracks equipment, borrowing and returns in the computer labs.', hina, hina, 'in_progress', [S['Sara Malik']],
    [['Proposal submission', '2026-11-20', 'done'], ['Wireframes and prototype', '2026-12-10', 'done'], ['Core modules', '2027-01-30', 'in_progress']]);
  await sub(L, S['Sara Malik'], 'Proposal.pdf', 'Lab Inventory - Proposal', 'Track lab equipment with QR labels, borrowing records and overdue alerts.', 'accepted');
  const T = await proj('Traffic Analyzer', 'AI', 'A tool that counts vehicles from recorded video and reports peak hours for a junction near campus.', null, imran, 'proposed', [S['Noor Fatima'], S['Ali Raza']]);
  await sub(T, S['Noor Fatima'], 'Proposal.pdf', 'Traffic Analyzer - Proposal', 'Count vehicles in recorded junction video using object detection, then chart the counts by hour. Dataset: two days of footage recorded with permission.', 'submitted');
  const P = await proj('Study Planner', 'Web', 'A planner that turns exam dates and topic lists into a weekly study schedule and sends reminders.', null, hina, 'proposed', [S['Hira Javed']]);
  await sub(P, S['Hira Javed'], 'Proposal.docx'.replace('.docx', '.pdf'), 'Study Planner - Proposal', 'Generate weekly study plans from exam dates. Reminders by email. Evaluation with ten classmates over two weeks.', 'submitted');
  for (const [uid, msg, link] of [[nat, 'Ayesha Khan submitted Proposal.pdf', '#/project/' + A], [nat, 'Zain ul Abideen submitted Wireframes.pdf', '#/project/' + zp], [zain, 'Dr. Natasha Nigar left feedback on your project', '#/myfyp']])
    if (uid && !(await db.query('SELECT 1 FROM notifications WHERE user_id=? AND message=?', [uid, msg]))[0].length) await db.query('INSERT INTO notifications (user_id,message,link) VALUES (?,?,?)', [uid, msg, link]);
  await db.query("INSERT INTO activity (text) SELECT 'Demo data loaded' WHERE NOT EXISTS (SELECT 1 FROM activity)");
  console.log('Demo data ready. Accounts use password: Password123');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
