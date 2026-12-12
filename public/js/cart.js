const root = document.getElementById('cart-root');

function render(cart) {
  if (cart.items.length === 0) {
    root.innerHTML = `<div class="card empty"><div class="big">🛒</div>
      <h2>Your cart is empty!</h2><p>Add items to it now.</p><a class="btn" href="/">Shop now</a></div>`;
    return;
  }
  root.innerHTML = `
    <div class="cart-layout">
      <section class="card">
        <h2>My Cart (${cart.count})</h2>
        ${cart.items.map((i) => `
          <div class="cart-item">
            ${thumbHtml(i)}
            <div>
              <div class="product-name">${escapeHtml(i.name)}</div>
              <div class="muted" style="font-size:.85rem">${escapeHtml(i.category)}</div>
              <div class="price" style="margin-top:.3rem">${money(i.price)}</div>
              ${i.qty > i.stock ? `<div class="stock-out">Only ${i.stock} in stock — reduce quantity</div>` : ''}
              <div class="qty">
                <button data-act="dec" data-id="${i.product_id}" ${i.qty <= 1 ? 'disabled' : ''} aria-label="Decrease quantity">−</button>
                <span>${i.qty}</span>
                <button data-act="inc" data-id="${i.product_id}" ${i.qty >= i.stock ? 'disabled' : ''} aria-label="Increase quantity">+</button>
              </div>
            </div>
            <div style="text-align:right">
              <div style="font-weight:700">${money(i.price * i.qty)}</div>
              <button class="btn btn-outline btn-sm" data-act="remove" data-id="${i.product_id}" style="margin-top:.6rem">Remove</button>
            </div>
          </div>`).join('')}
      </section>
      <aside class="card summary">
        <h3>Price details</h3>
        <div class="line"><span>Price (${cart.count} item${cart.count > 1 ? 's' : ''})</span><span>${money(cart.subtotal)}</span></div>
        <div class="line"><span>Delivery charges</span><span class="free">FREE</span></div>
        <div class="line total"><span>Total amount</span><span>${money(cart.subtotal)}</span></div>
        <a class="btn btn-accent btn-block" href="/checkout.html" style="margin-top:1rem">Place Order</a>
      </aside>
    </div>`;

  const byId = new Map(cart.items.map((i) => [i.product_id, i]));
  root.querySelectorAll('button[data-act]').forEach((b) => b.addEventListener('click', async () => {
    const id = Number(b.dataset.id);
    const item = byId.get(id);
    try {
      let updated;
      if (b.dataset.act === 'remove') {
        updated = await api(`/api/cart/${id}`, { method: 'DELETE' });
        toast('Item removed');
      } else {
        const qty = item.qty + (b.dataset.act === 'inc' ? 1 : -1);
        updated = await api(`/api/cart/${id}`, { method: 'PUT', body: { qty } });
      }
      render(updated);
      updateCartBadge();
    } catch (err) {
      toast(err.message, true);
    }
  }));
}

(async () => {
  if (!(await requireCustomer())) return;
  try {
    render(await api('/api/cart'));
  } catch (err) {
    toast(err.message, true);
  }
})();
