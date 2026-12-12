import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { reverseJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  journalEntryId: z.string().min(1),
  reason: z.string().trim().min(3, "Reason is required").max(250),
});

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "reverseTransactions");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }

  const ipAddress = await getClientIp(req);

  try {
    const reversal = await prisma.$transaction(async (tx) => {
      const rev = await reverseJournalEntry(
        tx,
        parsed.data.journalEntryId,
        parsed.data.reason,
        auth.user.id
      );
      await logAudit(
        {
          userId: auth.user.id,
          action: "REVERSE_JOURNAL",
          entityType: "JournalEntry",
          entityId: parsed.data.journalEntryId,
          summary: `Reversed journal entry with ${rev.voucherNumber}: ${parsed.data.reason}`,
          ipAddress,
        },
        tx
      );
      return rev;
    });

    return NextResponse.json({ reversal });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to reverse journal entry" },
      { status: 400 }
    );
  }
}
