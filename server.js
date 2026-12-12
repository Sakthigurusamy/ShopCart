const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');

const isProduction = process.env.NODE_ENV === 'production';

// On a public server, refuse to start with the well-known default admin password.
if (isProduction && !process.env.ADMIN_PASSWORD) {
  console.error('ADMIN_PASSWORD must be set when NODE_ENV=production. Set it in your host\'s environment variables.');
  process.exit(1);
}

const { dataDir } = require('./db'); // create tables + seed data on startup
const SqliteStore = require('./session-store');

const authRoutes = require('./routes/auth');
const products = require('./routes/products');
const cart = require('./routes/cart');
const orders = require('./routes/orders');

// Cookie-signing secret: SESSION_SECRET setting, otherwise one generated once and kept in the data folder
function loadSessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(dataDir, 'session-secret');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    const secret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
}

const app = express();
const PORT = process.env.PORT || 3000;

// Hosts (Railway, Render, Fly, nginx) put a proxy in front of the app; trust it so
// secure cookies work over HTTPS and req.ip is the visitor's address.
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(express.json({ limit: '100kb' }));
app.use(session({
  store: new SqliteStore(),
  secret: loadSessionSecret(),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: 'auto', // HTTPS-only cookie when the site is served over HTTPS
    maxAge: 1000 * 60 * 60 * 24,
  },
}));

app.use('/api/auth', authRoutes);
app.use('/api/products', products.publicRouter);
app.use('/api/cart', cart.router);
app.use('/api/orders', orders.customerRouter);
app.use('/api/admin/products', products.adminRouter);
app.use('/api/admin', orders.adminRouter);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.use(express.static(path.join(__dirname, 'public')));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

app.listen(PORT, () => {
  console.log(`ShopKart running at http://localhost:${PORT} (data folder: ${dataDir})`);
  console.log(`Admin panel:       http://localhost:${PORT}/admin/login.html`);
});
