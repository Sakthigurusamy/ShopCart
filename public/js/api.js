// Shared helpers for all pages: API calls, header, toast, formatting.

async function api(url, options = {}) {
  const opts = { credentials: 'same-origin', ...options, headers: { ...(options.headers || {}) } };
  if (opts.body && typeof opts.body !== 'string') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(url, opts);
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const money = (n) => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatDate(sqlDate) {
  // SQLite datetime('now') is UTC without a zone marker
  const d = new Date(sqlDate.replace(' ', 'T') + 'Z');
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// Emoji placeholder when a product has no image URL
const EMOJI_RULES = [
  [/headphone|earphone|earbud/i, '🎧'], [/phone|mobile/i, '📱'], [/watch/i, '⌚'], [/laptop|computer/i, '💻'], [/mouse/i, '🖱️'], [/keyboard/i, '⌨️'],
  [/camera/i, '📷'], [/tv|television/i, '📺'], [/backpack|bag/i, '🎒'], [/shirt|tee/i, '👕'], [/shoe|sneaker/i, '👟'],
  [/dress/i, '👗'], [/jean|trouser/i, '👖'], [/cook|pan|kitchen/i, '🍳'], [/lamp|light/i, '💡'], [/bed|pillow/i, '🛏️'],
  [/chair|sofa/i, '🪑'], [/book|novel/i, '📚'], [/toy|game/i, '🧸'],
];
const CATEGORY_EMOJI = { Electronics: '🔌', Fashion: '🛍️', Home: '🏠', Books: '📚' };
function productEmoji(p) {
  const text = `${p.name} ${p.category}`;
  for (const [re, e] of EMOJI_RULES) if (re.test(text)) return e;
  return CATEGORY_EMOJI[p.category] || '📦';
}
function thumbHtml(p, extraClass = '') {
  const emoji = productEmoji(p);
  if (p.image_url) {
    return `<div class="thumb ${extraClass}"><img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy"
      onerror="this.parentNode.textContent='${emoji}'"></div>`;
  }
  return `<div class="thumb ${extraClass}" aria-hidden="true">${emoji}</div>`;
}

let toastTimer;
function toast(msg, isError = false) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = isError ? 'error' : ''; }, 2600);
}

// ---------- Session / header ----------
let currentUser = null;

async function loadUser() {
  const { user } = await api('/api/auth/me');
  currentUser = user;
  return user;
}

async function logout(redirect = '/') {
  await api('/api/auth/logout', { method: 'POST' });
  location.href = redirect;
}

function loginUrl() {
  return '/login.html?next=' + encodeURIComponent(location.pathname + location.search);
}

async function updateCartBadge() {
  const badge = document.getElementById('cart-count');
  if (!badge) return;
  if (!currentUser || currentUser.role !== 'customer') { badge.classList.add('hidden'); return; }
  try {
    const { count } = await api('/api/cart');
    badge.textContent = count;
    badge.classList.toggle('hidden', count === 0);
  } catch { badge.classList.add('hidden'); }
}

// Renders the shop header into <header id="site-header">
async function renderHeader({ showSearch = false } = {}) {
  const user = await loadUser();
  const header = document.getElementById('site-header');
  if (!header) return user;
  const q = new URLSearchParams(location.search).get('search') || '';
  let nav;
  if (!user) {
    nav = `<a class="btn-login" href="${loginUrl()}">Login</a><a href="/register.html">Sign up</a>`;
  } else if (user.role === 'admin') {
    nav = `<span>Hi, ${escapeHtml(user.name.split(' ')[0])}</span><a href="/admin/">Admin Panel</a>
           <button class="linklike" id="logout-btn">Logout</button>`;
  } else {
    nav = `<span>Hi, ${escapeHtml(user.name.split(' ')[0])}</span><a href="/orders.html">My Orders</a>
           <button class="linklike" id="logout-btn">Logout</button>`;
  }
  const showCart = !user || user.role === 'customer';
  header.className = 'header';
  header.innerHTML = `
    <div class="header-inner">
      <a class="logo" href="/">Shop<span>Kart</span></a>
      ${showSearch ? `<form class="search" id="search-form" role="search">
        <input type="search" name="search" placeholder="Search for products, brands and more" value="${escapeHtml(q)}" aria-label="Search products">
        <button type="submit" aria-label="Search">🔍</button></form>` : ''}
      <nav class="nav">
        ${nav}
        ${showCart ? `<a class="cart-link" href="/cart.html">🛒 Cart <span class="badge hidden" id="cart-count">0</span></a>` : ''}
      </nav>
    </div>`;
  const lb = document.getElementById('logout-btn');
  if (lb) lb.addEventListener('click', () => logout('/'));
  updateCartBadge();
  return user;
}

// Customer pages that need a logged-in customer
async function requireCustomer() {
  const user = await renderHeader();
  if (!user) { location.href = loginUrl(); return null; }
  if (user.role === 'admin') { location.href = '/admin/'; return null; }
  return user;
}
