# Zero-Cost Production Deployment Guide (₹0 / Month)
## Siddhi Vinayak Creation — Clothing Manufacturing ERP & Accounting

This guide documents the verified **₹0/month** commercial-permitted deployment architecture, free-tier limits, security hardening, and step-by-step setup for **Siddhi Vinayak Creation**.

---

## 1. Selected Free-Tier Infrastructure & Commercial Policy

| Layer | Service | Monthly Cost | Commercial Use Allowed? | Free-Tier Limits |
| :--- | :--- | :--- | :--- | :--- |
| **Database** | **Supabase PostgreSQL Free Plan** | ₹0 | **Yes** (explicitly permitted) | 500 MB DB, ~60 direct / ~200 pooled connections, 5 GB egress/mo, pauses after 7 days of zero traffic |
| **Authentication** | **Supabase Auth** | ₹0 | **Yes** | 50,000 MAU (only 2 users used), email signup disabled |
| **File & Backup Storage** | **Supabase Storage Free Plan** | ₹0 | **Yes** | 1 GB storage, 5 GB egress/mo |
| **App Hosting (Recommended)** | **Netlify Free Plan** (`*.netlify.app` + Free HTTPS) | ₹0 | **Yes** (explicitly permitted) | 300 credits/mo (no 3 MiB Worker size block, no 10 ms CPU cap, zero 15-min cold-start sleep) |
| **Alternative Edge Hosting** | **Cloudflare Workers / Pages Free** (`*.pages.dev` + Free HTTPS) | ₹0 | **Yes** (explicitly permitted) | 100,000 req/day, **10 ms CPU/request**, **3 MiB compressed Worker limit** *(see compatibility note below)* |
| **Source Control & Scheduled Jobs** | **GitHub Private Repo + GitHub Actions** | ₹0 | **Yes** | 2,000 free CI/cron minutes/mo on private repos |

> [!IMPORTANT]
> **Cloudflare Free vs. Netlify Free Compatibility Note (Next.js 15 + Prisma):**
> - Vercel Hobby is **excluded** because Vercel's Hobby terms prohibit commercial business usage.
> - Cloudflare Workers/Pages Free allows commercial use, **but** enforces a **3 MiB compressed script limit** and **10 ms CPU limit** per invocation (`Error 1102`). Full Next.js 15 SSR + Prisma bundles typically exceed 3 MiB compressed on the Free tier (requiring Cloudflare Workers Paid at $5/mo).
> - **Netlify Free Plan** (`netlify.toml` included) explicitly allows commercial business use at **₹0/month**, supports full Next.js 15 App Router + Prisma + all 28 API routes natively with Node 22, and includes free HTTPS on `*.netlify.app` without credit card or automatic upgrades.
> - Both `netlify.toml` (Netlify Free) and `wrangler.jsonc` (Cloudflare Workers) are included in the repository.

---

## 2. Step-by-Step Deployment Instructions

### Step 1: Push Code to a Private GitHub Repository
```bash
git init
git add .
git commit -m "Initial production-ready Siddhi Vinayak Creation ERP"
git branch -M main
# Create a PRIVATE repository on GitHub, then:
git remote add origin https://github.com/<your-username>/siddhi-vinayak-erp.git
git push -u origin main
```

### Step 2: Set Up Supabase Free Project (Database, Auth & Storage)
1. Create a free project at **supabase.com** (choose **Mumbai `ap-south-1`** region for lowest latency in India; **no credit card required**).
2. **Disable Public Signups (2-User Security):**
   - Go to **Authentication → Providers → Email** → keep Email enabled, and turn **OFF** *"Allow new users to sign up"* (or under **Authentication → Sign In / Up** disable *"Allow new users to sign up"*).
3. **Create Private Storage Buckets:**
   - Go to **Storage → New Bucket**:
     - Create `erp-files` (**Private** — Public toggle OFF)
     - Create `erp-backups` (**Private** — Public toggle OFF)
4. **Collect Connection & API Keys (Server-Only):**
   - From **Project Settings → Database → Connect**:
     - **Transaction Pooler (port `6543`)** → `DATABASE_URL` (append `?pgbouncer=true&connection_limit=5`)
     - **Direct Connection (port `5432`)** → `DIRECT_URL`
   - From **Project Settings → API**:
     - `SUPABASE_URL`
     - `SUPABASE_ANON_KEY`
     - `SUPABASE_SERVICE_ROLE_KEY` *(never expose to frontend)*

### Step 3: Deploy Schema, Seed Data & Enable Strict Row Level Security (RLS)
From your local machine (with `.env` pointing to Supabase `DATABASE_URL` & `DIRECT_URL`):
```bash
npx prisma migrate deploy
# Run seed with strong production passwords:
SEED_ADMIN_PASSWORD="YourStrongAdminPassword!" SEED_STAFF_PASSWORD="YourStrongStaffPassword!" NODE_ENV=production npm run db:seed
```
- **Preserve Existing Local Data (If Migrating Existing Records):**
  Instead of `db:seed` sample records, export a JSON backup from your local instance (**Company Settings → Database Backups → Instant JSON Export**), deploy migrations to Supabase (`npx prisma migrate deploy`), run `NODE_ENV=production npm run db:seed`, then log in and click **Restore from JSON File** in **Company Settings → Database Backups**.
- **Enable Strict RLS Policies:**
  Open **Supabase → SQL Editor**, paste the entire contents of [supabase/rls-policies.sql](file:///e:/Manufaturing%20website/supabase/rls-policies.sql), and click **Run**. This locks down all 39 tables against direct `anon`/`authenticated` PostgREST access.

### Step 4: Deploy Frontend & APIs (₹0/month)
#### Option A — Netlify Free Plan (Recommended for Full-Stack Next.js 15 + Prisma)
1. Log in to **app.netlify.com** → **Add new site → Import an existing project → GitHub** → select your private repo.
2. Netlify reads `netlify.toml` automatically (`npx prisma generate && npm run build`).
3. Add all environment variables from [.env.example](file:///e:/Manufaturing%20website/.env.example) under **Site Configuration → Environment Variables** (ensure `COOKIE_SECURE="true"`, `NODE_ENV="production"`, and a 64-char `SESSION_SECRET`).
4. Click **Deploy site**. You receive a free `https://<site-name>.netlify.app` URL with automatic HTTPS.

#### Option B — Cloudflare Workers / Pages (`*.pages.dev` / `*.workers.dev`)
1. `wrangler.jsonc` is preconfigured with `minify: true` and `nodejs_compat`.
2. If using Cloudflare Free (`3 MiB` compressed cap), build with `@opennextjs/cloudflare` and inspect bundle size via `npx wrangler deploy --dry-run`. If the bundle exceeds 3 MiB compressed, either use Option A (Netlify Free ₹0) or upgrade Cloudflare Workers to Paid ($5/mo).

### Step 5: Enable Free Daily Backups & Keep-Alive (Prevent 7-Day Supabase Pause)
1. In your private GitHub repository → **Settings → Secrets and variables → Actions**, add:
   - `ERP_BASE_URL` = `https://your-deployed-url.netlify.app`
   - `CRON_SECRET` = same random secret set in your hosting env vars
2. [.github/workflows/daily-backup.yml](file:///e:/Manufaturing%20website/.github/workflows/daily-backup.yml) runs automatically every night at **02:30 AM IST**:
   - Pings `/api/health` (keeps Supabase Free active so it never pauses).
   - Triggers `/api/backups?scheduled=1` to save a full JSON snapshot into the private `erp-backups` bucket.
3. For an extra offline copy on your office PC, schedule `scripts/local-backup.mjs` via Windows Task Scheduler.

---

## 3. Free-Tier Limits & Potential Future Costs

- **Database Size (500 MB Supabase Free):** Typical SME clothing manufacturing ERP data (5,000+ invoices/batches/journal entries) uses ~15–40 MB. Settings → Database Backups displays live DB usage and triggers an alert at **80% (400 MB)**.
- **Storage Size (1 GB Supabase Free):** All uploaded receipts/bills/logos are compressed client-side in the browser (~150 KB/image), fitting ~5,000+ receipts inside 1 GB. PDF challans are generated dynamically in the browser (0 storage used).
- **When Paid Upgrade Would Ever Be Needed:**
  - Exceeding **500 MB DB** or **1 GB Storage** or needing native Supabase PITR daily backups → Supabase Pro ($25/month).
  - Exceeding **300 Netlify credits/mo** (~15 GB bandwidth or >20 production deploys/mo) → Netlify Personal ($9/mo), or switching to Cloudflare Workers Paid ($5/mo).
  - **Neither platform automatically upgrades you**; both enforce hard free-tier stops unless you explicitly add a payment method.
