import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { d, round2, sub, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const returnSchema = z.object({
  saleId: z.string().min(1),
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
      const sale = await tx.sale.findUnique({
        where: { id: parsed.data.saleId },
        include: { party: true },
      });
      if (!sale) throw new Error("Sale invoice not found.");

      const retAmt = round2(parsed.data.totalReturnAmount);
      const gstRev = round2(parsed.data.gstReversed);
      if (gstRev.greaterThan(retAmt)) throw new Error("GST reversed cannot exceed return amount.");
      if (retAmt.greaterThan(d(sale.totalAmount))) {
        throw new Error("Return amount cannot exceed invoice total.");
      }

      const returnNumber = await nextSimpleCode(tx, "saleReturn", "SRN");
      const rDate = toDbDate(parsed.data.returnDate);

      const saleReturn = await tx.saleReturn.create({
        data: {
          returnNumber,
          saleId: sale.id,
          returnDate: rDate,
          reason: parsed.data.reason,
          totalReturnAmount: toMoneyString(retAmt),
          gstReversed: toMoneyString(gstRev),
          createdById: auth.user.id,
        },
      });

      const newOut = d(sale.outstandingAmount).minus(retAmt);
      await tx.sale.update({
        where: { id: sale.id },
        data: {
          outstandingAmount: toMoneyString(newOut.greaterThan(0) ? newOut : 0),
          status: newOut.lessThanOrEqualTo(0) ? "PAID" : sale.status,
          updatedById: auth.user.id,
        },
      });

      const arAcc = await getSystemAccountByCode(tx, "1100");
      const salesAcc = await getSystemAccountByCode(tx, "4001");
      const gstOutAcc = await getSystemAccountByCode(tx, "2200");
      const netRev = round2(sub(retAmt, gstRev));

      const lines = [
        { accountId: salesAcc.id, partyId: sale.partyId, debit: netRev, narration: `Sales return ${returnNumber}` },
        { accountId: arAcc.id, partyId: sale.partyId, credit: retAmt, narration: `Credit note for ${sale.invoiceNumber}` },
      ];
      if (gstRev.greaterThan(0)) {
        lines.push({ accountId: gstOutAcc.id, partyId: sale.partyId, debit: gstRev, narration: `GST reversed ${returnNumber}` });
      }

      await postJournalEntry(tx, {
        voucherType: "SALES_RETURN",
        voucherPrefix: "SR",
        entryDate: rDate,
        description: `Sales Return ${returnNumber} against ${sale.invoiceNumber}`,
        sourceType: "SALE_RETURN",
        sourceId: saleReturn.id,
        createdById: auth.user.id,
        lines,
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "SALE_RETURN",
          entityType: "Sale",
          entityId: sale.id,
          summary: `Recorded sales return ${returnNumber} (₹${toMoneyString(retAmt)}) on ${sale.invoiceNumber}`,
          ipAddress,
        },
        tx
      );

      return saleReturn;
    });

    return NextResponse.json({ saleReturn: ret }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to record sales return" },
      { status: 400 }
    );
  }
}
