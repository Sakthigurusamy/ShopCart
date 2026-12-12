// SQLite database using Node's built-in node:sqlite module (no native build needed).
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

// DATA_DIR lets a host point the database at a persistent volume (e.g. /data)
const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'shop.db'));
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  price REAL NOT NULL CHECK (price >= 0),
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  image_url TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL CHECK (qty > 0),
  PRIMARY KEY (user_id, product_id)
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  total REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'Placed' CHECK (status IN ('Placed','Shipped','Delivered','Cancelled')),
  address TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  name TEXT NOT NULL,
  price REAL NOT NULL,
  qty INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY,
  sess TEXT NOT NULL,
  expires INTEGER NOT NULL
);
`);

// Run fn inside a transaction; rolls back on any thrown error.
function transaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ---- Seed data (first run only) ----
// Admin account: ADMIN_EMAIL / ADMIN_PASSWORD settings, with local-only defaults.
// When ADMIN_PASSWORD is set, the admin's password is (re)set to it on every start,
// so changing the setting and restarting is how you change the admin password.
const adminEmail = (process.env.ADMIN_EMAIL || 'admin@shop.com').trim().toLowerCase();
const adminPassword = process.env.ADMIN_PASSWORD;
const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
if (!existingAdmin) {
  db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run('Store Admin', adminEmail, bcrypt.hashSync(adminPassword || 'admin123', 10), 'admin');
  console.log(`Created admin user: ${adminEmail}${adminPassword ? '' : ' / admin123 (local default)'}`);
} else if (adminPassword) {
  db.prepare("UPDATE users SET password_hash = ?, role = 'admin' WHERE id = ?")
    .run(bcrypt.hashSync(adminPassword, 10), existingAdmin.id);
}

const productCount = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
if (productCount === 0) {
  // Empty image URL = the frontend draws an emoji placeholder (admins can set a real image URL later)
  const img = () => '';
  const seed = [
    ['Wireless Bluetooth Headphones', 'Over-ear, 30h battery, active noise cancellation.', 'Electronics', 2499, 25, img('headphones')],
    ['Smartphone X12 (128 GB)', '6.5" AMOLED display, 50MP camera, 5000 mAh battery.', 'Electronics', 15999, 15, img('phone')],
    ['Smart Watch Pro', 'Heart-rate, SpO2, GPS and 7-day battery life.', 'Electronics', 3999, 30, img('watch')],
    ['Laptop Backpack', 'Water-resistant, fits 15.6" laptops, USB charging port.', 'Fashion', 899, 40, img('backpack')],
    ['Men\'s Cotton T-Shirt', 'Regular fit, 100% cotton, pack of 2.', 'Fashion', 599, 60, img('tshirt')],
    ['Running Shoes', 'Lightweight mesh upper with cushioned sole.', 'Fashion', 1799, 20, img('shoes')],
    ['Non-stick Cookware Set', '3-piece set: frying pan, kadai and saucepan.', 'Home', 1499, 18, img('cookware')],
    ['LED Desk Lamp', 'Touch control, 3 color modes, USB powered.', 'Home', 749, 35, img('lamp')],
    ['Cotton Bedsheet (Double)', 'Includes 2 pillow covers, 144 thread count.', 'Home', 999, 22, img('bedsheet')],
    ['The Pragmatic Programmer', 'Classic software engineering book, 20th anniversary edition.', 'Books', 650, 50, img('book1')],
    ['Atomic Habits', 'An easy & proven way to build good habits and break bad ones.', 'Books', 399, 70, img('book2')],
    ['Fiction Bestseller Box Set', 'Set of 4 bestselling paperback novels.', 'Books', 1199, 12, img('book3')],
  ];
  const insert = db.prepare('INSERT INTO products (name, description, category, price, stock, image_url) VALUES (?, ?, ?, ?, ?, ?)');
  transaction(() => seed.forEach((p) => insert.run(...p)));
  console.log(`Seeded ${seed.length} products`);
}

module.exports = { db, transaction, dataDir };
