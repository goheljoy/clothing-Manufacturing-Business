import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, round2, sub, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const createPaymentSchema = z.object({
  paymentDate: z.string(),
  direction: z.enum(["INBOUND", "OUTBOUND", "CONTRA"]),
  partyId: z.string().optional().nullable(),
  saleId: z.string().optional().nullable(),
  purchaseId: z.string().optional().nullable(),
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"]),
  accountId: z.string().min(1),
  contraAccountId: z.string().optional().nullable(),
  referenceNumber: z.string().max(100).optional().nullable(),
  notes: z.string().max(300).optional().nullable(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "viewAccounts");
  if ("error" in auth) return auth.error;

  const payments = await prisma.payment.findMany({
    include: {
      party: { select: { name: true, partyType: true } },
      sale: { select: { invoiceNumber: true } },
      purchase: { select: { purchaseNumber: true } },
      jobWork: { select: { jobNumber: true } },
    },
    orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
    take: 200,
  });

  return NextResponse.json({
    payments: payments.map((p) => ({
      ...p,
      amount: d(p.amount).toNumber(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageSalesPurchases");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = createPaymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid payment" }, { status: 400 });
  }

  const ipAddress = await getClientIp(req);

  try {
    const payment = await prisma.$transaction(async (tx) => {
      const pDate = toDbDate(parsed.data.paymentDate);
      const amt = round2(parsed.data.amount);
      const primaryAcc = await tx.account.findUnique({ where: { id: parsed.data.accountId } });
      if (!primaryAcc || !["CASH", "BANK"].includes(primaryAcc.subType)) {
        throw new Error("Please select a valid Cash or Bank account.");
      }

      const voucherNumber = await nextSimpleCode(
        tx,
        "payment",
        parsed.data.direction === "INBOUND"
          ? "RCP"
          : parsed.data.direction === "CONTRA"
          ? "CNT"
          : "PAYM"
      );

      // Handle Contra (Cash <-> Bank transfer)
      if (parsed.data.direction === "CONTRA") {
        if (!parsed.data.contraAccountId || parsed.data.contraAccountId === parsed.data.accountId) {
          throw new Error("Select a different destination Cash/Bank account for Contra transfer.");
        }
        const targetAcc = await tx.account.findUnique({ where: { id: parsed.data.contraAccountId } });
        if (!targetAcc || !["CASH", "BANK"].includes(targetAcc.subType)) {
          throw new Error("Invalid destination Cash/Bank account.");
        }
        const pmt = await tx.payment.create({
          data: {
            voucherNumber,
            paymentDate: pDate,
            direction: "CONTRA",
            amount: toMoneyString(amt),
            paymentMethod: parsed.data.paymentMethod,
            accountId: primaryAcc.id,
            contraAccountId: targetAcc.id,
            referenceNumber: parsed.data.referenceNumber || null,
            notes: parsed.data.notes || null,
            createdById: auth.user.id,
          },
        });
        await postJournalEntry(tx, {
          voucherType: "CONTRA",
          voucherPrefix: "CV",
          entryDate: pDate,
          description: `Contra transfer ${voucherNumber}: ${primaryAcc.name} -> ${targetAcc.name}`,
          referenceNumber: parsed.data.referenceNumber || null,
          sourceType: "PAYMENT",
          sourceId: pmt.id,
          createdById: auth.user.id,
          lines: [
            { accountId: targetAcc.id, debit: amt, narration: `Transferred from ${primaryAcc.name}` },
            { accountId: primaryAcc.id, credit: amt, narration: `Transferred to ${targetAcc.name}` },
          ],
        });
        return pmt;
      }

      let resolvedPartyId = parsed.data.partyId || null;

      // Update Sale if linked
      if (parsed.data.saleId) {
        const sale = await tx.sale.findUnique({ where: { id: parsed.data.saleId } });
        if (!sale) throw new Error("Sale invoice not found.");
        if (amt.greaterThan(d(sale.outstandingAmount))) {
          throw new Error(`Amount exceeds invoice outstanding ₹${toMoneyString(sale.outstandingAmount)}.`);
        }
        resolvedPartyId = sale.partyId;
        const newRec = round2(add(sale.receivedAmount, amt));
        const newOut = round2(sub(sale.outstandingAmount, amt));
        await tx.sale.update({
          where: { id: sale.id },
          data: {
            receivedAmount: toMoneyString(newRec),
            outstandingAmount: toMoneyString(newOut),
            status: newOut.isZero() ? "PAID" : "PARTIAL",
            updatedById: auth.user.id,
          },
        });
      }

      // Update Purchase if linked
      if (parsed.data.purchaseId) {
        const pur = await tx.purchase.findUnique({ where: { id: parsed.data.purchaseId } });
        if (!pur) throw new Error("Purchase bill not found.");
        if (amt.greaterThan(d(pur.outstandingAmount))) {
          throw new Error(`Amount exceeds purchase outstanding ₹${toMoneyString(pur.outstandingAmount)}.`);
        }
        resolvedPartyId = pur.partyId;
        const newPaid = round2(add(pur.paidAmount, amt));
        const newOut = round2(sub(pur.outstandingAmount, amt));
        await tx.purchase.update({
          where: { id: pur.id },
          data: {
            paidAmount: toMoneyString(newPaid),
            outstandingAmount: toMoneyString(newOut),
            status: newOut.isZero() ? "PAID" : "PARTIAL",
            updatedById: auth.user.id,
          },
        });
      }

      const pmt = await tx.payment.create({
        data: {
          voucherNumber,
          paymentDate: pDate,
          direction: parsed.data.direction,
          partyId: resolvedPartyId,
          saleId: parsed.data.saleId || null,
          purchaseId: parsed.data.purchaseId || null,
          amount: toMoneyString(amt),
          paymentMethod: parsed.data.paymentMethod,
          accountId: primaryAcc.id,
          referenceNumber: parsed.data.referenceNumber || null,
          notes: parsed.data.notes || null,
          createdById: auth.user.id,
        },
      });

      const arAcc = await getSystemAccountByCode(tx, "1100");
      const apAcc = await getSystemAccountByCode(tx, "2001");

      if (parsed.data.direction === "INBOUND") {
        await postJournalEntry(tx, {
          voucherType: "RECEIPT",
          voucherPrefix: "RV",
          entryDate: pDate,
          description: parsed.data.notes || `Receipt voucher ${voucherNumber}`,
          referenceNumber: parsed.data.referenceNumber || null,
          sourceType: "PAYMENT",
          sourceId: pmt.id,
          createdById: auth.user.id,
          lines: [
            { accountId: primaryAcc.id, partyId: resolvedPartyId, debit: amt },
            { accountId: arAcc.id, partyId: resolvedPartyId, credit: amt },
          ],
        });
      } else {
        await postJournalEntry(tx, {
          voucherType: "PAYMENT",
          voucherPrefix: "PV",
          entryDate: pDate,
          description: parsed.data.notes || `Payment voucher ${voucherNumber}`,
          referenceNumber: parsed.data.referenceNumber || null,
          sourceType: "PAYMENT",
          sourceId: pmt.id,
          createdById: auth.user.id,
          lines: [
            { accountId: apAcc.id, partyId: resolvedPartyId, debit: amt },
            { accountId: primaryAcc.id, partyId: resolvedPartyId, credit: amt },
          ],
        });
      }

      await logAudit(
        {
          userId: auth.user.id,
          action: "CREATE_PAYMENT",
          entityType: "Payment",
          entityId: pmt.id,
          summary: `Recorded ${parsed.data.direction} voucher ${voucherNumber} of ₹${toMoneyString(amt)}`,
          ipAddress,
        },
        tx
      );

      return pmt;
    });

    return NextResponse.json({ payment }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to record payment" },
      { status: 400 }
    );
  }
}
