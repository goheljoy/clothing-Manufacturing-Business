import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { d, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const schema = z.object({
  employeeId: z.string().min(1),
  advanceDate: z.string(),
  amount: z.coerce.number().positive("Advance amount must be greater than zero"),
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"]),
  accountId: z.string().min(1),
  notes: z.string().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageEmployees");
  if ("error" in auth) return auth.error;

  const advances = await prisma.salaryAdvance.findMany({
    include: {
      employee: { select: { employeeCode: true, fullName: true } },
    },
    orderBy: { advanceDate: "desc" },
  });

  return NextResponse.json({
    advances: advances.map((a) => ({
      ...a,
      amount: d(a.amount).toNumber(),
      recoveredAmount: d(a.recoveredAmount).toNumber(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "managePayroll");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid salary advance input" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  try {
    const advance = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.findUnique({ where: { id: parsed.data.employeeId } });
      if (!emp) throw new Error("Employee not found.");

      const payAcc = await tx.account.findUnique({ where: { id: parsed.data.accountId } });
      if (!payAcc || !["CASH", "BANK"].includes(payAcc.subType)) {
        throw new Error("Please select a valid Cash or Bank account.");
      }

      const advanceAssetAcc = await getSystemAccountByCode(tx, "1300");
      const advanceNumber = await nextSimpleCode(tx, "advance", "ADV");
      const advDate = toDbDate(parsed.data.advanceDate);

      const created = await tx.salaryAdvance.create({
        data: {
          advanceNumber,
          employeeId: emp.id,
          advanceDate: advDate,
          amount: toMoneyString(parsed.data.amount),
          paymentMethod: parsed.data.paymentMethod,
          accountId: payAcc.id,
          notes: parsed.data.notes ?? null,
          status: "OPEN",
          createdById: auth.user.id,
        },
      });

      // Double-entry: Dr Employee Salary Advances (Asset), Cr Cash/Bank
      await postJournalEntry(tx, {
        voucherType: "PAYMENT",
        voucherPrefix: "PV",
        entryDate: advDate,
        description: `Salary advance ${advanceNumber} to ${emp.fullName} (${emp.employeeCode})`,
        sourceType: "SALARY_ADVANCE",
        sourceId: created.id,
        createdById: auth.user.id,
        lines: [
          {
            accountId: advanceAssetAcc.id,
            employeeId: emp.id,
            debit: parsed.data.amount,
            narration: `Advance issued to ${emp.fullName}`,
          },
          {
            accountId: payAcc.id,
            employeeId: emp.id,
            credit: parsed.data.amount,
            narration: `Paid via ${parsed.data.paymentMethod}`,
          },
        ],
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "CREATE",
          entityType: "SalaryAdvance",
          entityId: created.id,
          summary: `Issued salary advance ${advanceNumber} of ₹${toMoneyString(parsed.data.amount)} to ${emp.fullName}`,
          newData: created,
          ipAddress,
        },
        tx
      );

      return created;
    });

    return NextResponse.json({ advance }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to issue salary advance" },
      { status: 400 }
    );
  }
}
