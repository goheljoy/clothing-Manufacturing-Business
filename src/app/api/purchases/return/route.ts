import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { d, div, round2, sub, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const returnSchema = z.object({
  purchaseId: z.string().min(1),
  materialId: z.string().min(1),
  quantity: z.coerce.number().positive(),
  returnDate: z.string(),
  totalReturnAmount: z.coerce.number().positive(),
  gstReversed: z.coerce.number().min(0).default(0),
  reason: z.string().trim().min(3).max(250),
});

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageSalesPurchases");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = returnSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }

  const ipAddress = await getClientIp(req);

  try {
    const ret = await prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.findUnique({
        where: { id: parsed.data.purchaseId },
        include: { party: true },
      });
      if (!purchase) throw new Error("Purchase bill not found.");

      const mat = await tx.material.findUnique({ where: { id: parsed.data.materialId } });
      if (!mat) throw new Error("Material not found.");

      const qty = d(parsed.data.quantity);
      const nextStock = sub(mat.currentStock, qty);
      if (nextStock.lessThan(0)) {
        throw new Error(`Insufficient stock of ${mat.name} to return ${qty.toNumber()} ${mat.unitCode}.`);
      }

      const retAmt = round2(parsed.data.totalReturnAmount);
      const gstRev = round2(parsed.data.gstReversed);
      const netInv = round2(sub(retAmt, gstRev));
      const returnNumber = await nextSimpleCode(tx, "purchaseReturn", "PRN");
      const rDate = toDbDate(parsed.data.returnDate);

      const purReturn = await tx.purchaseReturn.create({
        data: {
          returnNumber,
          purchaseId: purchase.id,
          materialId: mat.id,
          quantity: qty.toFixed(3),
          returnDate: rDate,
          reason: parsed.data.reason,
          totalReturnAmount: toMoneyString(retAmt),
          gstReversed: toMoneyString(gstRev),
          createdById: auth.user.id,
        },
      });

      await tx.material.update({
        where: { id: mat.id },
        data: { currentStock: nextStock.toFixed(3), version: { increment: 1 } },
      });

      await tx.stockMovement.create({
        data: {
          materialId: mat.id,
          movementType: "RETURN_OUT",
          quantity: qty.toFixed(3),
          unitRate: toMoneyString(div(netInv, qty)),
          totalValue: toMoneyString(netInv),
          balanceAfter: nextStock.toFixed(3),
          referenceType: "PURCHASE_RETURN",
          referenceId: purReturn.id,
          reason: `${returnNumber}: ${parsed.data.reason}`,
          movementDate: rDate,
          createdById: auth.user.id,
        },
      });

      const newOut = d(purchase.outstandingAmount).minus(retAmt);
      await tx.purchase.update({
        where: { id: purchase.id },
        data: {
          outstandingAmount: toMoneyString(newOut.greaterThan(0) ? newOut : 0),
          status: newOut.lessThanOrEqualTo(0) ? "PAID" : purchase.status,
          updatedById: auth.user.id,
        },
      });

      const apAcc = await getSystemAccountByCode(tx, "2001");
      const invAcc = await getSystemAccountByCode(tx, "1200");
      const gstInAcc = await getSystemAccountByCode(tx, "1400");

      const lines = [
        { accountId: apAcc.id, partyId: purchase.partyId, debit: retAmt, narration: `Debit note ${returnNumber}` },
        { accountId: invAcc.id, partyId: purchase.partyId, credit: netInv, narration: `Returned ${mat.name}` },
      ];
      if (gstRev.greaterThan(0)) {
        lines.push({ accountId: gstInAcc.id, partyId: purchase.partyId, credit: gstRev, narration: `GST reversed ${returnNumber}` });
      }

      await postJournalEntry(tx, {
        voucherType: "PURCHASE_RETURN",
        voucherPrefix: "PR",
        entryDate: rDate,
        description: `Purchase Return ${returnNumber} against ${purchase.purchaseNumber}`,
        sourceType: "PURCHASE_RETURN",
        sourceId: purReturn.id,
        createdById: auth.user.id,
        lines,
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "PURCHASE_RETURN",
          entityType: "Purchase",
          entityId: purchase.id,
          summary: `Recorded purchase return ${returnNumber} (₹${toMoneyString(retAmt)}) on ${purchase.purchaseNumber}`,
          ipAddress,
        },
        tx
      );

      return purReturn;
    });

    return NextResponse.json({ purchaseReturn: ret }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to record purchase return" },
      { status: 400 }
    );
  }
}
