const params = new URLSearchParams(location.search);
const state = { search: params.get('search') || '', category: params.get('category') || '', sort: 'new', products: [] };

function syncUrl() {
  const p = new URLSearchParams();
  if (state.search) p.set('search', state.search);
  if (state.category) p.set('category', state.category);
  history.replaceState(null, '', p.toString() ? `/?${p}` : '/');
}

function renderCategories(categories) {
  const ul = document.getElementById('categories');
  const all = [''].concat(categories);
  ul.innerHTML = all.map((c) => `<li><button data-cat="${escapeHtml(c)}" class="${c === state.category ? 'active' : ''}">
    ${c ? escapeHtml(c) : 'All'}</button></li>`).join('');
  ul.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    state.category = b.dataset.cat;
    load();
  }));
}

function renderProducts() {
  const list = [...state.products];
  if (state.sort === 'low') list.sort((a, b) => a.price - b.price);
  if (state.sort === 'high') list.sort((a, b) => b.price - a.price);

  const title = document.getElementById('results-title');
  title.textContent = state.search ? `Results for “${state.search}” (${list.length})`
    : state.category ? `${state.category} (${list.length})` : `All products (${list.length})`;

  const grid = document.getElementById('products');
  if (list.length === 0) {
    grid.innerHTML = `<div class="card empty" style="grid-column:1/-1"><div class="big">🔎</div>No products found.</div>`;
    return;
  }
  const isAdmin = currentUser && currentUser.role === 'admin';
  grid.innerHTML = list.map((p) => {
    const stockNote = p.stock === 0 ? '<span class="stock-out">Out of stock</span>'
      : p.stock <= 5 ? `<span class="stock-low">Only ${p.stock} left!</span>` : '';
    return `<article class="product">
      ${thumbHtml(p)}
      <div class="product-body">
        <div class="product-cat">${escapeHtml(p.category)}</div>
        <div class="product-name">${escapeHtml(p.name)}</div>
        <div class="product-desc">${escapeHtml(p.description)}</div>
        <div class="price">${money(p.price)}</div>
        ${stockNote}
        ${isAdmin ? '' : `<button class="btn btn-yellow btn-block add-btn" data-id="${p.id}" ${p.stock === 0 ? 'disabled' : ''}>🛒 Add to Cart</button>`}
      </div>
    </article>`;
  }).join('');
  grid.querySelectorAll('.add-btn').forEach((b) => b.addEventListener('click', () => addToCart(Number(b.dataset.id), b)));
}

async function addToCart(productId, btn) {
  if (!currentUser) { location.href = loginUrl(); return; }
  btn.disabled = true;
  try {
    await api('/api/cart', { method: 'POST', body: { productId, qty: 1 } });
    toast('Added to cart');
    updateCartBadge();
  } catch (err) {
    if (err.status === 401) { location.href = loginUrl(); return; }
    toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

async function load() {
  syncUrl();
  const q = new URLSearchParams();
  if (state.search) q.set('search', state.search);
  if (state.category) q.set('category', state.category);
  try {
    const { products, categories } = await api('/api/products?' + q);
    state.products = products;
    renderCategories(categories);
    renderProducts();
  } catch (err) {
    toast(err.message, true);
  }
}

(async () => {
  await renderHeader({ showSearch: true });
  document.getElementById('search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.search = e.target.search.value.trim();
    load();
  });
  document.getElementById('sort').addEventListener('change', (e) => { state.sort = e.target.value; renderProducts(); });
  load();
})();
