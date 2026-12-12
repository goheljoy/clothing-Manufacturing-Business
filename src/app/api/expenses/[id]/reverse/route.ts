import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { reverseJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  reason: z.string().trim().min(3, "Reversal reason is required").max(250),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req, "reverseTransactions");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Reason required" }, { status: 400 });
  }

  const ipAddress = await getClientIp(req);

  try {
    await prisma.$transaction(async (tx) => {
      const exp = await tx.expense.findUnique({ where: { id } });
      if (!exp) throw new Error("Expense not found.");
      if (exp.status === "REVERSED") throw new Error("Expense is already reversed.");

      await tx.expense.update({
        where: { id },
        data: { status: "REVERSED", updatedById: auth.user.id },
      });

      const je = await tx.journalEntry.findUnique({
        where: { sourceType_sourceId: { sourceType: "EXPENSE", sourceId: exp.id } },
      });
      if (je && !je.isReversed) {
        await reverseJournalEntry(tx, je.id, parsed.data.reason, auth.user.id);
      }

      await logAudit(
        {
          userId: auth.user.id,
          action: "REVERSE",
          entityType: "Expense",
          entityId: exp.id,
          summary: `Reversed expense ${exp.expenseNumber}: ${parsed.data.reason}`,
          ipAddress,
        },
        tx
      );
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to reverse expense" },
      { status: 400 }
    );
  }
}
