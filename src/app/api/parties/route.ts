import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { add, d, round2, sub, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const createSchema = z.object({
  name: z.string().trim().min(2).max(150),
  partyType: z.enum(["CUSTOMER", "SUPPLIER", "JOB_WORKER", "TRANSPORT_PROVIDER", "OTHER"]),
  contactPerson: z.string().max(100).optional().nullable(),
  mobile: z.string().max(30).optional().nullable(),
  address: z.string().max(300).optional().nullable(),
  gstin: z.string().max(20).optional().nullable(),
  openingBalance: z.coerce.number().min(0).default(0),
  openingBalanceType: z.enum(["RECEIVABLE", "PAYABLE"]).default("RECEIVABLE"),
  creditTermsDays: z.coerce.number().int().min(0).default(30),
  notes: z.string().max(300).optional().nullable(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageParties");
  if ("error" in auth) return auth.error;

  const partyType = new URL(req.url).searchParams.get("type");

  const parties = await prisma.party.findMany({
    where: {
      isActive: true,
      ...(partyType ? { partyType: partyType as any } : {}),
    },
    include: {
      sales: { where: { status: { not: "CANCELLED" } }, select: { totalAmount: true, receivedAmount: true } },
      purchases: { where: { status: { not: "CANCELLED" } }, select: { totalAmount: true, paidAmount: true } },
      jobWorks: { where: { status: { not: "CANCELLED" } }, select: { totalAmount: true, paidAmount: true } },
      transportRecords: { where: { status: "APPROVED" }, select: { totalCost: true, paidAmount: true } },
    },
    orderBy: { code: "asc" },
  });

  const rows = parties.map((p) => {
    const salesTotal = p.sales.reduce((s, r) => add(s, r.totalAmount), d(0));
    const salesPaid = p.sales.reduce((s, r) => add(s, r.receivedAmount), d(0));

    const purTotal = p.purchases.reduce((s, r) => add(s, r.totalAmount), d(0));
    const purPaid = p.purchases.reduce((s, r) => add(s, r.paidAmount), d(0));

    const jwTotal = p.jobWorks.reduce((s, r) => add(s, r.totalAmount), d(0));
    const jwPaid = p.jobWorks.reduce((s, r) => add(s, r.paidAmount), d(0));

    const trTotal = p.transportRecords.reduce((s, r) => add(s, r.totalCost), d(0));
    const trPaid = p.transportRecords.reduce((s, r) => add(s, r.paidAmount), d(0));

    const totalTransactions = round2(add(salesTotal, purTotal, jwTotal, trTotal));
    const paidAmount = round2(add(salesPaid, purPaid, jwPaid, trPaid));

    // Signed balance: positive = receivable from party, negative = payable to party
    const openingSigned =
      p.openingBalanceType === "RECEIVABLE" ? d(p.openingBalance) : d(p.openingBalance).negated();
    const salesOut = sub(salesTotal, salesPaid);
    const payablesOut = add(sub(purTotal, purPaid), sub(jwTotal, jwPaid), sub(trTotal, trPaid));
    const netSigned = round2(sub(add(openingSigned, salesOut), payablesOut));

    return {
      ...p,
      openingBalance: d(p.openingBalance).toNumber(),
      totalTransactions: totalTransactions.toNumber(),
      paidAmount: paidAmount.toNumber(),
      outstandingBalance: Math.abs(netSigned.toNumber()),
      balanceSide: netSigned.greaterThanOrEqualTo(0) ? "RECEIVABLE" : "PAYABLE",
    };
  });

  return NextResponse.json({ parties: rows });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageParties");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid party details" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);
  const created = await prisma.$transaction(async (tx) => {
    const code = await nextSimpleCode(tx, "party", "PTY");
    const party = await tx.party.create({
      data: {
        code,
        name: parsed.data.name,
        partyType: parsed.data.partyType,
        contactPerson: parsed.data.contactPerson || null,
        mobile: parsed.data.mobile || null,
        address: parsed.data.address || null,
        gstin: parsed.data.gstin || null,
        openingBalance: toMoneyString(parsed.data.openingBalance),
        openingBalanceType: parsed.data.openingBalanceType,
        creditTermsDays: parsed.data.creditTermsDays,
        notes: parsed.data.notes || null,
        createdById: auth.user.id,
        updatedById: auth.user.id,
      },
    });
    await logAudit(
      {
        userId: auth.user.id,
        action: "CREATE",
        entityType: "Party",
        entityId: party.id,
        summary: `Added ${party.partyType} party ${party.name} (${code})`,
        newData: party,
        ipAddress,
      },
      tx
    );
    return party;
  });

  return NextResponse.json({ party: created }, { status: 201 });
}
