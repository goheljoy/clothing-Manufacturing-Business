import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, round2, sub, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const paySchema = z.object({
  paymentDate: z.string(),
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"]),
  accountId: z.string().min(1),
  referenceNumber: z.string().max(100).optional(),
  notes: z.string().max(300).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req, "manageJobWork");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = await req.json();
  const parsed = paySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }

  const ipAddress = await getClientIp(req);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const jw = await tx.jobWork.findUnique({
        where: { id },
        include: { party: true },
      });
      if (!jw) throw new Error("Job work not found.");

      const payAmt = round2(parsed.data.amount);
      if (payAmt.greaterThan(d(jw.outstandingAmount))) {
        throw new Error(
          `Payment (₹${toMoneyString(payAmt)}) exceeds outstanding job work balance (₹${toMoneyString(jw.outstandingAmount)}).`
        );
      }

      const payAcc = await tx.account.findUnique({ where: { id: parsed.data.accountId } });
      if (!payAcc || !["CASH", "BANK"].includes(payAcc.subType)) {
        throw new Error("Please select a valid Cash or Bank account.");
      }

      const voucherNumber = await nextSimpleCode(tx, "payment", "PAYM");
      const payDate = toDbDate(parsed.data.paymentDate);

      const payment = await tx.payment.create({
        data: {
          voucherNumber,
          paymentDate: payDate,
          direction: "OUTBOUND",
          partyId: jw.partyId,
          jobWorkId: jw.id,
          amount: toMoneyString(payAmt),
          paymentMethod: parsed.data.paymentMethod,
          accountId: payAcc.id,
          referenceNumber: parsed.data.referenceNumber ?? null,
          notes: parsed.data.notes ?? null,
          createdById: auth.user.id,
        },
      });

      const newPaid = round2(add(jw.paidAmount, payAmt));
      const newOut = round2(sub(jw.outstandingAmount, payAmt));

      await tx.jobWork.update({
        where: { id: jw.id },
        data: {
          paidAmount: toMoneyString(newPaid),
          outstandingAmount: toMoneyString(newOut),
          updatedById: auth.user.id,
        },
      });

      const apAcc = await getSystemAccountByCode(tx, "2001");
      await postJournalEntry(tx, {
        voucherType: "PAYMENT",
        voucherPrefix: "PV",
        entryDate: payDate,
        description: `Job work payment ${voucherNumber} to ${jw.party.name} (${jw.jobNumber})`,
        referenceNumber: parsed.data.referenceNumber ?? null,
        sourceType: "PAYMENT",
        sourceId: payment.id,
        createdById: auth.user.id,
        lines: [
          { accountId: apAcc.id, partyId: jw.partyId, debit: payAmt },
          { accountId: payAcc.id, partyId: jw.partyId, credit: payAmt },
        ],
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "PAY_JOB_WORK",
          entityType: "JobWork",
          entityId: jw.id,
          summary: `Paid ₹${toMoneyString(payAmt)} for job work ${jw.jobNumber}`,
          ipAddress,
        },
        tx
      );

      return payment;
    });

    return NextResponse.json({ payment: result }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Payment failed" },
      { status: 400 }
    );
  }
}
