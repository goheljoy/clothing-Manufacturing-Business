-- ============================================================================
-- Siddhi Vinayak Creation ERP — Strict Supabase Row Level Security (RLS)
-- Run this script once in the Supabase SQL Editor after `npx prisma migrate deploy`.
--
-- Security Model:
--   All ERP business operations run exclusively through authenticated server-side
--   Next.js API routes using the server PostgreSQL connection / service role.
--   Enabling RLS with no permissive `anon` or `authenticated` policies completely
--   blocks direct browser/PostgREST access to all tables, even if the public
--   SUPABASE_ANON_KEY is inspected.
-- ============================================================================

DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'User',
    'Session',
    'LoginAttempt',
    'AuditLog',
    'CompanySettings',
    'FileAttachment',
    'BackupRecord',
    'Party',
    'Account',
    'JournalEntry',
    'JournalLine',
    'Employee',
    'Attendance',
    'SalaryAdvance',
    'Payroll',
    'MaterialCategory',
    'MeasurementUnit',
    'Material',
    'StockMovement',
    'ProductCategory',
    'ProductionBatch',
    'ProductionStageProgress',
    'ProductionConsumption',
    'JobWork',
    'JobWorkReceipt',
    'ExpenseCategory',
    'Expense',
    'TransportRecord',
    'Machine',
    'MachineMaintenance',
    'Challan',
    'ChallanItem',
    'Sale',
    'SaleItem',
    'SaleReturn',
    'Purchase',
    'PurchaseItem',
    'PurchaseReturn',
    'Payment'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated;', tbl);
  END LOOP;
END $$;
