import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { computeAccountBalance, postJournalEntry } from "@/lib/accounting";
import {
  getBalanceSheet,
  getCashAndBankBalances,
  getCashFlowReport,
  getProfitAndLoss,
  getTrialBalance,
} from "@/lib/accounting-reports";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { getDateRangePreset, toDbDate } from "@/lib/date";
import { d, round2, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

const createAccountSchema = z.object({
  action: z.literal("CREATE_ACCOUNT"),
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  type: z.enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]),
  subType: z.enum([
    "CASH",
    "BANK",
    "ACCOUNTS_RECEIVABLE",
    "ACCOUNTS_PAYABLE",
    "INVENTORY",
    "WIP",
    "FINISHED_GOODS",
    "EMPLOYEE_ADVANCE",
    "SALARY_PAYABLE",
    "GST_INPUT",
    "GST_OUTPUT",
    "FIXED_ASSET",
    "CAPITAL",
    "LOAN",
    "DRAWINGS",
    "SALES_REVENUE",
    "OTHER_INCOME",
    "COGS",
    "DIRECT_EXPENSE",
    "OPERATING_EXPENSE",
  ]),
  openingBalance: z.coerce.number().min(0).default(0),
  openingBalanceType: z.enum(["DEBIT", "CREDIT"]).default("DEBIT"),
  bankName: z.string().max(100).optional().nullable(),
  bankAccountNumber: z.string().max(50).optional().nullable(),
  bankIfsc: z.string().max(20).optional().nullable(),
});

const createJournalSchema = z.object({
  action: z.literal("CREATE_JOURNAL"),
  voucherType: z.enum(["JOURNAL", "CONTRA", "PAYMENT", "RECEIPT", "OPENING"]),
  entryDate: z.string(),
  description: z.string().trim().min(3).max(300),
  referenceNumber: z.string().max(100).optional().nullable(),
  lines: z
    .array(
      z.object({
        accountId: z.string().min(1),
        partyId: z.string().optional().nullable(),
        debit: z.coerce.number().min(0).default(0),
        credit: z.coerce.number().min(0).default(0),
        narration: z.string().max(200).optional().nullable(),
      })
    )
    .min(2),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "viewAccounts");
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const preset = (searchParams.get("preset") || "yearly") as
    | "daily"
    | "weekly"
    | "monthly"
    | "yearly"
    | "custom";
  const start = searchParams.get("start");
  const end = searchParams.get("end");
  const accountId = searchParams.get("accountId");

  const { startDate, endDate } = getDateRangePreset(preset, start, end);

  const [accounts, lineAggs, journalEntries, trialBalance, pnl, balanceSheet, cashFlow, liquid, ledgerLines] =
    await Promise.all([
      prisma.account.findMany({
        where: { isActive: true },
        orderBy: { code: "asc" },
      }),
      prisma.journalLine.groupBy({
        by: ["accountId"],
        _sum: { debit: true, credit: true },
      }),
      prisma.journalEntry.findMany({
        where: { entryDate: { gte: startDate, lte: endDate } },
        include: {
          lines: {
            include: {
              account: { select: { code: true, name: true } },
              party: { select: { name: true } },
            },
          },
        },
        orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
        take: 200,
      }),
      getTrialBalance(endDate),
      getProfitAndLoss(startDate, endDate),
      getBalanceSheet(endDate),
      getCashFlowReport(startDate, endDate),
      getCashAndBankBalances(),
      accountId
        ? prisma.journalLine.findMany({
            where: {
              accountId,
              journalEntry: { entryDate: { gte: startDate, lte: endDate } },
            },
            include: {
              journalEntry: {
                select: {
                  voucherNumber: true,
                  voucherType: true,
                  entryDate: true,
                  description: true,
                  isReversed: true,
                },
              },
              party: { select: { name: true } },
            },
            orderBy: { journalEntry: { entryDate: "asc" } },
          })
        : Promise.resolve([]),
    ]);

  const aggMap = new Map(
    lineAggs.map((a) => [a.accountId, { debit: a._sum.debit ?? 0, credit: a._sum.credit ?? 0 }])
  );

  const accountBalances = accounts.map((acc) => {
    const agg = aggMap.get(acc.id) ?? { debit: 0, credit: 0 };
    const comp = computeAccountBalance(acc, agg.debit, agg.credit, true);
    return {
      ...acc,
      openingBalance: d(acc.openingBalance).toNumber(),
      debitTotal: round2(comp.debitTotal).toNumber(),
      creditTotal: round2(comp.creditTotal).toNumber(),
      netBalance: round2(comp.netBalance).toNumber(),
      balanceSide: comp.side,
    };
  });

  return NextResponse.json({
    range: { startDate, endDate },
    accounts: accountBalances,
    liquid,
    journalEntries: journalEntries.map((j) => ({
      ...j,
      lines: j.lines.map((l) => ({
        ...l,
        debit: d(l.debit).toNumber(),
        credit: d(l.credit).toNumber(),
      })),
    })),
    ledgerLines: ledgerLines.map((l) => ({
      id: l.id,
      date: l.journalEntry.entryDate,
      voucherNumber: l.journalEntry.voucherNumber,
      voucherType: l.journalEntry.voucherType,
      description: l.narration || l.journalEntry.description,
      partyName: l.party?.name || null,
      debit: d(l.debit).toNumber(),
      credit: d(l.credit).toNumber(),
      isReversed: l.journalEntry.isReversed,
    })),
    trialBalance,
    pnl,
    balanceSheet,
    cashFlow,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageJournalEntries");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const ipAddress = await getClientIp(req);

  if (body.action === "CREATE_ACCOUNT") {
    const parsed = createAccountSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid account data" },
        { status: 400 }
      );
    }
    try {
      const account = await prisma.account.create({
        data: {
          code: parsed.data.code,
          name: parsed.data.name,
          type: parsed.data.type,
          subType: parsed.data.subType,
          openingBalance: toMoneyString(parsed.data.openingBalance),
          openingBalanceType: parsed.data.openingBalanceType,
          bankName: parsed.data.bankName || null,
          bankAccountNumber: parsed.data.bankAccountNumber || null,
          bankIfsc: parsed.data.bankIfsc || null,
          isSystem: false,
        },
      });
      await logAudit({
        userId: auth.user.id,
        action: "CREATE",
        entityType: "Account",
        entityId: account.id,
        summary: `Created ledger account ${account.code} - ${account.name}`,
        newData: account,
        ipAddress,
      });
      return NextResponse.json({ account }, { status: 201 });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Account code or name already exists" },
        { status: 400 }
      );
    }
  }

  const parsed = createJournalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid journal entry" },
      { status: 400 }
    );
  }

  try {
    const entry = await prisma.$transaction(async (tx) => {
      const je = await postJournalEntry(tx, {
        voucherType: parsed.data.voucherType,
        entryDate: toDbDate(parsed.data.entryDate),
        description: parsed.data.description,
        referenceNumber: parsed.data.referenceNumber || null,
        createdById: auth.user.id,
        lines: parsed.data.lines,
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "CREATE_JOURNAL",
          entityType: "JournalEntry",
          entityId: je.id,
          summary: `Posted ${je.voucherNumber}: ${je.description}`,
          newData: je,
          ipAddress,
        },
        tx
      );
      return je;
    });

    return NextResponse.json({ journalEntry: entry }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to post journal entry" },
      { status: 400 }
    );
  }
}
