const express = require('express');
const { db } = require('../db');
const { requireLogin } = require('../middleware/auth');

const router = express.Router();
router.use(requireLogin);

// `conn` is db or a transaction, so checkout can read the cart inside its transaction
async function getCart(userId, conn = db) {
  const items = await conn.all(`
    SELECT c.product_id, c.qty, p.name, p.price, p.stock, p.image_url, p.category
    FROM cart_items c JOIN products p ON p.id = c.product_id
    WHERE c.user_id = ? AND p.active = 1
    ORDER BY p.name`, userId);
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
  const count = items.reduce((s, i) => s + i.qty, 0);
  return { items, subtotal: Math.round(subtotal * 100) / 100, count };
}

function loadProduct(id) {
  return db.get('SELECT * FROM products WHERE id = ? AND active = 1', id);
}

router.get('/', async (req, res) => res.json(await getCart(req.session.user.id)));

// Add to cart (increments existing qty)
router.post('/', async (req, res) => {
  const userId = req.session.user.id;
  const productId = Number(req.body.productId);
  const qty = Math.max(1, parseInt(req.body.qty, 10) || 1);
  const product = await loadProduct(productId);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  const existing = await db.get('SELECT qty FROM cart_items WHERE user_id = ? AND product_id = ?', userId, productId);
  const newQty = (existing ? existing.qty : 0) + qty;
  if (newQty > product.stock) {
    return res.status(400).json({ error: product.stock === 0 ? 'Out of stock' : `Only ${product.stock} in stock` });
  }
  await db.run(`INSERT INTO cart_items (user_id, product_id, qty) VALUES (?, ?, ?)
                ON CONFLICT(user_id, product_id) DO UPDATE SET qty = excluded.qty`, userId, productId, newQty);
  res.json(await getCart(userId));
});

// Set exact qty
router.put('/:productId', async (req, res) => {
  const userId = req.session.user.id;
  const productId = Number(req.params.productId);
  const qty = parseInt(req.body.qty, 10);
  const product = await loadProduct(productId);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  if (!Number.isInteger(qty) || qty < 1) return res.status(400).json({ error: 'Quantity must be at least 1' });
  const existing = await db.get('SELECT qty FROM cart_items WHERE user_id = ? AND product_id = ?', userId, productId);
  if (!existing) return res.status(404).json({ error: 'Item is not in your cart' });
  // Always allow lowering the quantity; only block increases past stock
  if (qty > existing.qty && qty > product.stock) return res.status(400).json({ error: `Only ${product.stock} in stock` });
  await db.run('UPDATE cart_items SET qty = ? WHERE user_id = ? AND product_id = ?', qty, userId, productId);
  res.json(await getCart(userId));
});

router.delete('/:productId', async (req, res) => {
  const userId = req.session.user.id;
  await db.run('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?', userId, Number(req.params.productId));
  res.json(await getCart(userId));
});

module.exports = { router, getCart };
