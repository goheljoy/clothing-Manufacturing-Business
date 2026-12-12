# Siddhi Vinayak Creation — Clothing Manufacturing ERP & Double-Entry Accounting System

A secure, private, production-ready web-based ERP and accounting system built for an Indian clothing manufacturing business producing **Blouses, Kurtis, and Co-ord Sets** (with extensible product categories). Designed for two authorized users (Administrator & Staff) with strict role permissions, double-entry accounting, Indian currency (`₹`), `DD/MM/YYYY` dates, April–March Financial Year, `Asia/Kolkata` timezone, and English / Hindi / Gujarati language support.

---

## Core Modules

1. **Secure Authentication & Access Control**: Session-based authentication (`scrypt` password hashing, HTTP-only signed session tokens stored in PostgreSQL, 5-attempt login rate limiting, CSRF origin validation, activity & audit logs, Admin password reset for second user).
2. **Real-Time Dashboard**: Live KPIs, daily/weekly/monthly/yearly/custom filters, Recharts Income vs Expense, Production & Expense Category charts, low-stock alerts, upcoming machine servicing, and quick actions.
3. **Employee Management & Payroll**: Employee directory, daily attendance (Present/Absent/Half-Day/Leave, Overtime, Piece-Rate), salary advances, monthly payroll calculation with duplicate-entry and duplicate-payment prevention, printable salary slips, and employee ledger.
4. **Raw Material & Inventory**: Fabric, thread, buttons, lace, elastic, lining, zippers, labels, packaging, stock movement history, weighted average valuation, low-stock alerts, and negative-stock prevention.
5. **Manufacturing & Production**: Batches for Blouses, Kurtis & Co-ord Sets, 10-stage production tracker (`Fabric Received` → `Dispatch`), raw material consumption, and batch-wise unit cost calculation (without double-posting allocated expenses to financial accounts).
6. **Job Work Management**: External contractors, auto-linked job work challans, partial returns, rejections, partial payments, and contractor ledgers.
7. **Daily Expenses**: 20 default categories + unlimited custom categories, receipt uploads, daily/monthly reports, and reversal support.
8. **Porter & Transportation**: Porter, loading, unloading & tempo charges linked directly to accounting without duplicate expenses.
9. **Machine Management & Maintenance**: Machine register, repair logs, downtime tracking, upcoming service reminders, and machine-wise maintenance spend.
10. **Challan Creation & Printing**: Material Inward, Material Outward, Job Work, Delivery & Material Return challans; Draft/Finalize/Cancel workflow; A4 & A5 print layouts with Original & Duplicate copies and PDF export.
11. **Party Management**: Customers, Suppliers, Job Workers, Transport Providers with party-wise ledger and printable account statements.
12. **Sales & Purchase Management**: GST invoices/bills, partial payments, credit terms, sales/purchase returns, and file attachments.
13. **Double-Entry Accounting Engine**: Decimal-precision (`decimal.js`) Chart of Accounts, Cash Book, Bank Book, General Ledger, Journal/Contra/Receipt/Payment Vouchers, Trial Balance, Accrual Profit & Loss Statement, Balance Sheet, Cash Flow Report, and transaction reversals.
14. **19 Business Reports**: Filterable, searchable, printable, and exportable to PDF, Excel (`.xlsx`), and CSV.
15. **Backups & Company Settings**: Automated daily JSON snapshots + manual backup download & Admin-only restore.

---

## Setup Instructions

### 1. Prerequisites
- **Node.js** 20+ (22 LTS recommended)
- **PostgreSQL** 15+

### 2. Environment Configuration
Copy `.env.example` to `.env` and configure your PostgreSQL connection string and a strong `SESSION_SECRET`:

```bash
cp .env.example .env
```

Edit `.env`:
```env
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/vastra_erp?schema=public"
SESSION_SECRET="generate-a-64-char-random-hex-string-here"
COOKIE_SECURE="false" # Set to "true" in production behind HTTPS
```

### 3. Install Dependencies & Initialize Database
```bash
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run db:seed
```

### 4. Default Development Accounts (Change Immediately in Production!)
- **Administrator**: User ID `admin` | Password `Admin@1234` (or `SEED_ADMIN_PASSWORD`)
- **Staff User**: User ID `staff` | Password `Staff@1234` (or `SEED_STAFF_PASSWORD`)

### 5. Run Development Server & Tests
```bash
npm run dev
npm test
```
Open `http://localhost:3000`.

---

## Production Deployment

1. Provision a managed or local PostgreSQL database and set `DATABASE_URL` in production `.env`.
2. Set `NODE_ENV="production"`, a cryptographically strong `SESSION_SECRET`, and `COOKIE_SECURE="true"`.
3. Put the app behind an HTTPS reverse proxy (Nginx, Caddy, or cloud load balancer).
4. Run migrations and initial seed (only essential system accounts & default categories are created when `NODE_ENV=production`):
   ```bash
   npm ci
   npx prisma generate
   npx prisma migrate deploy
   npm run db:seed
   npm run build
   npm start
   ```
5. Log in as `admin`, immediately change both `admin` and `staff` passwords, and configure company details & GSTIN under **Company Settings**.

---

## Backup & Recovery Instructions

- **Automatic Daily Backups**: Triggered automatically once every 24 hours when enabled in **Company Settings**, stored outside `public/` in `BACKUP_DIR` (`./storage/backups`).
- **Manual Backups**: Go to **Company Settings → Database Backups → Create Manual Backup**, and click **Download** to store an off-site copy.
- **PostgreSQL `pg_dump` (Recommended OS-level backup)**:
  ```bash
  pg_dump -Fc "$DATABASE_URL" > vastra_erp_$(date +%F).dump
  ```
- **Recovery**:
  - From UI: **Company Settings → Database Backups → Restore from JSON File** (Admin only).
  - From `pg_dump`: `pg_restore -d "$DATABASE_URL" --clean vastra_erp_YYYY-MM-DD.dump`.
