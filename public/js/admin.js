const adminState = { products: [], orders: [], statuses: [] };

// ---------- Tabs ----------
function showTab(name) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  ['dashboard', 'products', 'orders'].forEach((t) => document.getElementById(`tab-${t}`).classList.toggle('hidden', t !== name));
  if (name === 'dashboard') loadStats();
  if (name === 'products') loadProducts();
  if (name === 'orders') loadOrders();
  history.replaceState(null, '', `#${name}`);
}

// ---------- Dashboard ----------
async function loadStats() {
  const s = await api(`/api/admin/stats?tz=${new Date().getTimezoneOffset()}`);
  document.getElementById('kpi-revenue').textContent = money(s.revenue);
  document.getElementById('kpi-orders').textContent = s.orders;
  document.getElementById('kpi-items').textContent = s.itemsSold;
  document.getElementById('kpi-customers').textContent = s.customers;
  document.getElementById('kpi-cancelled').textContent = s.cancelled;

  const max = Math.max(1, ...s.daily.map((d) => d.revenue));
  document.getElementById('chart').innerHTML = s.daily.map((d) => {
    const date = new Date(d.day + 'T00:00:00');
    const label = date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    const h = (d.revenue / max) * 100;
    return `<div class="bar-col" title="${label}: ${money(d.revenue)} (${d.orders} order${d.orders === 1 ? '' : 's'})">
      <div class="bar-val">${d.revenue ? money(Math.round(d.revenue)) : ''}</div>
      <div class="bar" style="height:${h}%"></div>
      <div class="bar-label">${label}</div></div>`;
  }).join('');

  document.getElementById('top-products').innerHTML = s.topProducts.length === 0
    ? '<p class="muted">No sales yet. Place an order from the store to see data here.</p>'
    : `<table><thead><tr><th>Product</th><th class="num">Qty</th><th class="num">Revenue</th></tr></thead><tbody>
      ${s.topProducts.map((p) => `<tr><td>${escapeHtml(p.name)}</td><td class="num">${p.qty}</td><td class="num">${money(p.revenue)}</td></tr>`).join('')}
      </tbody></table>`;
}

// ---------- Products ----------
async function loadProducts() {
  const { products } = await api('/api/admin/products');
  adminState.products = products;
  document.getElementById('cat-list').innerHTML = [...new Set(products.map((p) => p.category))]
    .map((c) => `<option value="${escapeHtml(c)}">`).join('');
  renderProducts();
}

function renderProducts() {
  const f = document.getElementById('product-filter').value.trim().toLowerCase();
  const list = adminState.products.filter((p) => !f || p.name.toLowerCase().includes(f) || p.category.toLowerCase().includes(f));
  const tbody = document.getElementById('product-rows');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="muted" style="text-align:center;padding:2rem">No products</td></tr>';
    return;
  }
  tbody.innerHTML = list.map((p) => `<tr>
    <td style="width:56px">${thumbHtml(p, 'mini-thumb')}</td>
    <td><strong>${escapeHtml(p.name)}</strong><div class="muted" style="font-size:.8rem">${escapeHtml(p.description)}</div></td>
    <td>${escapeHtml(p.category)}</td>
    <td class="num">${money(p.price)}</td>
    <td class="num">${p.stock === 0 ? '<span class="stock-out">0</span>' : p.stock}</td>
    <td class="num">${p.sold}</td>
    <td style="white-space:nowrap;text-align:right">
      <button class="btn btn-outline btn-sm" data-edit="${p.id}">Edit</button>
      <button class="btn btn-danger btn-sm" data-del="${p.id}">Delete</button>
    </td></tr>`).join('');
  tbody.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () =>
    openModal(adminState.products.find((p) => p.id === Number(b.dataset.edit)))));
  tbody.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => deleteProduct(Number(b.dataset.del))));
}

const modal = document.getElementById('modal');
const productForm = document.getElementById('product-form');

function openModal(product) {
  productForm.reset();
  document.getElementById('product-error').textContent = '';
  document.getElementById('modal-title').textContent = product ? 'Edit product' : 'Add product';
  const field = (n) => productForm.querySelector(`[name="${n}"]`);
  field('productId').value = product ? product.id : '';
  if (product) {
    for (const k of ['name', 'description', 'category', 'price', 'stock', 'image_url']) field(k).value = product[k];
  }
  modal.classList.remove('hidden');
  field('name').focus();
}
function closeModal() { modal.classList.add('hidden'); }

productForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(productForm));
  const id = data.productId;
  delete data.productId;
  data.price = data.price === '' ? NaN : Number(data.price);
  data.stock = data.stock === '' ? NaN : Number(data.stock);
  try {
    await api(id ? `/api/admin/products/${id}` : '/api/admin/products', { method: id ? 'PUT' : 'POST', body: data });
    closeModal();
    toast(id ? 'Product updated' : 'Product added');
    loadProducts();
  } catch (err) {
    document.getElementById('product-error').textContent = err.message;
  }
});

async function deleteProduct(id) {
  const p = adminState.products.find((x) => x.id === id);
  if (!confirm(`Delete "${p.name}"? It will be removed from the store (past orders are kept).`)) return;
  try {
    await api(`/api/admin/products/${id}`, { method: 'DELETE' });
    toast('Product deleted');
    loadProducts();
  } catch (err) {
    toast(err.message, true);
  }
}

// ---------- Orders ----------
async function loadOrders() {
  const { orders, statuses } = await api('/api/admin/orders');
  adminState.orders = orders;
  if (adminState.statuses.length === 0) {
    adminState.statuses = statuses;
    document.getElementById('order-filter').innerHTML += statuses.map((s) => `<option>${s}</option>`).join('');
  }
  renderOrders();
}

function renderOrders() {
  const f = document.getElementById('order-filter').value;
  const list = adminState.orders.filter((o) => !f || o.status === f);
  const tbody = document.getElementById('order-rows');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="muted" style="text-align:center;padding:2rem">No orders yet</td></tr>';
    return;
  }
  tbody.innerHTML = list.map((o) => {
    const addr = JSON.parse(o.address);
    return `<tr>
      <td><strong>${o.id}</strong></td>
      <td style="white-space:nowrap">${formatDate(o.created_at)}</td>
      <td>${escapeHtml(o.customer_name)}<div class="muted" style="font-size:.8rem">${escapeHtml(o.customer_email)}<br>${escapeHtml(addr.city)} – ${escapeHtml(addr.pincode)}</div></td>
      <td style="font-size:.85rem">${o.items.map((i) => `${escapeHtml(i.name)} × ${i.qty}`).join('<br>')}</td>
      <td>${escapeHtml(o.payment_method)}</td>
      <td class="num"><strong>${money(o.total)}</strong></td>
      <td><select data-order="${o.id}" aria-label="Status of order ${o.id}" style="width:auto">
        ${adminState.statuses.map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}
      </select></td></tr>`;
  }).join('');
  tbody.querySelectorAll('select[data-order]').forEach((sel) => sel.addEventListener('change', async () => {
    try {
      await api(`/api/admin/orders/${sel.dataset.order}/status`, { method: 'PUT', body: { status: sel.value } });
      toast(`Order #${sel.dataset.order} marked ${sel.value}`);
    } catch (err) {
      toast(err.message, true);
    }
    loadOrders();
  }));
}

// ---------- Init ----------
(async () => {
  const user = await loadUser();
  if (!user || user.role !== 'admin') { location.href = '/admin/login.html'; return; }
  document.getElementById('admin-name').textContent = `Hi, ${user.name}`;
  document.getElementById('logout-btn').addEventListener('click', () => logout('/admin/login.html'));
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  document.getElementById('add-product-btn').addEventListener('click', () => openModal(null));
  document.getElementById('cancel-modal').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
  document.getElementById('product-filter').addEventListener('input', renderProducts);
  document.getElementById('order-filter').addEventListener('change', renderOrders);
  const initial = location.hash.slice(1);
  showTab(['dashboard', 'products', 'orders'].includes(initial) ? initial : 'dashboard');
})();
