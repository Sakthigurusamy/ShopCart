const express = require('express');
const { db } = require('../db');
const { requireAdmin } = require('../middleware/auth');

// Public product routes
const publicRouter = express.Router();

publicRouter.get('/', async (req, res) => {
  const search = String(req.query.search || '').trim();
  const category = String(req.query.category || '').trim();
  let sql = 'SELECT * FROM products WHERE active = 1';
  const params = [];
  if (search) {
    sql += ' AND (name LIKE ? OR description LIKE ?)';
    params.push(`%${search}%`, `%${search}%`);
  }
  if (category) {
    sql += ' AND category = ?';
    params.push(category);
  }
  sql += ' ORDER BY id DESC';
  const [products, cats] = await Promise.all([
    db.all(sql, ...params),
    db.all('SELECT DISTINCT category FROM products WHERE active = 1 ORDER BY category'),
  ]);
  res.json({ products, categories: cats.map((r) => r.category) });
});

publicRouter.get('/:id', async (req, res) => {
  const p = await db.get('SELECT * FROM products WHERE id = ? AND active = 1', Number(req.params.id));
  if (!p) return res.status(404).json({ error: 'Product not found' });
  res.json({ product: p });
});

// Admin product routes
const adminRouter = express.Router();
adminRouter.use(requireAdmin);

function parseProduct(body) {
  const p = {
    name: String(body.name || '').trim(),
    description: String(body.description || '').trim(),
    category: String(body.category || '').trim() || 'General',
    price: Number(body.price),
    stock: Number(body.stock),
    image_url: String(body.image_url || '').trim(),
  };
  if (!p.name) return { error: 'Product name is required' };
  if (!Number.isFinite(p.price) || p.price < 0) return { error: 'Price must be a number ≥ 0' };
  if (!Number.isInteger(p.stock) || p.stock < 0) return { error: 'Stock must be a whole number ≥ 0' };
  p.price = Math.round(p.price * 100) / 100;
  return { product: p };
}

adminRouter.get('/', async (req, res) => {
  const products = await db.all(`
    SELECT p.*, COALESCE(SUM(CASE WHEN o.status != 'Cancelled' THEN oi.qty END), 0) AS sold
    FROM products p
    LEFT JOIN order_items oi ON oi.product_id = p.id
    LEFT JOIN orders o ON o.id = oi.order_id
    WHERE p.active = 1
    GROUP BY p.id ORDER BY p.id DESC`);
  res.json({ products });
});

adminRouter.post('/', async (req, res) => {
  const { product: p, error } = parseProduct(req.body);
  if (error) return res.status(400).json({ error });
  const info = await db.run('INSERT INTO products (name, description, category, price, stock, image_url) VALUES (?, ?, ?, ?, ?, ?)',
    p.name, p.description, p.category, p.price, p.stock, p.image_url);
  res.status(201).json({ product: await db.get('SELECT * FROM products WHERE id = ?', info.lastInsertRowid) });
});

adminRouter.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { product: p, error } = parseProduct(req.body);
  if (error) return res.status(400).json({ error });
  const info = await db.run('UPDATE products SET name=?, description=?, category=?, price=?, stock=?, image_url=? WHERE id=? AND active=1',
    p.name, p.description, p.category, p.price, p.stock, p.image_url, id);
  if (info.changes === 0) return res.status(404).json({ error: 'Product not found' });
  res.json({ product: await db.get('SELECT * FROM products WHERE id = ?', id) });
});

// Soft delete so past orders still reference the product
adminRouter.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const info = await db.run('UPDATE products SET active = 0 WHERE id = ? AND active = 1', id);
  if (info.changes === 0) return res.status(404).json({ error: 'Product not found' });
  await db.run('DELETE FROM cart_items WHERE product_id = ?', id);
  res.json({ ok: true });
});

module.exports = { publicRouter, adminRouter };
