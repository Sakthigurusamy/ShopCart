const express = require('express');
const { db, transaction } = require('../db');
const { requireLogin, requireAdmin } = require('../middleware/auth');
const { getCart } = require('./cart');

const STATUSES = ['Placed', 'Shipped', 'Delivered', 'Cancelled'];
const PAYMENT_METHODS = ['Card', 'UPI', 'Cash on Delivery'];

function attachItems(orders) {
  const stmt = db.prepare('SELECT product_id, name, price, qty FROM order_items WHERE order_id = ?');
  return orders.map((o) => ({ ...o, items: stmt.all(o.id) }));
}

// ---------- Customer ----------
const customerRouter = express.Router();
customerRouter.use(requireLogin);

customerRouter.post('/', (req, res) => {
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
    const orderId = transaction(() => {
      const cart = getCart(userId);
      if (cart.items.length === 0) throw new Error('Your cart is empty');
      for (const item of cart.items) {
        if (item.qty > item.stock) throw new Error(`Only ${item.stock} of "${item.name}" left in stock`);
      }
      const info = db.prepare('INSERT INTO orders (user_id, total, address, payment_method) VALUES (?, ?, ?, ?)')
        .run(userId, cart.subtotal, JSON.stringify(address), paymentMethod);
      const id = Number(info.lastInsertRowid);
      const insItem = db.prepare('INSERT INTO order_items (order_id, product_id, name, price, qty) VALUES (?, ?, ?, ?, ?)');
      const decStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
      for (const item of cart.items) {
        insItem.run(id, item.product_id, item.name, item.price, item.qty);
        decStock.run(item.qty, item.product_id);
      }
      db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(userId);
      return id;
    });
    res.status(201).json({ orderId });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

customerRouter.get('/mine', (req, res) => {
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(req.session.user.id);
  res.json({ orders: attachItems(orders) });
});

// ---------- Admin ----------
const adminRouter = express.Router();
adminRouter.use(requireAdmin);

adminRouter.get('/orders', (req, res) => {
  const orders = db.prepare(`
    SELECT o.*, u.name AS customer_name, u.email AS customer_email
    FROM orders o JOIN users u ON u.id = o.user_id
    ORDER BY o.id DESC`).all();
  res.json({ orders: attachItems(orders), statuses: STATUSES });
});

adminRouter.put('/orders/:id/status', (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body.status || '');
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  try {
    transaction(() => {
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
      if (!order) throw Object.assign(new Error('Order not found'), { code: 404 });
      if (order.status === status) return;
      const items = db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(id);
      // Restock on cancel; take stock again if un-cancelled
      if (status === 'Cancelled') {
        const s = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
        items.forEach((i) => s.run(i.qty, i.product_id));
      } else if (order.status === 'Cancelled') {
        const s = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
        items.forEach((i) => {
          if (s.run(i.qty, i.product_id, i.qty).changes === 0) throw new Error('Not enough stock to re-open this order');
        });
      }
      db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(err.code === 404 ? 404 : 400).json({ error: err.message });
  }
});

adminRouter.get('/stats', (req, res) => {
  const NOT_CANCELLED = "o.status != 'Cancelled'";
  const totals = db.prepare(`
    SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue
    FROM orders o WHERE ${NOT_CANCELLED}`).get();
  const itemsSold = db.prepare(`
    SELECT COALESCE(SUM(oi.qty), 0) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE ${NOT_CANCELLED}`).get().n;
  const customers = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'customer'").get().n;
  const cancelled = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'Cancelled'").get().n;

  // Revenue per day for the last 14 days (fill missing days with 0)
  const rows = db.prepare(`
    SELECT date(o.created_at, 'localtime') AS day, SUM(o.total) AS revenue, COUNT(*) AS orders
    FROM orders o WHERE ${NOT_CANCELLED} AND date(o.created_at, 'localtime') >= date('now', 'localtime', '-13 days')
    GROUP BY day`).all();
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const daily = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = byDay.get(key);
    daily.push({ day: key, revenue: r ? r.revenue : 0, orders: r ? r.orders : 0 });
  }

  const topProducts = db.prepare(`
    SELECT oi.product_id, oi.name, SUM(oi.qty) AS qty, SUM(oi.qty * oi.price) AS revenue
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE ${NOT_CANCELLED}
    GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 5`).all();

  res.json({
    revenue: Math.round(totals.revenue * 100) / 100,
    orders: totals.orders,
    itemsSold,
    customers,
    cancelled,
    daily,
    topProducts,
  });
});

module.exports = { customerRouter, adminRouter };
