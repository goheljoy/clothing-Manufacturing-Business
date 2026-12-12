import { AccountSubType, AccountType, NormalBalance, Prisma, VoucherType } from "@prisma/client";
import Decimal from "decimal.js";
import { add, d, isBalanced, round2, sub, toMoneyString } from "./decimal";
import { nextVoucherNumber } from "./sequences";

export interface JournalLineInput {
  accountId: string;
  partyId?: string | null;
  employeeId?: string | null;
  debit?: Decimal | string | number;
  credit?: Decimal | string | number;
  narration?: string | null;
}

export interface PostJournalInput {
  voucherType: VoucherType;
  voucherPrefix?: string;
  entryDate: Date;
  description: string;
  referenceNumber?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  createdById?: string | null;
  lines: JournalLineInput[];
}

export const SYSTEM_ACCOUNTS: {
  code: string;
  name: string;
  type: AccountType;
  subType: AccountSubType;
  openingBalanceType: NormalBalance;
}[] = [
  { code: "1001", name: "Cash in Hand", type: "ASSET", subType: "CASH", openingBalanceType: "DEBIT" },
  { code: "1002", name: "Primary Bank Account", type: "ASSET", subType: "BANK", openingBalanceType: "DEBIT" },
  { code: "1100", name: "Accounts Receivable (Customers)", type: "ASSET", subType: "ACCOUNTS_RECEIVABLE", openingBalanceType: "DEBIT" },
  { code: "1200", name: "Raw Material Inventory", type: "ASSET", subType: "INVENTORY", openingBalanceType: "DEBIT" },
  { code: "1210", name: "Work in Progress (WIP)", type: "ASSET", subType: "WIP", openingBalanceType: "DEBIT" },
  { code: "1220", name: "Finished Goods Inventory", type: "ASSET", subType: "FINISHED_GOODS", openingBalanceType: "DEBIT" },
  { code: "1300", name: "Employee Salary Advances", type: "ASSET", subType: "EMPLOYEE_ADVANCE", openingBalanceType: "DEBIT" },
  { code: "1400", name: "GST Input Tax Credit", type: "ASSET", subType: "GST_INPUT", openingBalanceType: "DEBIT" },
  { code: "1500", name: "Plant & Machinery (Fixed Assets)", type: "ASSET", subType: "FIXED_ASSET", openingBalanceType: "DEBIT" },

  { code: "2001", name: "Accounts Payable (Suppliers & Contractors)", type: "LIABILITY", subType: "ACCOUNTS_PAYABLE", openingBalanceType: "CREDIT" },
  { code: "2100", name: "Salary Payable", type: "LIABILITY", subType: "SALARY_PAYABLE", openingBalanceType: "CREDIT" },
  { code: "2200", name: "GST Output Payable", type: "LIABILITY", subType: "GST_OUTPUT", openingBalanceType: "CREDIT" },
  { code: "2300", name: "Business Loans", type: "LIABILITY", subType: "LOAN", openingBalanceType: "CREDIT" },

  { code: "3001", name: "Owner Capital", type: "EQUITY", subType: "CAPITAL", openingBalanceType: "CREDIT" },
  { code: "3002", name: "Owner Drawings / Withdrawals", type: "EQUITY", subType: "DRAWINGS", openingBalanceType: "DEBIT" },

  { code: "4001", name: "Garment Sales Revenue", type: "INCOME", subType: "SALES_REVENUE", openingBalanceType: "CREDIT" },
  { code: "4002", name: "Other Operating Income", type: "INCOME", subType: "OTHER_INCOME", openingBalanceType: "CREDIT" },

  { code: "5001", name: "Cost of Goods Sold / Raw Material Consumed", type: "EXPENSE", subType: "COGS", openingBalanceType: "DEBIT" },
  { code: "5100", name: "Employee Salaries & Wages", type: "EXPENSE", subType: "DIRECT_EXPENSE", openingBalanceType: "DEBIT" },
  { code: "5110", name: "Job Work & Contractor Charges", type: "EXPENSE", subType: "DIRECT_EXPENSE", openingBalanceType: "DEBIT" },
  { code: "5120", name: "Porter, Loading & Transportation", type: "EXPENSE", subType: "DIRECT_EXPENSE", openingBalanceType: "DEBIT" },
  { code: "5130", name: "Packaging Expenses", type: "EXPENSE", subType: "DIRECT_EXPENSE", openingBalanceType: "DEBIT" },
  { code: "5200", name: "Machine Repair & Maintenance", type: "EXPENSE", subType: "OPERATING_EXPENSE", openingBalanceType: "DEBIT" },
  { code: "5210", name: "Electricity & Water Expenses", type: "EXPENSE", subType: "OPERATING_EXPENSE", openingBalanceType: "DEBIT" },
  { code: "5220", name: "Factory Rent", type: "EXPENSE", subType: "OPERATING_EXPENSE", openingBalanceType: "DEBIT" },
  { code: "5230", name: "Office, Tea, Stationery & Misc Expenses", type: "EXPENSE", subType: "OPERATING_EXPENSE", openingBalanceType: "DEBIT" },
];

export async function getSystemAccountByCode(
  tx: Prisma.TransactionClient,
  code: string
) {
  const acc = await tx.account.findUnique({ where: { code } });
  if (!acc) {
    throw new Error(`Required system account ${code} not found. Run seed or account initialization.`);
  }
  return acc;
}

/**
 * Posts a strictly balanced double-entry JournalEntry inside an existing DB transaction.
 * Rejects unbalanced entries, zero-amount entries, and duplicate (sourceType, sourceId) postings.
 */
export async function postJournalEntry(
  tx: Prisma.TransactionClient,
  input: PostJournalInput
) {
  const cleanedLines = input.lines
    .map((l) => ({
      accountId: l.accountId,
      partyId: l.partyId ?? null,
      employeeId: l.employeeId ?? null,
      debit: round2(l.debit ?? 0),
      credit: round2(l.credit ?? 0),
      narration: l.narration ?? null,
    }))
    .filter((l) => l.debit.greaterThan(0) || l.credit.greaterThan(0));

  if (cleanedLines.length < 2) {
    throw new Error("A journal entry requires at least two non-zero lines.");
  }

  for (const line of cleanedLines) {
    if (line.debit.greaterThan(0) && line.credit.greaterThan(0)) {
      throw new Error("A single journal line cannot have both debit and credit values.");
    }
    if (line.debit.lessThan(0) || line.credit.lessThan(0)) {
      throw new Error("Journal debit and credit values cannot be negative.");
    }
  }

  const debits = cleanedLines.map((l) => l.debit);
  const credits = cleanedLines.map((l) => l.credit);

  if (!isBalanced(debits, credits)) {
    const totalDr = toMoneyString(add(...debits));
    const totalCr = toMoneyString(add(...credits));
    throw new Error(`Unbalanced journal entry rejected: Debit (${totalDr}) != Credit (${totalCr})`);
  }

  // Duplicate guard at application level in addition to DB unique constraint
  if (input.sourceType && input.sourceId) {
    const existing = await tx.journalEntry.findUnique({
      where: {
        sourceType_sourceId: {
          sourceType: input.sourceType,
          sourceId: input.sourceId,
        },
      },
    });
    if (existing) {
      throw new Error(
        `Duplicate accounting entry prevented for ${input.sourceType}:${input.sourceId} (${existing.voucherNumber})`
      );
    }
  }

  const prefixMap: Record<VoucherType, string> = {
    JOURNAL: "JV",
    PAYMENT: "PV",
    RECEIPT: "RV",
    CONTRA: "CV",
    SALES: "SV",
    SALES_RETURN: "SR",
    PURCHASE: "PU",
    PURCHASE_RETURN: "PR",
    EXPENSE: "EX",
    PAYROLL: "PY",
    JOB_WORK: "JW",
    TRANSPORT: "TR",
    MAINTENANCE: "MN",
    PRODUCTION: "PD",
    OPENING: "OP",
    REVERSAL: "REV",
  };

  const voucherNumber = await nextVoucherNumber(
    tx,
    input.voucherPrefix ?? prefixMap[input.voucherType] ?? "JV"
  );

  return tx.journalEntry.create({
    data: {
      voucherNumber,
      voucherType: input.voucherType,
      entryDate: input.entryDate,
      description: input.description,
      referenceNumber: input.referenceNumber ?? null,
      sourceType: input.sourceType ?? null,
      sourceId: input.sourceId ?? null,
      createdById: input.createdById ?? null,
      lines: {
        create: cleanedLines.map((l) => ({
          accountId: l.accountId,
          partyId: l.partyId,
          employeeId: l.employeeId,
          debit: toMoneyString(l.debit),
          credit: toMoneyString(l.credit),
          narration: l.narration,
        })),
      },
    },
    include: { lines: true },
  });
}

/**
 * Reverses a finalized JournalEntry by creating an exact opposite Reversal entry.
 * Preserves full financial audit history without deleting records.
 */
export async function reverseJournalEntry(
  tx: Prisma.TransactionClient,
  journalEntryId: string,
  reason: string,
  userId?: string | null
) {
  const original = await tx.journalEntry.findUnique({
    where: { id: journalEntryId },
    include: { lines: true },
  });

  if (!original) {
    throw new Error("Journal entry not found.");
  }
  if (original.isReversed) {
    throw new Error(`Journal entry ${original.voucherNumber} is already reversed.`);
  }

  const reversal = await postJournalEntry(tx, {
    voucherType: "REVERSAL",
    voucherPrefix: "REV",
    entryDate: new Date(),
    description: `Reversal of ${original.voucherNumber}: ${reason}`,
    referenceNumber: original.voucherNumber,
    sourceType: "REVERSAL_OF",
    sourceId: original.id,
    createdById: userId ?? null,
    lines: original.lines.map((line) => ({
      accountId: line.accountId,
      partyId: line.partyId,
      employeeId: line.employeeId,
      debit: line.credit,
      credit: line.debit,
      narration: `Reversal: ${line.narration ?? original.description}`,
    })),
  });

  await tx.journalEntry.update({
    where: { id: original.id },
    data: {
      isReversed: true,
      reversedEntryId: reversal.id,
      reversalReason: reason,
    },
  });

  return reversal;
}

/**
 * Computes net debit and credit totals & signed balance for an account.
 * For DEBIT-normal accounts (ASSET, EXPENSE, DRAWINGS), balance = OpeningDr + Debits - Credits.
 * For CREDIT-normal accounts (LIABILITY, EQUITY, INCOME), balance = OpeningCr + Credits - Debits.
 */
export function computeAccountBalance(
  account: {
    type: AccountType;
    openingBalance: Decimal.Value;
    openingBalanceType: NormalBalance;
  },
  periodDebits: Decimal.Value,
  periodCredits: Decimal.Value,
  includeOpening = true
): {
  debitTotal: Decimal;
  creditTotal: Decimal;
  netBalance: Decimal;
  side: NormalBalance;
} {
  const op = includeOpening ? d(account.openingBalance) : new Decimal(0);
  const opDr = account.openingBalanceType === "DEBIT" ? op : new Decimal(0);
  const opCr = account.openingBalanceType === "CREDIT" ? op : new Decimal(0);

  const debitTotal = round2(add(opDr, periodDebits));
  const creditTotal = round2(add(opCr, periodCredits));

  if (debitTotal.greaterThanOrEqualTo(creditTotal)) {
    return {
      debitTotal,
      creditTotal,
      netBalance: round2(sub(debitTotal, creditTotal)),
      side: "DEBIT",
    };
  }
  return {
    debitTotal,
    creditTotal,
    netBalance: round2(sub(creditTotal, debitTotal)),
    side: "CREDIT",
  };
}
