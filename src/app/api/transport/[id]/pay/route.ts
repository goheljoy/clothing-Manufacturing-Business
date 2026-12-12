import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, round2, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const paySchema = z.object({
  paymentDate: z.string(),
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"]),
  accountId: z.string().min(1),
  referenceNumber: z.string().max(100).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req, "manageTransport");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = await req.json();
  const parsed = paySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid payment" }, { status: 400 });
  }

  const ipAddress = await getClientIp(req);

  try {
    const payment = await prisma.$transaction(async (tx) => {
      const tr = await tx.transportRecord.findUnique({ where: { id } });
      if (!tr) throw new Error("Transport record not found.");

      const outstanding = round2(d(tr.totalCost).minus(d(tr.paidAmount)));
      const payAmt = round2(parsed.data.amount);
      if (payAmt.greaterThan(outstanding)) {
        throw new Error(`Payment exceeds pending balance of ₹${toMoneyString(outstanding)}.`);
      }

      const payAcc = await tx.account.findUnique({ where: { id: parsed.data.accountId } });
      if (!payAcc || !["CASH", "BANK"].includes(payAcc.subType)) {
        throw new Error("Invalid Cash/Bank account.");
      }

      const voucherNumber = await nextSimpleCode(tx, "payment", "PAYM");
      const pDate = toDbDate(parsed.data.paymentDate);

      const pmt = await tx.payment.create({
        data: {
          voucherNumber,
          paymentDate: pDate,
          direction: "OUTBOUND",
          partyId: tr.partyId,
          transportId: tr.id,
          amount: toMoneyString(payAmt),
          paymentMethod: parsed.data.paymentMethod,
          accountId: payAcc.id,
          referenceNumber: parsed.data.referenceNumber ?? null,
          createdById: auth.user.id,
        },
      });

      const newPaid = round2(add(tr.paidAmount, payAmt));
      await tx.transportRecord.update({
        where: { id: tr.id },
        data: {
          paidAmount: toMoneyString(newPaid),
          paymentStatus: newPaid.equals(d(tr.totalCost)) ? "PAID" : "PARTIAL",
          updatedById: auth.user.id,
        },
      });

      const apAcc = await getSystemAccountByCode(tx, "2001");
      await postJournalEntry(tx, {
        voucherType: "PAYMENT",
        voucherPrefix: "PV",
        entryDate: pDate,
        description: `Transport settlement ${tr.transportNumber} - ${tr.providerName}`,
        sourceType: "PAYMENT",
        sourceId: pmt.id,
        createdById: auth.user.id,
        lines: [
          { accountId: apAcc.id, partyId: tr.partyId, debit: payAmt },
          { accountId: payAcc.id, partyId: tr.partyId, credit: payAmt },
        ],
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "PAY_TRANSPORT",
          entityType: "TransportRecord",
          entityId: tr.id,
          summary: `Paid ₹${toMoneyString(payAmt)} for transport ${tr.transportNumber}`,
          ipAddress,
        },
        tx
      );

      return pmt;
    });

    return NextResponse.json({ payment }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Payment failed" },
      { status: 400 }
    );
  }
}
