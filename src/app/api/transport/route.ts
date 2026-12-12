import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, JournalLineInput, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, round2, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const createSchema = z.object({
  transportDate: z.string(),
  partyId: z.string().optional().nullable(),
  providerName: z.string().trim().min(2).max(120),
  pickupLocation: z.string().trim().min(2).max(150),
  deliveryLocation: z.string().trim().min(2).max(150),
  challanId: z.string().optional().nullable(),
  goodsDescription: z.string().trim().min(2).max(200),
  quantity: z.string().max(60).optional(),
  vehicleNumber: z.string().max(40).optional(),
  porterCharge: z.coerce.number().min(0).default(0),
  loadingCharge: z.coerce.number().min(0).default(0),
  unloadingCharge: z.coerce.number().min(0).default(0),
  additionalCharge: z.coerce.number().min(0).default(0),
  paymentStatus: z.enum(["PAID", "UNPAID", "PARTIAL"]).default("PAID"),
  paidAmount: z.coerce.number().min(0).optional(),
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE", "CREDIT"]),
  accountId: z.string().optional().nullable(),
  receiptFileId: z.string().optional().nullable(),
  notes: z.string().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageTransport");
  if ("error" in auth) return auth.error;

  const [records, providers, challans, cashBankAccounts] = await Promise.all([
    prisma.transportRecord.findMany({
      include: {
        party: { select: { id: true, name: true } },
        challan: { select: { id: true, challanNumber: true } },
      },
      orderBy: [{ transportDate: "desc" }, { createdAt: "desc" }],
    }),
    prisma.party.findMany({
      where: { partyType: "TRANSPORT_PROVIDER", isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.challan.findMany({
      where: { status: { not: "CANCELLED" } },
      select: { id: true, challanNumber: true, partyName: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.account.findMany({
      where: { subType: { in: ["CASH", "BANK"] }, isActive: true },
      orderBy: { code: "asc" },
    }),
  ]);

  return NextResponse.json({
    records: records.map((r) => ({
      ...r,
      porterCharge: d(r.porterCharge).toNumber(),
      loadingCharge: d(r.loadingCharge).toNumber(),
      unloadingCharge: d(r.unloadingCharge).toNumber(),
      additionalCharge: d(r.additionalCharge).toNumber(),
      totalCost: d(r.totalCost).toNumber(),
      paidAmount: d(r.paidAmount).toNumber(),
    })),
    providers,
    challans,
    cashBankAccounts,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageTransport");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid transport details" },
      { status: 400 }
    );
  }

  const totalCost = round2(
    add(
      parsed.data.porterCharge,
      parsed.data.loadingCharge,
      parsed.data.unloadingCharge,
      parsed.data.additionalCharge
    )
  );
  if (totalCost.lessThanOrEqualTo(0)) {
    return NextResponse.json({ error: "Total transport cost must be greater than zero." }, { status: 400 });
  }

  const ipAddress = await getClientIp(req);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const transportExpAcc = await getSystemAccountByCode(tx, "5120");
      const apAcc = await getSystemAccountByCode(tx, "2001");

      let paidAmt = d(0);
      if (parsed.data.paymentStatus === "PAID") paidAmt = totalCost;
      else if (parsed.data.paymentStatus === "PARTIAL") paidAmt = round2(parsed.data.paidAmount ?? 0);

      if (paidAmt.greaterThan(totalCost)) {
        throw new Error("Paid amount cannot exceed total transport cost.");
      }

      let payAccountId = apAcc.id;
      if (paidAmt.greaterThan(0)) {
        if (!parsed.data.accountId) throw new Error("Select Cash or Bank account for paid amount.");
        const payAcc = await tx.account.findUnique({ where: { id: parsed.data.accountId } });
        if (!payAcc || !["CASH", "BANK"].includes(payAcc.subType)) {
          throw new Error("Invalid Cash/Bank account.");
        }
        payAccountId = payAcc.id;
      }

      const transportNumber = await nextSimpleCode(tx, "transport", "TRN");
      const tDate = toDbDate(parsed.data.transportDate);

      const rec = await tx.transportRecord.create({
        data: {
          transportNumber,
          transportDate: tDate,
          partyId: parsed.data.partyId || null,
          providerName: parsed.data.providerName,
          pickupLocation: parsed.data.pickupLocation,
          deliveryLocation: parsed.data.deliveryLocation,
          challanId: parsed.data.challanId || null,
          goodsDescription: parsed.data.goodsDescription,
          quantity: parsed.data.quantity ?? null,
          vehicleNumber: parsed.data.vehicleNumber ?? null,
          porterCharge: toMoneyString(parsed.data.porterCharge),
          loadingCharge: toMoneyString(parsed.data.loadingCharge),
          unloadingCharge: toMoneyString(parsed.data.unloadingCharge),
          additionalCharge: toMoneyString(parsed.data.additionalCharge),
          totalCost: toMoneyString(totalCost),
          paymentStatus: paidAmt.equals(totalCost) ? "PAID" : paidAmt.isZero() ? "UNPAID" : "PARTIAL",
          paidAmount: toMoneyString(paidAmt),
          paymentMethod: parsed.data.paymentMethod,
          accountId: payAccountId,
          receiptFileId: parsed.data.receiptFileId ?? null,
          notes: parsed.data.notes ?? null,
          createdById: auth.user.id,
          updatedById: auth.user.id,
        },
      });

      const unpaidAmt = round2(totalCost.minus(paidAmt));
      const lines: JournalLineInput[] = [
        {
          accountId: transportExpAcc.id,
          partyId: parsed.data.partyId ?? null,
          debit: totalCost,
          narration: `${transportNumber}: ${parsed.data.pickupLocation} -> ${parsed.data.deliveryLocation}`,
        },
      ];
      if (paidAmt.greaterThan(0)) {
        lines.push({
          accountId: payAccountId,
          partyId: parsed.data.partyId ?? null,
          credit: paidAmt,
          narration: `Paid via ${parsed.data.paymentMethod}`,
        });
      }
      if (unpaidAmt.greaterThan(0)) {
        lines.push({
          accountId: apAcc.id,
          partyId: parsed.data.partyId ?? null,
          credit: unpaidAmt,
          narration: `Payable to ${parsed.data.providerName}`,
        });
      }

      // Single accounting posting (no duplicate expense row created!)
      await postJournalEntry(tx, {
        voucherType: "TRANSPORT",
        voucherPrefix: "TR",
        entryDate: tDate,
        description: `Transport ${transportNumber} - ${parsed.data.providerName} (${parsed.data.goodsDescription})`,
        sourceType: "TRANSPORT",
        sourceId: rec.id,
        createdById: auth.user.id,
        lines,
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "CREATE",
          entityType: "TransportRecord",
          entityId: rec.id,
          summary: `Recorded transport ${transportNumber} ₹${toMoneyString(totalCost)} (${parsed.data.providerName})`,
          newData: rec,
          ipAddress,
        },
        tx
      );

      return rec;
    });

    return NextResponse.json({ record: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save transport record" },
      { status: 400 }
    );
  }
}
