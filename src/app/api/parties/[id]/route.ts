import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { d } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req, "manageParties");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const party = await prisma.party.findUnique({
    where: { id },
    include: {
      journalLines: {
        include: {
          journalEntry: {
            select: { voucherNumber: true, voucherType: true, entryDate: true, description: true, isReversed: true },
          },
          account: { select: { code: true, name: true, subType: true } },
        },
        orderBy: { journalEntry: { entryDate: "asc" } },
      },
      sales: { orderBy: { saleDate: "desc" } },
      purchases: { orderBy: { purchaseDate: "desc" } },
      jobWorks: { orderBy: { issueDate: "desc" } },
      payments: { orderBy: { paymentDate: "desc" } },
    },
  });

  if (!party) {
    return NextResponse.json({ error: "Party not found" }, { status: 404 });
  }

  // Ledger entries filtered to AR/AP/Cash/Sales/Purchase/JobWork lines for clear statement
  const ledger = party.journalLines
    .filter((l) => ["ACCOUNTS_RECEIVABLE", "ACCOUNTS_PAYABLE"].includes(l.account.subType))
    .map((l) => ({
      date: l.journalEntry.entryDate,
      voucherNumber: l.journalEntry.voucherNumber,
      voucherType: l.journalEntry.voucherType,
      description: l.narration || l.journalEntry.description,
      debit: d(l.debit).toNumber(),
      credit: d(l.credit).toNumber(),
    }));

  return NextResponse.json({
    party: {
      ...party,
      openingBalance: d(party.openingBalance).toNumber(),
    },
    ledger,
  });
}
