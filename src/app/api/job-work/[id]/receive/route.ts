import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, mul, round2, sub, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

const receiveSchema = z.object({
  receiptDate: z.string(),
  quantityReceived: z.coerce.number().min(0),
  rejectedQuantity: z.coerce.number().min(0).default(0),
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
  const parsed = receiveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }

  if (parsed.data.quantityReceived <= 0 && parsed.data.rejectedQuantity <= 0) {
    return NextResponse.json({ error: "Enter received or rejected quantity." }, { status: 400 });
  }

  const ipAddress = await getClientIp(req);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const jw = await tx.jobWork.findUnique({
        where: { id },
        include: { party: true },
      });
      if (!jw) throw new Error("Job work not found.");
      if (jw.status === "CANCELLED") throw new Error("Cancelled job work cannot receive items.");

      const totalIncoming = add(parsed.data.quantityReceived, parsed.data.rejectedQuantity);
      if (totalIncoming.greaterThan(d(jw.pendingQuantity))) {
        throw new Error(
          `Incoming quantity (${totalIncoming.toNumber()}) exceeds pending quantity (${d(jw.pendingQuantity).toNumber()}).`
        );
      }

      const recDate = toDbDate(parsed.data.receiptDate);
      const billAmount = round2(mul(parsed.data.quantityReceived, jw.ratePerPiece));

      const receipt = await tx.jobWorkReceipt.create({
        data: {
          jobWorkId: jw.id,
          receiptDate: recDate,
          quantityReceived: d(parsed.data.quantityReceived).toFixed(2),
          rejectedQuantity: d(parsed.data.rejectedQuantity).toFixed(2),
          billAmount: toMoneyString(billAmount),
          notes: parsed.data.notes ?? null,
          createdById: auth.user.id,
        },
      });

      const newReceived = add(jw.quantityReceived, parsed.data.quantityReceived);
      const newRejected = add(jw.rejectedQuantity, parsed.data.rejectedQuantity);
      const newPending = sub(jw.quantityIssued, add(newReceived, newRejected));
      const newTotalAmt = round2(add(jw.totalAmount, billAmount));
      const newOutstanding = round2(add(jw.outstandingAmount, billAmount));
      const nextStatus = newPending.lessThanOrEqualTo(0) ? "COMPLETED" : "PARTIAL_RETURN";

      const updated = await tx.jobWork.update({
        where: { id: jw.id },
        data: {
          quantityReceived: newReceived.toFixed(2),
          rejectedQuantity: newRejected.toFixed(2),
          pendingQuantity: newPending.toFixed(2),
          totalAmount: toMoneyString(newTotalAmt),
          outstandingAmount: toMoneyString(newOutstanding),
          lastReturnDate: recDate,
          status: nextStatus,
          updatedById: auth.user.id,
        },
      });

      if (billAmount.greaterThan(0)) {
        const jwExpAcc = await getSystemAccountByCode(tx, "5110");
        const apAcc = await getSystemAccountByCode(tx, "2001");
        await postJournalEntry(tx, {
          voucherType: "JOB_WORK",
          voucherPrefix: "JW",
          entryDate: recDate,
          description: `Job work bill ${jw.jobNumber} (${parsed.data.quantityReceived} pcs) - ${jw.party.name}`,
          sourceType: "JOB_WORK_RECEIPT",
          sourceId: receipt.id,
          createdById: auth.user.id,
          lines: [
            {
              accountId: jwExpAcc.id,
              partyId: jw.partyId,
              debit: billAmount,
              narration: `${jw.workType} - Design ${jw.designNumber}`,
            },
            {
              accountId: apAcc.id,
              partyId: jw.partyId,
              credit: billAmount,
              narration: `Payable to ${jw.party.name}`,
            },
          ],
        });
      }

      await logAudit(
        {
          userId: auth.user.id,
          action: "JOB_WORK_RECEIPT",
          entityType: "JobWork",
          entityId: jw.id,
          summary: `Received ${parsed.data.quantityReceived} pcs (Rejected: ${parsed.data.rejectedQuantity}) for ${jw.jobNumber}`,
          ipAddress,
        },
        tx
      );

      return updated;
    });

    return NextResponse.json({ jobWork: result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to record job work receipt" },
      { status: 400 }
    );
  }
}
