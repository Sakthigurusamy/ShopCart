const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../db');

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

function startSession(req, user, res) {
  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: 'Session error' });
    req.session.user = publicUser(user);
    res.json({ user: req.session.user });
  });
}

router.post('/register', async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!name) return res.status(400).json({ error: 'Name is required' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email (any dummy email works)' });
  if (password.length < 4) return res.status(400).json({ error: 'Password must be at least 4 characters' });
  if (await db.get('SELECT 1 FROM users WHERE email = ?', email)) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }
  const info = await db.run('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
    name, email, bcrypt.hashSync(password, 10));
  const user = await db.get('SELECT * FROM users WHERE id = ?', info.lastInsertRowid);
  startSession(req, user, res);
});

// Basic brute-force protection: max 10 failed logins per IP per 15 minutes
const FAIL_LIMIT = 10;
const FAIL_WINDOW = 15 * 60 * 1000;
const failures = new Map(); // ip -> { count, resetAt }

function tooManyFailures(ip) {
  const f = failures.get(ip);
  if (!f || f.resetAt < Date.now()) { failures.delete(ip); return false; }
  return f.count >= FAIL_LIMIT;
}
function recordFailure(ip) {
  const now = Date.now();
  const f = failures.get(ip);
  if (!f || f.resetAt < now) failures.set(ip, { count: 1, resetAt: now + FAIL_WINDOW });
  else f.count++;
  if (failures.size > 10000) { // keep memory bounded
    for (const [k, v] of failures) if (v.resetAt < now) failures.delete(k);
  }
}

function login(requiredRole) {
  return async (req, res) => {
    if (tooManyFailures(req.ip)) {
      return res.status(429).json({ error: 'Too many failed attempts. Please try again in 15 minutes.' });
    }
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const user = await db.get('SELECT * FROM users WHERE email = ?', email);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      recordFailure(req.ip);
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    failures.delete(req.ip);
    if (requiredRole && user.role !== requiredRole) {
      return res.status(403).json({ error: 'This account is not an admin account' });
    }
    startSession(req, user, res);
  };
}

router.post('/login', login(null));
router.post('/admin-login', login('admin'));

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json({ ok: true });
  });
});

router.get('/me', (req, res) => {
  res.json({ user: req.session.user || null });
});

module.exports = router;
