"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Boxes,
  Factory,
  FileText,
  Landmark,
  Plus,
  ReceiptIndianRupee,
  RefreshCw,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useApp } from "@/components/providers/AppContext";
import { Badge, Button, Card, CardHeader, Input, StatusAlert } from "@/components/ui/primitives";
import { formatDateDDMMYYYY } from "@/lib/date";
import { formatINR } from "@/lib/decimal";

interface DashboardData {
  kpis: {
    todayIncome: number;
    todayExpenses: number;
    monthlyIncome: number;
    monthlyExpenses: number;
    netProfitLoss: number;
    cashBalance: number;
    bankBalance: number;
    totalEmployeeSalary: number;
    totalRawMaterialValue: number;
    availableStockUnits: number;
    activeMaterialCount: number;
    totalProductionBatches: number;
    totalCompletedPieces: number;
    totalPlannedPieces: number;
    pendingSupplierPayments: number;
    pendingCustomerPayments: number;
    pendingJobWorkPayments: number;
    upcomingMaintenanceCount: number;
  };
  charts: {
    incomeVsExpense: { label: string; income: number; expenses: number }[];
    productionByCategory: { category: string; planned: number; completed: number }[];
    expenseCategoryBreakdown: { name: string; amount: number }[];
  };
  lowStockAlerts: {
    id: string;
    code: string;
    name: string;
    currentStock: number;
    reorderLevel: number;
    unitCode: string;
  }[];
  upcomingMachines: {
    id: string;
    machineCode: string;
    name: string;
    nextServiceDate: string;
    condition: string;
  }[];
  recentTransactions: {
    id: string;
    voucherNumber: string;
    voucherType: string;
    entryDate: string;
    description: string;
    amount: number;
    isReversed: boolean;
  }[];
}

const PIE_COLORS = ["#141517", "#3b82f6", "#16a34a", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899"];

export default function DashboardPage() {
  const { t } = useApp();
  const [preset, setPreset] = useState<"daily" | "weekly" | "monthly" | "yearly" | "custom">("monthly");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ preset });
      if (preset === "custom" && customStart && customEnd) {
        params.set("start", customStart);
        params.set("end", customEnd);
      }
      const res = await fetch(`/api/dashboard?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to load dashboard");
      }
      setData(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, [preset, customStart, customEnd]);

  useEffect(() => {
    if (preset === "custom" && (!customStart || !customEnd)) return;
    loadDashboard();
  }, [preset, customStart, customEnd, loadDashboard]);

  const kpis = data?.kpis;

  return (
    <div className="space-y-6">
      {/* Header & Date Filters */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("dashboard")}</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            Real-time manufacturing, inventory, payroll &amp; accounting overview
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["daily", "weekly", "monthly", "yearly", "custom"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPreset(p)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                preset === p
                  ? "bg-[#141517] text-white dark:bg-[#f4f5f6] dark:text-[#141517]"
                  : "border border-[#e2e5e9] bg-white text-[#4b5563] hover:bg-[#f5f6f7] dark:border-[#272b33] dark:bg-[#16181c] dark:text-[#d1d5db]"
              }`}
            >
              {t(p)}
            </button>
          ))}
          {preset === "custom" && (
            <div className="flex items-center gap-2">
              <Input
                type="date"
                className="h-8 w-36 text-xs"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
              />
              <span className="text-xs text-[#5a6069]">to</span>
              <Input
                type="date"
                className="h-8 w-36 text-xs"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
              />
            </div>
          )}
          <Button variant="outline" size="sm" onClick={loadDashboard} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Quick Action Shortcuts */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <Link
          href="/expenses?new=1"
          className="flex items-center gap-2 rounded-xl border border-[#e2e5e9] bg-white px-3.5 py-2.5 text-xs font-semibold shadow-xs transition hover:border-[#141517] dark:border-[#272b33] dark:bg-[#16181c]"
        >
          <Plus className="h-4 w-4 text-[#dc2626]" />
          <span>{t("addExpense")}</span>
        </Link>
        <Link
          href="/sales-purchases?tab=sales&new=1"
          className="flex items-center gap-2 rounded-xl border border-[#e2e5e9] bg-white px-3.5 py-2.5 text-xs font-semibold shadow-xs transition hover:border-[#141517] dark:border-[#272b33] dark:bg-[#16181c]"
        >
          <ArrowUpRight className="h-4 w-4 text-[#16a34a]" />
          <span>{t("addIncome")}</span>
        </Link>
        <Link
          href="/inventory?new=1"
          className="flex items-center gap-2 rounded-xl border border-[#e2e5e9] bg-white px-3.5 py-2.5 text-xs font-semibold shadow-xs transition hover:border-[#141517] dark:border-[#272b33] dark:bg-[#16181c]"
        >
          <Boxes className="h-4 w-4 text-blue-600" />
          <span>{t("addMaterial")}</span>
        </Link>
        <Link
          href="/challans?new=1"
          className="flex items-center gap-2 rounded-xl border border-[#e2e5e9] bg-white px-3.5 py-2.5 text-xs font-semibold shadow-xs transition hover:border-[#141517] dark:border-[#272b33] dark:bg-[#16181c]"
        >
          <FileText className="h-4 w-4 text-[#141517] dark:text-white" />
          <span>{t("createChallan")}</span>
        </Link>
        <Link
          href="/employees?tab=payroll"
          className="flex items-center gap-2 rounded-xl border border-[#e2e5e9] bg-white px-3.5 py-2.5 text-xs font-semibold shadow-xs transition hover:border-[#141517] dark:border-[#272b33] dark:bg-[#16181c]"
        >
          <Users className="h-4 w-4 text-amber-600" />
          <span>{t("paySalary")}</span>
        </Link>
        <Link
          href="/sales-purchases?tab=payments&new=1"
          className="flex items-center gap-2 rounded-xl border border-[#e2e5e9] bg-white px-3.5 py-2.5 text-xs font-semibold shadow-xs transition hover:border-[#141517] dark:border-[#272b33] dark:bg-[#16181c]"
        >
          <ReceiptIndianRupee className="h-4 w-4 text-emerald-600" />
          <span>{t("recordPayment")}</span>
        </Link>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title={t("todayIncome")}
          value={formatINR(kpis?.todayIncome ?? 0)}
          tone="income"
          icon={<ArrowUpRight className="h-4 w-4 text-[#16a34a]" />}
          sub={`Monthly: ${formatINR(kpis?.monthlyIncome ?? 0)}`}
        />
        <KpiCard
          title={t("todayExpenses")}
          value={formatINR(kpis?.todayExpenses ?? 0)}
          tone="expense"
          icon={<ArrowDownRight className="h-4 w-4 text-[#dc2626]" />}
          sub={`Monthly: ${formatINR(kpis?.monthlyExpenses ?? 0)}`}
        />
        <KpiCard
          title={t("netProfitLoss")}
          value={formatINR(kpis?.netProfitLoss ?? 0)}
          tone={(kpis?.netProfitLoss ?? 0) >= 0 ? "income" : "expense"}
          icon={<Banknote className="h-4 w-4" />}
          sub="Accrual Revenue - COGS - Expenses"
        />
        <KpiCard
          title={`${t("cashBalance")} / ${t("bankBalance")}`}
          value={formatINR((kpis?.cashBalance ?? 0) + (kpis?.bankBalance ?? 0))}
          tone="neutral"
          icon={<Landmark className="h-4 w-4" />}
          sub={`Cash: ${formatINR(kpis?.cashBalance ?? 0)} | Bank: ${formatINR(kpis?.bankBalance ?? 0)}`}
        />

        <KpiCard
          title={t("rawMaterialValue")}
          value={formatINR(kpis?.totalRawMaterialValue ?? 0)}
          tone="neutral"
          icon={<Boxes className="h-4 w-4" />}
          sub={`${kpis?.activeMaterialCount ?? 0} materials • ${kpis?.availableStockUnits ?? 0} units`}
        />
        <KpiCard
          title={t("totalProduction")}
          value={`${kpis?.totalCompletedPieces ?? 0} / ${kpis?.totalPlannedPieces ?? 0} pcs`}
          tone="neutral"
          icon={<Factory className="h-4 w-4" />}
          sub={`${kpis?.totalProductionBatches ?? 0} active batches`}
        />
        <KpiCard
          title={t("totalSalary")}
          value={formatINR(kpis?.totalEmployeeSalary ?? 0)}
          tone="neutral"
          icon={<Wallet className="h-4 w-4" />}
          sub={`Pending Job Work: ${formatINR(kpis?.pendingJobWorkPayments ?? 0)}`}
        />
        <KpiCard
          title="Receivables vs Payables"
          value={formatINR(kpis?.pendingCustomerPayments ?? 0)}
          tone="income"
          icon={<ReceiptIndianRupee className="h-4 w-4" />}
          sub={`Supplier Due: ${formatINR(kpis?.pendingSupplierPayments ?? 0)}`}
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Income vs Expenses (Last 6 Months)"
            subtitle="Accrual revenue vs recognized COGS & operating expenses"
          />
          <div className="h-72 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.charts.incomeVsExpense ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e5e9" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip formatter={(val: number) => formatINR(val)} />
                <Bar dataKey="income" name="Income" fill="#16a34a" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader title="Expense Breakdown" subtitle="Selected period by category" />
          <div className="h-72 p-4">
            {(data?.charts.expenseCategoryBreakdown?.length ?? 0) === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-[#5a6069]">
                No expense entries in this period
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data?.charts.expenseCategoryBreakdown ?? []}
                    dataKey="amount"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={80}
                    label={({ name }) => String(name).slice(0, 12)}
                  >
                    {(data?.charts.expenseCategoryBreakdown ?? []).map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: number) => formatINR(val)} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      {/* Production Chart & Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Production by Category" subtitle="Planned vs Completed pieces" />
          <div className="h-64 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.charts.productionByCategory ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e5e9" />
                <XAxis dataKey="category" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="planned" name="Planned" fill="#9ca3af" radius={[4, 4, 0, 0]} />
                <Bar dataKey="completed" name="Completed" fill="#141517" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Low Stock Alerts */}
        <Card>
          <CardHeader
            title={t("lowStockAlerts")}
            action={<Badge variant="danger">{data?.lowStockAlerts.length ?? 0}</Badge>}
          />
          <div className="divide-y divide-[#e2e5e9] dark:divide-[#272b33]">
            {(data?.lowStockAlerts.length ?? 0) === 0 ? (
              <p className="p-6 text-center text-xs text-[#5a6069]">All raw materials are adequately stocked.</p>
            ) : (
              data?.lowStockAlerts.map((item) => (
                <div key={item.id} className="flex items-center justify-between px-4 py-3 text-sm">
                  <div>
                    <p className="font-medium">{item.name}</p>
                    <p className="text-xs text-[#5a6069]">
                      {item.code} • Min: {item.reorderLevel} {item.unitCode}
                    </p>
                  </div>
                  <Badge variant="danger">
                    <AlertTriangle className="mr-1 h-3 w-3" />
                    {item.currentStock} {item.unitCode}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Upcoming Machine Maintenance */}
        <Card>
          <CardHeader
            title={t("upcomingMaintenance")}
            action={<Badge variant="warning">{data?.upcomingMachines.length ?? 0}</Badge>}
          />
          <div className="divide-y divide-[#e2e5e9] dark:divide-[#272b33]">
            {(data?.upcomingMachines.length ?? 0) === 0 ? (
              <p className="p-6 text-center text-xs text-[#5a6069]">No machine servicing due in the next 14 days.</p>
            ) : (
              data?.upcomingMachines.map((m) => (
                <div key={m.id} className="flex items-center justify-between px-4 py-3 text-sm">
                  <div>
                    <p className="font-medium">{m.name}</p>
                    <p className="text-xs text-[#5a6069]">
                      {m.machineCode} • {m.condition}
                    </p>
                  </div>
                  <Badge variant="warning">
                    <Wrench className="mr-1 h-3 w-3" />
                    {formatDateDDMMYYYY(m.nextServiceDate)}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* Recent Transactions */}
      <Card>
        <CardHeader
          title={t("recentTransactions")}
          action={
            <Link href="/accounts" className="text-xs font-semibold underline">
              View All Ledgers
            </Link>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#e2e5e9] bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Voucher</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e2e5e9] dark:divide-[#272b33]">
              {(data?.recentTransactions.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-[#5a6069]">
                    {t("noData")}
                  </td>
                </tr>
              ) : (
                data?.recentTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#f8f9fa] dark:hover:bg-[#1f2228]">
                    <td className="px-4 py-3 whitespace-nowrap">{formatDateDDMMYYYY(tx.entryDate)}</td>
                    <td className="px-4 py-3 font-mono text-xs">{tx.voucherNumber}</td>
                    <td className="px-4 py-3">
                      <Badge variant={tx.isReversed ? "danger" : "neutral"}>
                        {tx.voucherType}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">{tx.description}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatINR(tx.amount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function KpiCard({
  title,
  value,
  sub,
  tone,
  icon,
}: {
  title: string;
  value: string;
  sub: string;
  tone: "income" | "expense" | "neutral";
  icon: React.ReactNode;
}) {
  const valueClass =
    tone === "income"
      ? "text-[#16a34a]"
      : tone === "expense"
      ? "text-[#dc2626]"
      : "text-[#141517] dark:text-[#f4f5f6]";

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-[#5a6069] dark:text-[#9ca3af]">{title}</span>
        <span className="rounded-lg bg-[#f5f6f7] p-1.5 dark:bg-[#23262d]">{icon}</span>
      </div>
      <p className={`mt-2 text-xl font-bold tabular-nums ${valueClass}`}>{value}</p>
      <p className="mt-1 truncate text-xs text-[#5a6069] dark:text-[#9ca3af]">{sub}</p>
    </Card>
  );
}
