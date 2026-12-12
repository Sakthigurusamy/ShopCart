// The Express app. Started by server.js locally; on Vercel this file is the entry point
// (Vercel finds app.js automatically and serves public/ from its CDN).
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');

const { db, ready } = require('./db');
const DbSessionStore = require('./session-store');
const authRoutes = require('./routes/auth');
const products = require('./routes/products');
const cart = require('./routes/cart');
const orders = require('./routes/orders');

const isProduction = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;

// Cookie-signing secret: SESSION_SECRET setting, otherwise one generated once and kept in the database
async function loadSessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const row = await db.get("SELECT value FROM settings WHERE key = 'session_secret'");
  if (row) return row.value;
  await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES ('session_secret', ?)", crypto.randomBytes(32).toString('hex'));
  return (await db.get("SELECT value FROM settings WHERE key = 'session_secret'")).value;
}

let sessionMiddleware = null;
async function getSessionMiddleware() {
  if (!sessionMiddleware) {
    sessionMiddleware = session({
      store: new DbSessionStore(),
      secret: await loadSessionSecret(),
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: 'auto', // HTTPS-only cookie when the site is served over HTTPS
        maxAge: 1000 * 60 * 60 * 24,
      },
    });
  }
  return sessionMiddleware;
}

const app = express();

// Hosts (Vercel, Railway, nginx…) put a proxy in front of the app; trust it so
// secure cookies work over HTTPS and req.ip is the visitor's address.
app.set('trust proxy', 1);
app.disable('x-powered-by');

// On a public server, refuse to run with the well-known default admin password.
app.use((req, res, next) => {
  if (isProduction && !process.env.ADMIN_PASSWORD) {
    return res.status(500).json({ error: 'Server not configured: set the ADMIN_PASSWORD environment variable.' });
  }
  next();
});

app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => { req.body = req.body || {}; next(); });

// Make sure tables/seed data exist, then attach the session
app.use('/api', async (req, res, next) => {
  await ready();
  (await getSessionMiddleware())(req, res, next);
});

app.use('/api/auth', authRoutes);
app.use('/api/products', products.publicRouter);
app.use('/api/cart', cart.router);
app.use('/api/orders', orders.customerRouter);
app.use('/api/admin/products', products.adminRouter);
app.use('/api/admin', orders.adminRouter);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Locally Express serves the pages; on Vercel they are served directly from public/
app.use(express.static(path.join(__dirname, 'public')));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

module.exports = app;
