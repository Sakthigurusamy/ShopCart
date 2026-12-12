// Shared by login.html and register.html
const next = (() => {
  const n = new URLSearchParams(location.search).get('next') || '/';
  return n.startsWith('/') && !n.startsWith('//') ? n : '/'; // only allow local redirects
})();

function redirectFor(user) {
  location.href = user.role === 'admin' ? '/admin/' : next;
}

(async () => {
  const user = await renderHeader();
  if (user) { redirectFor(user); return; }

  // Keep ?next= when switching between login and register
  const qs = location.search;
  const reg = document.getElementById('register-link');
  const log = document.getElementById('login-link');
  if (reg) reg.href = '/register.html' + qs;
  if (log) log.href = '/login.html' + qs;

  const form = document.getElementById('login-form') || document.getElementById('register-form');
  const errorEl = document.getElementById('error');
  const isRegister = form.id === 'register-form';

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.textContent = '';
    const data = Object.fromEntries(new FormData(form));
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const { user: u } = await api(isRegister ? '/api/auth/register' : '/api/auth/login', { method: 'POST', body: data });
      redirectFor(u);
    } catch (err) {
      errorEl.textContent = err.message;
      btn.disabled = false;
    }
  });
})();
