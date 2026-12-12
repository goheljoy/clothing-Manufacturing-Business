import Decimal from "decimal.js";
import { computeAccountBalance } from "./accounting";
import { add, round2, sub, toMoneyNumber } from "./decimal";
import { prisma } from "./prisma";

export interface AccountBalanceRow {
  accountId: string;
  code: string;
  name: string;
  type: "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
  subType: string;
  debitTotal: number;
  creditTotal: number;
  netBalance: number;
  side: "DEBIT" | "CREDIT";
}

export async function getTrialBalance(asOfDate?: Date): Promise<{
  rows: AccountBalanceRow[];
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
}> {
  const accounts = await prisma.account.findMany({
    where: { isActive: true },
    orderBy: { code: "asc" },
  });

  const lineAggs = await prisma.journalLine.groupBy({
    by: ["accountId"],
    where: asOfDate
      ? { journalEntry: { entryDate: { lte: asOfDate } } }
      : undefined,
    _sum: { debit: true, credit: true },
  });

  const aggMap = new Map(
    lineAggs.map((a) => [
      a.accountId,
      { debit: a._sum.debit ?? 0, credit: a._sum.credit ?? 0 },
    ])
  );

  const rows: AccountBalanceRow[] = [];
  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);

  for (const acc of accounts) {
    const agg = aggMap.get(acc.id) ?? { debit: 0, credit: 0 };
    const computed = computeAccountBalance(acc, agg.debit, agg.credit, true);
    if (computed.side === "DEBIT") {
      totalDebit = add(totalDebit, computed.netBalance);
    } else {
      totalCredit = add(totalCredit, computed.netBalance);
    }
    rows.push({
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      type: acc.type,
      subType: acc.subType,
      debitTotal: toMoneyNumber(computed.debitTotal),
      creditTotal: toMoneyNumber(computed.creditTotal),
      netBalance: toMoneyNumber(computed.netBalance),
      side: computed.side,
    });
  }

  const dr = round2(totalDebit);
  const cr = round2(totalCredit);

  return {
    rows,
    totalDebit: dr.toNumber(),
    totalCredit: cr.toNumber(),
    isBalanced: dr.equals(cr),
  };
}

export interface ProfitAndLossReport {
  incomeAccounts: { code: string; name: string; subType: string; amount: number }[];
  cogsAccounts: { code: string; name: string; subType: string; amount: number }[];
  directExpenseAccounts: { code: string; name: string; subType: string; amount: number }[];
  operatingExpenseAccounts: { code: string; name: string; subType: string; amount: number }[];
  totalIncome: number;
  totalCogs: number;
  grossProfit: number;
  totalDirectExpenses: number;
  totalOperatingExpenses: number;
  totalExpenses: number;
  netProfit: number;
}

/**
 * Accrual Profit & Loss Statement:
 * Separates Capital, Loans, Fixed Assets & Drawings (Equity/Liability/Asset) from Revenue & Expenses.
 */
export async function getProfitAndLoss(
  startDate: Date,
  endDate: Date
): Promise<ProfitAndLossReport> {
  const accounts = await prisma.account.findMany({
    where: { type: { in: ["INCOME", "EXPENSE"] }, isActive: true },
    orderBy: { code: "asc" },
  });

  const lineAggs = await prisma.journalLine.groupBy({
    by: ["accountId"],
    where: {
      journalEntry: {
        entryDate: { gte: startDate, lte: endDate },
      },
      account: { type: { in: ["INCOME", "EXPENSE"] } },
    },
    _sum: { debit: true, credit: true },
  });

  const aggMap = new Map(
    lineAggs.map((a) => [
      a.accountId,
      { debit: a._sum.debit ?? 0, credit: a._sum.credit ?? 0 },
    ])
  );

  const incomeAccounts: ProfitAndLossReport["incomeAccounts"] = [];
  const cogsAccounts: ProfitAndLossReport["cogsAccounts"] = [];
  const directExpenseAccounts: ProfitAndLossReport["directExpenseAccounts"] = [];
  const operatingExpenseAccounts: ProfitAndLossReport["operatingExpenseAccounts"] = [];

  let totalIncome = new Decimal(0);
  let totalCogs = new Decimal(0);
  let totalDirect = new Decimal(0);
  let totalOperating = new Decimal(0);

  for (const acc of accounts) {
    const agg = aggMap.get(acc.id) ?? { debit: 0, credit: 0 };
    if (acc.type === "INCOME") {
      // Income increases on credit, decreases on debit (returns/reversals)
      const amt = round2(sub(agg.credit, agg.debit));
      totalIncome = add(totalIncome, amt);
      incomeAccounts.push({ code: acc.code, name: acc.name, subType: acc.subType, amount: amt.toNumber() });
    } else {
      // Expense increases on debit, decreases on credit
      const amt = round2(sub(agg.debit, agg.credit));
      if (acc.subType === "COGS") {
        totalCogs = add(totalCogs, amt);
        cogsAccounts.push({ code: acc.code, name: acc.name, subType: acc.subType, amount: amt.toNumber() });
      } else if (acc.subType === "DIRECT_EXPENSE") {
        totalDirect = add(totalDirect, amt);
        directExpenseAccounts.push({ code: acc.code, name: acc.name, subType: acc.subType, amount: amt.toNumber() });
      } else {
        totalOperating = add(totalOperating, amt);
        operatingExpenseAccounts.push({ code: acc.code, name: acc.name, subType: acc.subType, amount: amt.toNumber() });
      }
    }
  }

  const grossProfit = round2(sub(totalIncome, add(totalCogs, totalDirect)));
  const totalExpenses = round2(add(totalCogs, totalDirect, totalOperating));
  const netProfit = round2(sub(totalIncome, totalExpenses));

  return {
    incomeAccounts,
    cogsAccounts,
    directExpenseAccounts,
    operatingExpenseAccounts,
    totalIncome: round2(totalIncome).toNumber(),
    totalCogs: round2(totalCogs).toNumber(),
    grossProfit: grossProfit.toNumber(),
    totalDirectExpenses: round2(totalDirect).toNumber(),
    totalOperatingExpenses: round2(totalOperating).toNumber(),
    totalExpenses: totalExpenses.toNumber(),
    netProfit: netProfit.toNumber(),
  };
}

export async function getBalanceSheet(asOfDate: Date) {
  const tb = await getTrialBalance(asOfDate);

  const assets = tb.rows
    .filter((r) => r.type === "ASSET")
    .map((r) => ({
      ...r,
      balance: r.side === "DEBIT" ? r.netBalance : -r.netBalance,
    }));

  const liabilities = tb.rows
    .filter((r) => r.type === "LIABILITY")
    .map((r) => ({
      ...r,
      balance: r.side === "CREDIT" ? r.netBalance : -r.netBalance,
    }));

  const equity = tb.rows
    .filter((r) => r.type === "EQUITY")
    .map((r) => ({
      ...r,
      // Drawings have DEBIT normal balance so they reduce equity
      balance: r.side === "CREDIT" ? r.netBalance : -r.netBalance,
    }));

  // Retained / Current Net Profit from all Income - Expense up to asOfDate
  const pnl = await getProfitAndLoss(new Date("2000-01-01T00:00:00.000Z"), asOfDate);

  const totalAssets = round2(assets.reduce((s, a) => add(s, a.balance), new Decimal(0))).toNumber();
  const totalLiabilities = round2(liabilities.reduce((s, a) => add(s, a.balance), new Decimal(0))).toNumber();
  const totalEquityAccounts = round2(equity.reduce((s, a) => add(s, a.balance), new Decimal(0))).toNumber();
  const totalEquity = round2(add(totalEquityAccounts, pnl.netProfit)).toNumber();
  const totalLiabilitiesAndEquity = round2(add(totalLiabilities, totalEquity)).toNumber();

  return {
    assets,
    liabilities,
    equity,
    retainedEarnings: pnl.netProfit,
    totalAssets,
    totalLiabilities,
    totalEquity,
    totalLiabilitiesAndEquity,
    isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.01,
  };
}

export async function getCashAndBankBalances(asOfDate?: Date) {
  const cashBankAccounts = await prisma.account.findMany({
    where: { subType: { in: ["CASH", "BANK"] }, isActive: true },
    orderBy: { code: "asc" },
  });

  const lineAggs = await prisma.journalLine.groupBy({
    by: ["accountId"],
    where: {
      accountId: { in: cashBankAccounts.map((a) => a.id) },
      ...(asOfDate ? { journalEntry: { entryDate: { lte: asOfDate } } } : {}),
    },
    _sum: { debit: true, credit: true },
  });

  const aggMap = new Map(
    lineAggs.map((a) => [
      a.accountId,
      { debit: a._sum.debit ?? 0, credit: a._sum.credit ?? 0 },
    ])
  );

  let cashBalance = new Decimal(0);
  let bankBalance = new Decimal(0);
  const accounts = cashBankAccounts.map((acc) => {
    const agg = aggMap.get(acc.id) ?? { debit: 0, credit: 0 };
    const comp = computeAccountBalance(acc, agg.debit, agg.credit, true);
    const signed = comp.side === "DEBIT" ? comp.netBalance : comp.netBalance.negated();
    if (acc.subType === "CASH") cashBalance = add(cashBalance, signed);
    if (acc.subType === "BANK") bankBalance = add(bankBalance, signed);
    return {
      id: acc.id,
      code: acc.code,
      name: acc.name,
      subType: acc.subType,
      balance: round2(signed).toNumber(),
    };
  });

  return {
    cashBalance: round2(cashBalance).toNumber(),
    bankBalance: round2(bankBalance).toNumber(),
    totalLiquid: round2(add(cashBalance, bankBalance)).toNumber(),
    accounts,
  };
}

export async function getCashFlowReport(startDate: Date, endDate: Date) {
  const cashBankAccounts = await prisma.account.findMany({
    where: { subType: { in: ["CASH", "BANK"] }, isActive: true },
  });
  const cashIds = cashBankAccounts.map((a) => a.id);

  // Opening liquid balance before startDate
  const beforeStart = new Date(startDate.getTime() - 1);
  const opening = await getCashAndBankBalances(beforeStart);
  const closing = await getCashAndBankBalances(endDate);

  const lines = await prisma.journalLine.findMany({
    where: {
      accountId: { in: cashIds },
      journalEntry: { entryDate: { gte: startDate, lte: endDate } },
    },
    include: {
      journalEntry: {
        select: {
          id: true,
          voucherNumber: true,
          voucherType: true,
          entryDate: true,
          description: true,
        },
      },
      account: { select: { name: true, subType: true } },
    },
    orderBy: { journalEntry: { entryDate: "asc" } },
  });

  let inflows = new Decimal(0);
  let outflows = new Decimal(0);
  const items = lines
    .filter((l) => l.journalEntry.voucherType !== "CONTRA") // Contra moves cash<->bank without changing net liquid cash
    .map((l) => {
      const dr = round2(l.debit);
      const cr = round2(l.credit);
      inflows = add(inflows, dr);
      outflows = add(outflows, cr);
      return {
        date: l.journalEntry.entryDate,
        voucherNumber: l.journalEntry.voucherNumber,
        voucherType: l.journalEntry.voucherType,
        accountName: l.account.name,
        description: l.narration || l.journalEntry.description,
        inflow: dr.toNumber(),
        outflow: cr.toNumber(),
      };
    });

  return {
    openingCashBank: opening.totalLiquid,
    totalInflows: round2(inflows).toNumber(),
    totalOutflows: round2(outflows).toNumber(),
    netCashChange: round2(sub(inflows, outflows)).toNumber(),
    closingCashBank: closing.totalLiquid,
    items,
  };
}
