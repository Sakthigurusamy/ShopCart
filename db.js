// Database access through libSQL:
//  - locally: a SQLite file in DATA_DIR (default ./data/shop.db)
//  - on Vercel / any serverless host: a hosted Turso database (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN)
// Both speak the same SQLite SQL, so the rest of the app doesn't care which one is used.
const fs = require('fs');
const path = require('path');
const { createClient } = require('@libsql/client');
const bcrypt = require('bcryptjs');

const remoteUrl = process.env.TURSO_DATABASE_URL;
const onVercel = !!process.env.VERCEL;

if (onVercel && !remoteUrl) {
  // Vercel's disk is wiped between requests, so a local file would lose all data.
  throw new Error('TURSO_DATABASE_URL is not set. Add your Turso database URL and token in Vercel → Settings → Environment Variables.');
}

let dataDir = null;
let url = remoteUrl;
if (!remoteUrl) {
  dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
  fs.mkdirSync(dataDir, { recursive: true });
  url = 'file:' + path.join(dataDir, 'shop.db');
}

const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });

// ---- Small helpers over the libSQL client ----
function toObjects(rs) {
  return rs.rows.map((row) => Object.fromEntries(rs.columns.map((col, i) => [col, row[i]])));
}

// Builds { all, get, run } on top of any "execute" function (client or transaction)
function makeApi(execute) {
  const exec = (sql, args) => execute({ sql, args: args.map((a) => (a === undefined ? null : a)) });
  return {
    all: async (sql, ...args) => toObjects(await exec(sql, args)),
    get: async (sql, ...args) => toObjects(await exec(sql, args))[0],
    run: async (sql, ...args) => {
      const rs = await exec(sql, args);
      return { changes: rs.rowsAffected, lastInsertRowid: rs.lastInsertRowid == null ? undefined : Number(rs.lastInsertRowid) };
    },
  };
}

const db = makeApi((stmt) => client.execute(stmt));

// Run fn(tx) inside a write transaction; rolls back on any thrown error.
async function transaction(fn) {
  const tx = await client.transaction('write');
  try {
    const result = await fn(makeApi((stmt) => tx.execute(stmt)));
    await tx.commit();
    return result;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  } finally {
    tx.close();
  }
}

// ---- Schema + seed data ----
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'General',
    price REAL NOT NULL CHECK (price >= 0),
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    image_url TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS cart_items (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    qty INTEGER NOT NULL CHECK (qty > 0),
    PRIMARY KEY (user_id, product_id)
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    total REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'Placed' CHECK (status IN ('Placed','Shipped','Delivered','Cancelled')),
    address TEXT NOT NULL,
    payment_method TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS order_items (
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    name TEXT NOT NULL,
    price REAL NOT NULL,
    qty INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    sess TEXT NOT NULL,
    expires INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
];

const SEED_PRODUCTS = [
  ['Wireless Bluetooth Headphones', 'Over-ear, 30h battery, active noise cancellation.', 'Electronics', 2499, 25],
  ['Smartphone X12 (128 GB)', '6.5" AMOLED display, 50MP camera, 5000 mAh battery.', 'Electronics', 15999, 15],
  ['Smart Watch Pro', 'Heart-rate, SpO2, GPS and 7-day battery life.', 'Electronics', 3999, 30],
  ['Laptop Backpack', 'Water-resistant, fits 15.6" laptops, USB charging port.', 'Fashion', 899, 40],
  ["Men's Cotton T-Shirt", 'Regular fit, 100% cotton, pack of 2.', 'Fashion', 599, 60],
  ['Running Shoes', 'Lightweight mesh upper with cushioned sole.', 'Fashion', 1799, 20],
  ['Non-stick Cookware Set', '3-piece set: frying pan, kadai and saucepan.', 'Home', 1499, 18],
  ['LED Desk Lamp', 'Touch control, 3 color modes, USB powered.', 'Home', 749, 35],
  ['Cotton Bedsheet (Double)', 'Includes 2 pillow covers, 144 thread count.', 'Home', 999, 22],
  ['The Pragmatic Programmer', 'Classic software engineering book, 20th anniversary edition.', 'Books', 650, 50],
  ['Atomic Habits', 'An easy & proven way to build good habits and break bad ones.', 'Books', 399, 70],
  ['Fiction Bestseller Box Set', 'Set of 4 bestselling paperback novels.', 'Books', 1199, 12],
];

async function init() {
  await client.batch(SCHEMA, 'write');

  // Admin account: ADMIN_EMAIL / ADMIN_PASSWORD settings, with local-only defaults.
  // When ADMIN_PASSWORD is set, the admin's password is updated to it on start,
  // so changing the setting (and redeploying/restarting) changes the admin password.
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@shop.com').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD;
  const admin = await db.get('SELECT id, password_hash FROM users WHERE email = ?', adminEmail);
  if (!admin) {
    await db.run('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      'Store Admin', adminEmail, bcrypt.hashSync(adminPassword || 'admin123', 10), 'admin');
    console.log(`Created admin user: ${adminEmail}${adminPassword ? '' : ' / admin123 (local default)'}`);
  } else if (adminPassword && !bcrypt.compareSync(adminPassword, admin.password_hash)) {
    await db.run("UPDATE users SET password_hash = ?, role = 'admin' WHERE id = ?", bcrypt.hashSync(adminPassword, 10), admin.id);
  }

  const { c } = await db.get('SELECT COUNT(*) AS c FROM products');
  if (c === 0) {
    // Empty image URL = the frontend draws an emoji placeholder (admins can set a real image URL later)
    await client.batch(SEED_PRODUCTS.map((p) => ({
      sql: 'INSERT INTO products (name, description, category, price, stock, image_url) VALUES (?, ?, ?, ?, ?, ?)',
      args: [...p, ''],
    })), 'write');
    console.log(`Seeded ${SEED_PRODUCTS.length} products`);
  }
}

// Initialise once per server instance; retry on the next request if it failed.
let readyPromise = null;
function ready() {
  if (!readyPromise) {
    readyPromise = init().catch((err) => { readyPromise = null; throw err; });
  }
  return readyPromise;
}

module.exports = { db, transaction, ready, dataDir, isRemote: !!remoteUrl };
