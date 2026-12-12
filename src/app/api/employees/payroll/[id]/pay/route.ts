import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { d, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

const paySchema = z.object({
  paymentDate: z.string(),
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"]),
  accountId: z.string().min(1),
  referenceNumber: z.string().max(100).optional(),
  notes: z.string().max(300).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req, "managePayroll");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = await req.json();
  const parsed = paySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid payment details" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const payroll = await tx.payroll.findUnique({
        where: { id },
        include: { employee: true },
      });
      if (!payroll) throw new Error("Payroll record not found.");
      if (payroll.status === "PAID") {
        throw new Error(`Salary ${payroll.payrollNumber} is already paid. Duplicate salary payment prevented.`);
      }
      if (payroll.status === "CANCELLED") {
        throw new Error("Cancelled payroll cannot be paid.");
      }

      const payAmount = d(payroll.netPayable).minus(d(payroll.paidAmount));
      if (payAmount.lessThanOrEqualTo(0)) {
        throw new Error("No unpaid balance remaining on this payroll.");
      }

      const payAcc = await tx.account.findUnique({ where: { id: parsed.data.accountId } });
      if (!payAcc || !["CASH", "BANK"].includes(payAcc.subType)) {
        throw new Error("Please select a valid Cash or Bank account.");
      }

      // Optimistic concurrency lock via version check
      const lock = await tx.payroll.updateMany({
        where: {
          id: payroll.id,
          version: payroll.version,
          status: { in: ["UNPAID", "PARTIAL"] },
        },
        data: {
          paidAmount: toMoneyString(payroll.netPayable),
          status: "PAID",
          paidAt: toDbDate(parsed.data.paymentDate),
          paymentMethod: parsed.data.paymentMethod,
          paymentAccountId: payAcc.id,
          referenceNumber: parsed.data.referenceNumber ?? null,
          notes: parsed.data.notes ?? payroll.notes,
          version: { increment: 1 },
          updatedById: auth.user.id,
        },
      });

      if (lock.count === 0) {
        throw new Error("Concurrent salary payment detected. Please refresh and verify status.");
      }

      const salaryPayableAcc = await getSystemAccountByCode(tx, "2100");
      await postJournalEntry(tx, {
        voucherType: "PAYMENT",
        voucherPrefix: "PV",
        entryDate: toDbDate(parsed.data.paymentDate),
        description: `Salary payment ${payroll.payrollNumber} to ${payroll.employee.fullName}`,
        referenceNumber: parsed.data.referenceNumber ?? null,
        sourceType: "PAYROLL_PAYMENT",
        sourceId: payroll.id,
        createdById: auth.user.id,
        lines: [
          {
            accountId: salaryPayableAcc.id,
            employeeId: payroll.employeeId,
            debit: payAmount,
            narration: `Salary paid for ${payroll.month}/${payroll.year}`,
          },
          {
            accountId: payAcc.id,
            employeeId: payroll.employeeId,
            credit: payAmount,
            narration: `Paid via ${parsed.data.paymentMethod}`,
          },
        ],
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "PAY_SALARY",
          entityType: "Payroll",
          entityId: payroll.id,
          summary: `Paid salary ${payroll.payrollNumber} of ₹${toMoneyString(payAmount)} to ${payroll.employee.fullName}`,
          ipAddress,
        },
        tx
      );

      return tx.payroll.findUnique({ where: { id: payroll.id } });
    });

    return NextResponse.json({ payroll: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Salary payment failed" },
      { status: 400 }
    );
  }
}
