# FYP Management Portal

A user-centred web application for managing Final Year Projects (FYPs). Students register projects and submit documents, supervisors review proposals and give feedback, and the FYP office manages users, deadlines and supervisor assignment, all in one place.

Built as an HCI project for the Department of Computer Science, Rachna College of Engineering and Technology (a constituent college of UET Lahore).

---

## Features

### Students
- Register a project with group members (by roll number) and a preferred supervisor
- Upload a proposal and other documents (PDF or DOCX) with automatic version numbers
- Track milestones with a progress bar and a deadline calendar
- Read supervisor feedback, each with a clear next step
- Get notifications and manage profile and password

### Supervisors
- Review queue for proposals and documents
- Open a project to read the abstract and preview the PDF in the browser
- Approve, request changes or reject a proposal (comment required for changes or rejection)
- Accept documents or mark them as needing revision
- Update milestones and give feedback

### Admin (FYP office)
- Add and edit students and supervisors, disable accounts, reset passwords
- Assign supervisors with a capacity check and see each student's preferred supervisor
- Create, edit and delete deadlines (added to every active project, students are notified)
- View all projects and submissions, activity log, and system settings (group size, file size, allowed file types)

### Everyone
- Role-based dashboards and menus
- Notifications with an unread indicator
- Search across projects, documents and people (scoped to what the user may see)
- Help form that reaches the admin

### Accessibility
An **Accessibility** button in the navbar of every page drops down a toolbar with:
text size (up to 150%), high contrast, grayscale, highlight links, readable font, text spacing, stop animations, large cursor, and read page aloud. Settings are saved in the browser. The site also has a "Skip to main content" link, visible keyboard focus, labelled form fields and status text next to colours.

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, vanilla JavaScript (hash-routed single page app) |
| Backend | Node.js, Express |
| Database | MySQL (MariaDB via XAMPP also works) |
| Auth | express-session, bcrypt, express-rate-limit |
| File upload | multer |

---

## Getting started

### Prerequisites
- [Node.js](https://nodejs.org) 18 or newer
- MySQL, for example through [XAMPP](https://www.apachefriends.org) (start **MySQL** and **Apache** in the control panel)

### Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Create the environment file**
   ```bash
   copy .env.example .env      # Windows
   cp .env.example .env        # macOS / Linux
   ```
   Open `.env` and set your MySQL password (leave `DB_PASSWORD` empty for a default XAMPP install) and a long random `SESSION_SECRET`.

3. **Create the database tables**
   Open http://localhost/phpmyadmin, choose **Import**, select `database/schema.sql` and run it.
   (Or from a terminal that supports it: `mysql -u root -p < database/schema.sql`. This does not work in Windows PowerShell, use phpMyAdmin instead.)

4. **Load the starter data and upgrade the schema**
   ```bash
   npm run db:seed
   npm run db:migrate
   npm run db:demo
   ```
   - `db:seed` creates the base accounts
   - `db:migrate` adds the newer columns and tables (safe to run more than once)
   - `db:demo` adds demo projects with sample PDFs (safe to run more than once)

5. **Start the app**
   ```bash
   npm run dev
   ```
   Open http://localhost:3000

### Demo accounts

All demo accounts use the password **`Password123`**. They are for testing only. Change or remove them before using the system for real.

| Role | Email |
|---|---|
| Admin | admin@rcet.edu.pk |
| Supervisor | natasha@rcet.edu.pk, imran@rcet.edu.pk, hina@rcet.edu.pk |
| Student (has a project) | zain@rcet.edu.pk |
| Student (proposal waiting for review) | ayesha.khan@rcet.edu.pk |
| Student (no project yet) | student@rcet.edu.pk |

Tip: use a normal window for one role and a private/incognito window for another to see two roles at the same time.

---

## npm scripts

| Script | What it does |
|---|---|
| `npm start` | Start the server |
| `npm run dev` | Start the server and restart on file changes |
| `npm run db:seed` | Create the base accounts and the first sample project |
| `npm run db:migrate` | Upgrade the database to the latest structure |
| `npm run db:demo` | Add demo projects, files, deadlines and notifications |

---

## Project structure

```
fyp-portal/
  database/
    schema.sql          Original tables
    migrate.js          Adds newer columns and tables
    seed.js             Base accounts
    seed_demo.js        Demo projects and sample PDFs
  src/
    server.js           Express app and routing
    db.js               MySQL connection pool
    util.js             Shared helpers (access checks, notifications)
    middleware/auth.js  Login and role checks
    routes/
      auth.js           Login, logout, profile, password
      projects.js       Register, upload, decision, feedback, assign
      users.js          Admin user management
      data.js           Submissions, milestones, deadlines, notifications,
                        search, overview, settings, files
  public/
    landing.html  login.html  forgot.html  404.html
    dashboard.html      The app shell
    css/style.css       Design system
    js/ui.js            Components, forms, modal, icons
    js/pages.js         All role pages and form handlers
    js/app.js           Layout, router and events
    js/a11y.js          Accessibility toolbar
  uploads/              Uploaded files (created automatically, not in Git)
  .env.example
  package.json
```

---

## API overview

All routes are under `/api` and need a signed-in session unless noted.

| Area | Routes |
|---|---|
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET/PUT /auth/me`, `POST /auth/password` |
| Projects | `GET /projects`, `GET /projects/mine`, `GET /projects/:id`, `POST /projects`, `PUT /projects/:id` |
| Project actions | `POST /projects/:id/submissions`, `/decision`, `/feedback`, `/assign` |
| Users (admin) | `GET /users?role=`, `POST /users`, `PUT /users/:id`, `POST /users/:id/reset` |
| Documents | `GET /submissions`, `PATCH /submissions/:id`, `GET /files/:id` |
| Milestones and deadlines | `GET /milestones`, `PATCH /milestones/:id`, `GET/POST/PUT/DELETE /deadlines` |
| Other | `GET /notifications`, `GET /search`, `GET /overview`, `GET /activity`, `GET/PUT /settings`, `POST /help` |

---

## Security notes

- Passwords are hashed with bcrypt
- Sessions use HTTP-only cookies; login attempts are rate limited (10 per 15 minutes)
- Every project, file and list is checked against the signed-in user's role and ownership
- Uploaded files are not served statically; each download is permission-checked
- SQL uses parameterised queries, and page output is HTML-escaped
- The login page gives the same message for a wrong email or wrong password

---

## Design

The interface follows the Figma design approved by the supervisor (indigo and violet scheme, role-based dashboards, an accessibility toolbar in the navbar). The design screens and a clickable prototype are in the `design/` folder if included in this repository.

HCI principles applied: visibility of system status, consistency, error prevention, recognition over recall, and clear feedback.

---

## Known limitations

- Password reset goes through the FYP office (no email sending yet)
- Sessions are kept in server memory, so users must sign in again after a server restart
- Group members cannot be changed after a project is registered
- Only PDF files can be previewed in the browser; DOCX files are downloaded

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `Cannot find module 'multer'` (or any module) | Run `npm install` in the folder that contains `package.json` |
| `ECONNREFUSED` or cannot connect to MySQL | Start **MySQL** in the XAMPP control panel |
| `Access denied for user` | The password in `.env` does not match your MySQL password |
| `Port 3000 already in use` | Close the old server window, or change `PORT` in `.env` |
| Page looks old or unstyled | Hard refresh with `Ctrl + F5` |
| "Email or password is incorrect" for demo accounts | Run `npm run db:seed` and `npm run db:demo`, and check MySQL is running |

---

## About

Built as a university HCI course project.
