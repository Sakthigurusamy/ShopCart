(async () => {
  if (!(await requireCustomer())) return;

  const placed = new URLSearchParams(location.search).get('placed');
  if (placed) {
    document.getElementById('placed').innerHTML = `<div class="success-box">
      <strong>✅ Order #${escapeHtml(placed)} placed successfully!</strong> Thank you for shopping with ShopKart.</div>`;
  }

  const { orders } = await api('/api/orders/mine');
  const el = document.getElementById('orders');
  if (orders.length === 0) {
    el.innerHTML = `<div class="card empty"><div class="big">📦</div>You haven't placed any orders yet.
      <p><a class="btn" href="/">Start shopping</a></p></div>`;
    return;
  }
  el.innerHTML = orders.map((o) => {
    const addr = JSON.parse(o.address);
    return `<div class="card order">
      <div class="order-head">
        <div><strong>Order #${o.id}</strong> <span class="muted">· ${formatDate(o.created_at)}</span></div>
        <span class="status status-${o.status}">${o.status}</span>
      </div>
      <table>
        <tbody>
          ${o.items.map((i) => `<tr><td>${escapeHtml(i.name)}</td><td class="num">${money(i.price)} × ${i.qty}</td>
            <td class="num">${money(i.price * i.qty)}</td></tr>`).join('')}
        </tbody>
      </table>
      <div class="row" style="justify-content:space-between;margin-top:.7rem">
        <div class="muted" style="font-size:.85rem">Deliver to: ${escapeHtml(addr.fullName)}, ${escapeHtml(addr.line1)},
          ${escapeHtml(addr.city)} – ${escapeHtml(addr.pincode)} · Paid via ${escapeHtml(o.payment_method)}</div>
        <div><strong>Total: ${money(o.total)}</strong></div>
      </div>
    </div>`;
  }).join('');
})();
