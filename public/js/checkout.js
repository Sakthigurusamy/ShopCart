(async () => {
  const user = await requireCustomer();
  if (!user) return;

  const cart = await api('/api/cart');
  if (cart.items.length === 0) { location.href = '/cart.html'; return; }

  document.getElementById('summary-lines').innerHTML = cart.items.map((i) =>
    `<div class="line"><span>${escapeHtml(i.name)} × ${i.qty}</span><span>${money(i.price * i.qty)}</span></div>`).join('');
  document.getElementById('total').textContent = money(cart.subtotal);

  const form = document.getElementById('checkout-form');
  form.fullName.value = user.name;

  document.getElementById('fill-demo').addEventListener('click', () => {
    form.fullName.value = user.name;
    form.phone.value = '9876543210';
    form.line1.value = '221B, MG Road, Indiranagar';
    form.city.value = 'Bengaluru';
    form.pincode.value = '560038';
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('error');
    errorEl.textContent = '';
    const fd = new FormData(form);
    const body = {
      address: {
        fullName: fd.get('fullName'), phone: fd.get('phone'), line1: fd.get('line1'),
        city: fd.get('city'), pincode: fd.get('pincode'),
      },
      paymentMethod: fd.get('paymentMethod'),
    };
    const btn = document.getElementById('place-btn');
    btn.disabled = true;
    btn.textContent = 'Placing order…';
    try {
      const { orderId } = await api('/api/orders', { method: 'POST', body });
      location.href = `/orders.html?placed=${orderId}`;
    } catch (err) {
      errorEl.textContent = err.message;
      btn.disabled = false;
      btn.textContent = 'Confirm Order';
    }
  });
})();
