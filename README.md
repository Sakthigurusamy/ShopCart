# ShopKart — sample shopping cart

Shopping Cart made using Claude for demo purpose.
A demo e-commerce site (Amazon/Flipkart style) built with Node.js, Express and SQLite.

## Run it

```bash
npm install
npm start
```

Then open:

- Store: http://localhost:3000
- Admin panel: http://localhost:3000/admin/login.html

Requires Node.js 20 or newer.

## Demo accounts

| Role     | Email            | Password   |
|----------|------------------|------------|
| Admin    | admin@shop.com   | admin123 (local only — set `ADMIN_PASSWORD` on a public server) |
| Customer | register any dummy email, e.g. `test@demo.com` (password min 4 chars) | |

## Features

**Customers**
- Register and log in with any dummy email and password
- Browse products with prices, search, filter by category, sort by price
- Add to cart, change quantity, remove items
- Checkout with a dummy address and payment method (UPI / Card / Cash on Delivery)
- See order history and status under "My Orders"

**Admin**
- Separate admin login
- Add, edit and delete products; set price, stock, category and image URL
- See all orders and change their status (Placed → Shipped → Delivered, or Cancelled; cancelling puts stock back)
- Sales dashboard: total revenue, orders, items sold, customers, revenue for the last 14 days, top-selling products

## Data

Everything (users, products, orders and logins) is stored in a SQLite database:
- **Locally / on a normal server:** the file `data/shop.db`. To reset, stop the server, delete the `data` folder and start again.
- **On Vercel:** a hosted [Turso](https://turso.tech) database (free plan), set with `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.

## Deploying to Vercel

Vercel doesn't keep files between requests, so the data lives in Turso instead of a local file.

1. **Create the database (Turso, free).**
   - Easiest: in your Vercel project go to **Storage → Create Database → Turso** (Marketplace). It adds `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to the project for you.
   - Or: sign up at https://app.turso.tech, **Create Database**, then copy its URL (`libsql://…`) and create a token.
2. **Import the project:** https://vercel.com/new → import the GitHub repository. Vercel detects it as an **Express** app (entry point `app.js`, static pages from `public/`). Leave the build settings and output directory empty.
3. **Environment variables** (Project → Settings → Environment Variables):
   - `ADMIN_PASSWORD` = a strong password (**required**)
   - `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` (if not added automatically in step 1)
4. **Deploy** (or **Redeploy** after adding variables). Tables and starter products are created on the first visit.

Every push to `main` redeploys automatically. Admin login: `admin@shop.com` + your `ADMIN_PASSWORD`.

## Settings (environment variables)

| Name | Needed? | What it does |
|---|---|---|
| `NODE_ENV` | Set to `production` on a public server | Makes the server refuse to start without `ADMIN_PASSWORD` |
| `ADMIN_PASSWORD` | **Required in production** | Admin password. Re-applied on every start, so change it here and restart to change it |
| `ADMIN_EMAIL` | Optional | Admin login email (default `admin@shop.com`) |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Required on Vercel | Use a hosted Turso database instead of a local file |
| `DATA_DIR` | Required on hosts with a volume (Railway, Render, VPS) | Folder for the database file, e.g. `/data`. Default `./data` |
| `SESSION_SECRET` | Optional | Key for signing login cookies. If not set, one is generated once and saved in the database |
| `PORT` | Set by the host | Port to listen on (default 3000) |

## Deploying to a normal server (Railway, Render, VPS)

Without Turso the database is a file, so **the host must keep `DATA_DIR` on persistent storage** — otherwise all data is lost on every restart or redeploy.

### Railway (simplest)
1. Push this folder to a GitHub repository (the `.gitignore` already leaves out `node_modules` and `data`).
2. On railway.com: **New Project → Deploy from GitHub repo** → pick the repository.
3. In the service: **Settings → Volumes → Add volume**, mount path `/data`.
4. **Variables**: `NODE_ENV=production`, `ADMIN_PASSWORD=<a strong password>`, `DATA_DIR=/data`.
5. **Settings → Networking → Generate Domain** to get a public `https://…up.railway.app` address.

### Render
Create a **Web Service** from the GitHub repository, build command `npm install`, start command `npm start`.
Add a **Disk** mounted at `/data` (paid plans only — the free plan wipes the disk) and the same variables as above.

### Your own VPS (DigitalOcean, Lightsail, Hetzner…)
```bash
# Install Node 22+ first, then:
git clone <your repo> shopkart && cd shopkart
npm install --omit=dev
NODE_ENV=production ADMIN_PASSWORD='strong-password' DATA_DIR=/var/lib/shopkart npx pm2 start server.js --name shopkart
npx pm2 save
```
Put nginx (or Caddy) in front of port 3000 for HTTPS on your own domain.

### Quick temporary link from your own PC
```powershell
winget install --id Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:3000
```
This prints a public `https://….trycloudflare.com` link that works while your PC and `npm start` are running.
Change the admin password first by setting `ADMIN_PASSWORD` before `npm start`, because the link is public.
