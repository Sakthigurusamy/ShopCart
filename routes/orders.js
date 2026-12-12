const express = require('express');
const { db, transaction } = require('../db');
const { requireLogin, requireAdmin } = require('../middleware/auth');
const { getCart } = require('./cart');

const STATUSES = ['Placed', 'Shipped', 'Delivered', 'Cancelled'];
const PAYMENT_METHODS = ['Card', 'UPI', 'Cash on Delivery'];

// Fetch all items for a list of orders in one query
async function attachItems(orders) {
  if (orders.length === 0) return [];
  const ids = orders.map((o) => o.id);
  const items = await db.all(
    `SELECT order_id, product_id, name, price, qty FROM order_items WHERE order_id IN (${ids.map(() => '?').join(',')})`, ...ids);
  const byOrder = new Map(ids.map((id) => [id, []]));
  for (const { order_id, ...item } of items) byOrder.get(order_id).push(item);
  return orders.map((o) => ({ ...o, items: byOrder.get(o.id) }));
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- Customer ----------
const customerRouter = express.Router();
customerRouter.use(requireLogin);

customerRouter.post('/', async (req, res) => {
  const userId = req.session.user.id;
  const a = req.body.address || {};
  const address = {
    fullName: String(a.fullName || '').trim(),
    phone: String(a.phone || '').trim(),
    line1: String(a.line1 || '').trim(),
    city: String(a.city || '').trim(),
    pincode: String(a.pincode || '').trim(),
  };
  const paymentMethod = String(req.body.paymentMethod || '');
  if (!address.fullName || !address.line1 || !address.city || !address.pincode) {
    return res.status(400).json({ error: 'Please fill in name, address, city and pincode' });
  }
  if (!PAYMENT_METHODS.includes(paymentMethod)) {
    return res.status(400).json({ error: 'Choose a payment method' });
  }

  try {
    const orderId = await transaction(async (tx) => {
      const cart = await getCart(userId, tx);
      if (cart.items.length === 0) throw new HttpError(400, 'Your cart is empty');
      for (const item of cart.items) {
        if (item.qty > item.stock) throw new HttpError(400, `Only ${item.stock} of "${item.name}" left in stock`);
      }
      const info = await tx.run('INSERT INTO orders (user_id, total, address, payment_method) VALUES (?, ?, ?, ?)',
        userId, cart.subtotal, JSON.stringify(address), paymentMethod);
      const id = info.lastInsertRowid;
      for (const item of cart.items) {
        await tx.run('INSERT INTO order_items (order_id, product_id, name, price, qty) VALUES (?, ?, ?, ?, ?)',
          id, item.product_id, item.name, item.price, item.qty);
        await tx.run('UPDATE products SET stock = stock - ? WHERE id = ?', item.qty, item.product_id);
      }
      await tx.run('DELETE FROM cart_items WHERE user_id = ?', userId);
      return id;
    });
    res.status(201).json({ orderId });
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

customerRouter.get('/mine', async (req, res) => {
  const orders = await db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC', req.session.user.id);
  res.json({ orders: await attachItems(orders) });
});

// ---------- Admin ----------
const adminRouter = express.Router();
adminRouter.use(requireAdmin);

adminRouter.get('/orders', async (req, res) => {
  const orders = await db.all(`
    SELECT o.*, u.name AS customer_name, u.email AS customer_email
    FROM orders o JOIN users u ON u.id = o.user_id
    ORDER BY o.id DESC`);
  res.json({ orders: await attachItems(orders), statuses: STATUSES });
});

adminRouter.put('/orders/:id/status', async (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body.status || '');
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  try {
    await transaction(async (tx) => {
      const order = await tx.get('SELECT * FROM orders WHERE id = ?', id);
      if (!order) throw new HttpError(404, 'Order not found');
      if (order.status === status) return;
      const items = await tx.all('SELECT product_id, qty FROM order_items WHERE order_id = ?', id);
      // Restock on cancel; take stock again if un-cancelled
      if (status === 'Cancelled') {
        for (const i of items) await tx.run('UPDATE products SET stock = stock + ? WHERE id = ?', i.qty, i.product_id);
      } else if (order.status === 'Cancelled') {
        for (const i of items) {
          const r = await tx.run('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?', i.qty, i.product_id, i.qty);
          if (r.changes === 0) throw new HttpError(400, 'Not enough stock to re-open this order');
        }
      }
      await tx.run('UPDATE orders SET status = ? WHERE id = ?', status, id);
    });
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

adminRouter.get('/stats', async (req, res) => {
  const NOT_CANCELLED = "o.status != 'Cancelled'";
  // The browser sends its UTC offset so "per day" matches the admin's local days
  const tzOffsetMin = Math.max(-840, Math.min(840, parseInt(req.query.tz, 10) || 0));
  const shift = `${-tzOffsetMin} minutes`;

  const [totals, sold, customers, cancelled, rows, topProducts] = await Promise.all([
    db.get(`SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue FROM orders o WHERE ${NOT_CANCELLED}`),
    db.get(`SELECT COALESCE(SUM(oi.qty), 0) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${NOT_CANCELLED}`),
    db.get("SELECT COUNT(*) AS n FROM users WHERE role = 'customer'"),
    db.get("SELECT COUNT(*) AS n FROM orders WHERE status = 'Cancelled'"),
    db.all(`
      SELECT date(o.created_at, ?) AS day, SUM(o.total) AS revenue, COUNT(*) AS orders
      FROM orders o WHERE ${NOT_CANCELLED} AND date(o.created_at, ?) >= date('now', ?, '-13 days')
      GROUP BY day`, shift, shift, shift),
    db.all(`
      SELECT oi.product_id, oi.name, SUM(oi.qty) AS qty, SUM(oi.qty * oi.price) AS revenue
      FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE ${NOT_CANCELLED}
      GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 5`),
  ]);

  // Last 14 local days, filling missing days with 0
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const daily = [];
  const localNow = new Date(Date.now() - tzOffsetMin * 60000);
  for (let i = 13; i >= 0; i--) {
    const d = new Date(localNow);
    d.setUTCDate(d.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    const r = byDay.get(key);
    daily.push({ day: key, revenue: r ? r.revenue : 0, orders: r ? r.orders : 0 });
  }

  res.json({
    revenue: Math.round(totals.revenue * 100) / 100,
    orders: totals.orders,
    itemsSold: sold.n,
    customers: customers.n,
    cancelled: cancelled.n,
    daily,
    topProducts,
  });
});

module.exports = { customerRouter, adminRouter };
