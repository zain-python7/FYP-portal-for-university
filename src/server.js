require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');

const app = express();
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-only-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 4 },
}));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/projects', require('./routes/projects'));
app.use('/api/users', require('./routes/users'));
app.use('/api', require('./routes/data'));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/', (req, res) => req.session.user ? res.redirect('/dashboard.html') : res.sendFile(path.join(__dirname, '..', 'public', 'landing.html')));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', '404.html')));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`FYP Portal running at http://localhost:${port}`));
