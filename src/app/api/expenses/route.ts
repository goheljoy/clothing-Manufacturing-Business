import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { d, round2, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const createExpenseSchema = z.object({
  expenseDate: z.string(),
  categoryId: z.string().min(1),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  paidTo: z.string().trim().min(1).max(120),
  partyId: z.string().optional().nullable(),
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE", "CREDIT"]),
  accountId: z.string().optional().nullable(),
  referenceNumber: z.string().max(100).optional(),
  description: z.string().max(400).optional(),
  receiptFileId: z.string().optional().nullable(),
});

const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  accountId: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageExpenses");
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const start = searchParams.get("start");
  const end = searchParams.get("end");
  const categoryId = searchParams.get("categoryId");
  const page = Math.max(1, Number(searchParams.get("page") || "1"));
  const limit = Math.min(100, Math.max(10, Number(searchParams.get("limit") || "50")));
  const where = {
    ...(categoryId ? { categoryId } : {}),
    ...(start && end ? { expenseDate: { gte: toDbDate(start), lte: toDbDate(end) } } : {}),
  };

  const [total, expenses, categories, accounts, parties] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.findMany({
      where,
      include: {
        category: true,
        party: { select: { id: true, name: true } },
      },
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.expenseCategory.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.account.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
    }),
    prisma.party.findMany({
      where: { isActive: true },
      select: { id: true, name: true, partyType: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return NextResponse.json({
    expenses: expenses.map((e) => ({
      ...e,
      amount: d(e.amount).toNumber(),
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    categories,
    cashBankAccounts: accounts.filter((a) => ["CASH", "BANK"].includes(a.subType)),
    expenseAccounts: accounts.filter((a) => a.type === "EXPENSE"),
    parties,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageExpenses");
  if ("error" in auth) return auth.error;

  const body = await req.json();

  // Handle adding custom expense category
  if (body.action === "CREATE_CATEGORY") {
    const parsedCat = createCategorySchema.safeParse(body);
    if (!parsedCat.success) {
      return NextResponse.json({ error: "Invalid category name" }, { status: 400 });
    }
    const existing = await prisma.expenseCategory.findUnique({
      where: { name: parsedCat.data.name },
    });
    if (existing) {
      return NextResponse.json({ error: "Expense category already exists." }, { status: 400 });
    }
    const defaultExpAcc = await prisma.account.findUnique({ where: { code: "5230" } });
    const accountId = parsedCat.data.accountId || defaultExpAcc?.id;
    if (!accountId) {
      return NextResponse.json({ error: "Default expense account not found." }, { status: 400 });
    }
    const createdCat = await prisma.expenseCategory.create({
      data: { name: parsedCat.data.name, accountId, isDefault: false },
    });
    return NextResponse.json({ category: createdCat }, { status: 201 });
  }

  const parsed = createExpenseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid expense entry" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const cat = await tx.expenseCategory.findUnique({ where: { id: parsed.data.categoryId } });
      if (!cat) throw new Error("Expense category not found.");

      const apAcc = await getSystemAccountByCode(tx, "2001");
      let creditAccountId = apAcc.id;

      if (parsed.data.paymentMethod !== "CREDIT") {
        if (!parsed.data.accountId) {
          throw new Error("Please select Cash or Bank account for payment.");
        }
        const payAcc = await tx.account.findUnique({ where: { id: parsed.data.accountId } });
        if (!payAcc || !["CASH", "BANK"].includes(payAcc.subType)) {
          throw new Error("Invalid Cash/Bank account selected.");
        }
        creditAccountId = payAcc.id;
      }

      const expenseNumber = await nextSimpleCode(tx, "expense", "EXP");
      const expDate = toDbDate(parsed.data.expenseDate);
      const amt = round2(parsed.data.amount);

      const expense = await tx.expense.create({
        data: {
          expenseNumber,
          expenseDate: expDate,
          categoryId: cat.id,
          amount: toMoneyString(amt),
          paidTo: parsed.data.paidTo,
          partyId: parsed.data.partyId || null,
          paymentMethod: parsed.data.paymentMethod,
          accountId: creditAccountId,
          referenceNumber: parsed.data.referenceNumber ?? null,
          description: parsed.data.description ?? null,
          receiptFileId: parsed.data.receiptFileId ?? null,
          status: "APPROVED",
          createdById: auth.user.id,
          updatedById: auth.user.id,
        },
        include: { category: true },
      });

      await postJournalEntry(tx, {
        voucherType: "EXPENSE",
        voucherPrefix: "EX",
        entryDate: expDate,
        description: `${cat.name}: ${parsed.data.paidTo}${parsed.data.description ? ` - ${parsed.data.description}` : ""}`,
        referenceNumber: parsed.data.referenceNumber ?? expenseNumber,
        sourceType: "EXPENSE",
        sourceId: expense.id,
        createdById: auth.user.id,
        lines: [
          {
            accountId: cat.accountId,
            partyId: parsed.data.partyId ?? null,
            debit: amt,
            narration: `${expenseNumber} (${cat.name})`,
          },
          {
            accountId: creditAccountId,
            partyId: parsed.data.partyId ?? null,
            credit: amt,
            narration: `Paid via ${parsed.data.paymentMethod}`,
          },
        ],
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "CREATE",
          entityType: "Expense",
          entityId: expense.id,
          summary: `Recorded expense ${expenseNumber} (${cat.name}) ₹${toMoneyString(amt)} to ${parsed.data.paidTo}`,
          newData: expense,
          ipAddress,
        },
        tx
      );

      return expense;
    });

    return NextResponse.json({ expense: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save expense" },
      { status: 400 }
    );
  }
}
