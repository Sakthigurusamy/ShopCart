// Runs the app as a normal server (your PC, a VPS, Railway, Render…)
const app = require('./app');
const { ready, dataDir, isRemote } = require('./db');

if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_PASSWORD) {
  console.error('ADMIN_PASSWORD must be set when NODE_ENV=production. Set it in your host\'s environment variables.');
  process.exit(1);
}

const PORT = process.env.PORT || 3000;

ready().then(() => {
  app.listen(PORT, () => {
    console.log(`ShopKart running at http://localhost:${PORT} (database: ${isRemote ? 'Turso' : dataDir})`);
    console.log(`Admin panel:       http://localhost:${PORT}/admin/login.html`);
  });
}).catch((err) => {
  console.error('Could not open the database:', err);
  process.exit(1);
});
