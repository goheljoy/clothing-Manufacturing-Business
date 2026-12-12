import { NextRequest, NextResponse } from "next/server";
import { getCashAndBankBalances, getProfitAndLoss } from "@/lib/accounting-reports";
import { requireApiAuth } from "@/lib/auth";
import { getDateRangePreset, getISTDateString, toDbDate } from "@/lib/date";
import { add, d, round2 } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "viewDashboard");
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const preset = (searchParams.get("preset") || "monthly") as
    | "daily"
    | "weekly"
    | "monthly"
    | "yearly"
    | "custom";
  const customStart = searchParams.get("start");
  const customEnd = searchParams.get("end");

  const { startDate, endDate } = getDateRangePreset(preset, customStart, customEnd);
  const todayDb = toDbDate(getISTDateString());

  // Month bounds in IST
  const todayStr = getISTDateString();
  const [y, m] = todayStr.split("-").map(Number);
  const monthStart = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0));
  const monthEnd = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));

  const [
    todayPnl,
    monthlyPnl,
    periodPnl,
    liquidBalances,
    materials,
    batches,
    pendingSuppliers,
    pendingCustomers,
    pendingJobWorks,
    upcomingMachines,
    recentJournals,
    periodExpenses,
    payrollsForMonth,
  ] = await Promise.all([
    getProfitAndLoss(todayDb, new Date(`${todayStr}T23:59:59.999Z`)),
    getProfitAndLoss(monthStart, monthEnd),
    getProfitAndLoss(startDate, endDate),
    getCashAndBankBalances(),
    prisma.material.findMany({
      where: { isActive: true },
      include: { category: true },
    }),
    prisma.productionBatch.findMany({
      where: { status: { not: "CANCELLED" } },
      include: { category: true },
    }),
    prisma.purchase.aggregate({
      where: { status: { in: ["FINALIZED", "PARTIAL"] } },
      _sum: { outstandingAmount: true },
    }),
    prisma.sale.aggregate({
      where: { status: { in: ["FINALIZED", "PARTIAL"] } },
      _sum: { outstandingAmount: true },
    }),
    prisma.jobWork.aggregate({
      where: { status: { not: "CANCELLED" } },
      _sum: { outstandingAmount: true },
    }),
    prisma.machine.findMany({
      where: {
        isActive: true,
        nextServiceDate: {
          lte: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        },
      },
      orderBy: { nextServiceDate: "asc" },
      take: 10,
    }),
    prisma.journalEntry.findMany({
      where: {
        isReversed: false,
        voucherType: { not: "REVERSAL" },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: {
        lines: {
          include: { account: { select: { name: true, code: true } } },
        },
      },
    }),
    prisma.expense.findMany({
      where: {
        status: "APPROVED",
        expenseDate: { gte: startDate, lte: endDate },
      },
      include: { category: true },
    }),
    prisma.payroll.aggregate({
      where: { month: m, year: y, status: { not: "CANCELLED" } },
      _sum: { netPayable: true, paidAmount: true },
    }),
  ]);

  // Raw Material Valuation & Low Stock
  let totalRawMaterialValue = d(0);
  let totalStockUnits = d(0);
  const lowStockAlerts: {
    id: string;
    code: string;
    name: string;
    currentStock: number;
    reorderLevel: number;
    unitCode: string;
  }[] = [];

  for (const mat of materials) {
    const qty = d(mat.currentStock);
    const val = qty.times(d(mat.averageCost));
    totalRawMaterialValue = add(totalRawMaterialValue, val);
    totalStockUnits = add(totalStockUnits, qty);
    if (qty.lessThanOrEqualTo(d(mat.reorderLevel))) {
      lowStockAlerts.push({
        id: mat.id,
        code: mat.code,
        name: mat.name,
        currentStock: qty.toNumber(),
        reorderLevel: d(mat.reorderLevel).toNumber(),
        unitCode: mat.unitCode,
      });
    }
  }

  // Production summary & chart data
  let totalPlannedPieces = 0;
  let totalCompletedPieces = 0;
  const prodByCategoryMap = new Map<string, { category: string; planned: number; completed: number }>();

  for (const b of batches) {
    totalPlannedPieces += b.plannedQty;
    totalCompletedPieces += b.completedQty;
    const catName = b.category.name;
    const existing = prodByCategoryMap.get(catName) ?? {
      category: catName,
      planned: 0,
      completed: 0,
    };
    existing.planned += b.plannedQty;
    existing.completed += b.completedQty;
    prodByCategoryMap.set(catName, existing);
  }

  // Expense category breakdown
  const expCatMap = new Map<string, number>();
  for (const exp of periodExpenses) {
    const prev = expCatMap.get(exp.category.name) ?? 0;
    expCatMap.set(exp.category.name, round2(add(prev, exp.amount)).toNumber());
  }
  const expenseCategoryBreakdown = Array.from(expCatMap.entries())
    .map(([name, amount]) => ({ name, amount }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 8);

  // Last 6 months Income vs Expense trend (single batched query)
  const sixMonthsStart = new Date(Date.UTC(y, m - 6, 1, 0, 0, 0));
  const sixMonthsEnd = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
  const trendLines = await prisma.journalLine.findMany({
    where: {
      journalEntry: {
        entryDate: { gte: sixMonthsStart, lte: sixMonthsEnd },
      },
      account: { type: { in: ["INCOME", "EXPENSE"] }, isActive: true },
    },
    select: {
      debit: true,
      credit: true,
      account: { select: { type: true } },
      journalEntry: { select: { entryDate: true } },
    },
  });

  const bucketMap = new Map<string, { income: ReturnType<typeof d>; expenses: ReturnType<typeof d> }>();
  for (let i = 5; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - 1 - i, 1));
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
    bucketMap.set(key, { income: d(0), expenses: d(0) });
  }

  for (const line of trendLines) {
    const dt = line.journalEntry.entryDate;
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
    const bucket = bucketMap.get(key);
    if (!bucket) continue;
    if (line.account.type === "INCOME") {
      bucket.income = add(bucket.income, line.credit).minus(d(line.debit));
    } else {
      bucket.expenses = add(bucket.expenses, line.debit).minus(d(line.credit));
    }
  }

  const monthlyTrend: { label: string; income: number; expenses: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - 1 - i, 1));
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
    const bucket = bucketMap.get(key)!;
    const label = dt.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
    monthlyTrend.push({
      label,
      income: round2(bucket.income).toNumber(),
      expenses: round2(bucket.expenses).toNumber(),
    });
  }

  const recentTransactions = recentJournals.map((j) => {
    const amount = j.lines.reduce((s, l) => add(s, l.debit), d(0));
    return {
      id: j.id,
      voucherNumber: j.voucherNumber,
      voucherType: j.voucherType,
      entryDate: j.entryDate,
      description: j.description,
      amount: round2(amount).toNumber(),
      isReversed: j.isReversed,
    };
  });

  return NextResponse.json({
    range: { startDate, endDate, preset },
    kpis: {
      todayIncome: todayPnl.totalIncome,
      todayExpenses: todayPnl.totalExpenses,
      monthlyIncome: monthlyPnl.totalIncome,
      monthlyExpenses: monthlyPnl.totalExpenses,
      periodIncome: periodPnl.totalIncome,
      periodExpenses: periodPnl.totalExpenses,
      netProfitLoss: periodPnl.netProfit,
      cashBalance: liquidBalances.cashBalance,
      bankBalance: liquidBalances.bankBalance,
      totalEmployeeSalary: round2(payrollsForMonth._sum.netPayable ?? 0).toNumber(),
      totalRawMaterialValue: round2(totalRawMaterialValue).toNumber(),
      availableStockUnits: round2(totalStockUnits).toNumber(),
      activeMaterialCount: materials.length,
      totalProductionBatches: batches.length,
      totalCompletedPieces,
      totalPlannedPieces,
      pendingSupplierPayments: round2(pendingSuppliers._sum.outstandingAmount ?? 0).toNumber(),
      pendingCustomerPayments: round2(pendingCustomers._sum.outstandingAmount ?? 0).toNumber(),
      pendingJobWorkPayments: round2(pendingJobWorks._sum.outstandingAmount ?? 0).toNumber(),
      upcomingMaintenanceCount: upcomingMachines.length,
    },
    charts: {
      incomeVsExpense: monthlyTrend,
      productionByCategory: Array.from(prodByCategoryMap.values()),
      expenseCategoryBreakdown,
    },
    lowStockAlerts,
    upcomingMachines,
    recentTransactions,
  });
}
