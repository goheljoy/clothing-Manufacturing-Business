import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, div, mul, round2, sub, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextPurchaseNumber, nextSimpleCode } from "@/lib/sequences";

const purchaseItemSchema = z.object({
  materialId: z.string().min(1),
  quantity: z.coerce.number().positive(),
  rate: z.coerce.number().positive(),
  discount: z.coerce.number().min(0).default(0),
  gstPercent: z.coerce.number().min(0).max(28).default(5),
});

const createPurchaseSchema = z.object({
  purchaseDate: z.string(),
  supplierBillNo: z.string().max(80).optional().nullable(),
  partyId: z.string().min(1),
  transportCharge: z.coerce.number().min(0).default(0),
  paidAmount: z.coerce.number().min(0).default(0),
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE", "CREDIT"]).default("CREDIT"),
  accountId: z.string().optional().nullable(),
  attachmentFileId: z.string().optional().nullable(),
  notes: z.string().max(400).optional().nullable(),
  items: z.array(purchaseItemSchema).min(1),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageSalesPurchases");
  if ("error" in auth) return auth.error;

  const [purchases, suppliers, materials, cashBankAccounts] = await Promise.all([
    prisma.purchase.findMany({
      include: {
        party: { select: { id: true, code: true, name: true, gstin: true } },
        items: { include: { material: { select: { code: true, name: true, unitCode: true } } } },
        returns: true,
        payments: true,
      },
      orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
      take: 200,
    }),
    prisma.party.findMany({
      where: { partyType: "SUPPLIER", isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.material.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.account.findMany({
      where: { subType: { in: ["CASH", "BANK"] }, isActive: true },
      orderBy: { code: "asc" },
    }),
  ]);

  return NextResponse.json({
    purchases: purchases.map((p) => ({
      ...p,
      subtotal: d(p.subtotal).toNumber(),
      discountAmount: d(p.discountAmount).toNumber(),
      gstAmount: d(p.gstAmount).toNumber(),
      transportCharge: d(p.transportCharge).toNumber(),
      totalAmount: d(p.totalAmount).toNumber(),
      paidAmount: d(p.paidAmount).toNumber(),
      outstandingAmount: d(p.outstandingAmount).toNumber(),
      items: p.items.map((i) => ({
        ...i,
        quantity: d(i.quantity).toNumber(),
        rate: d(i.rate).toNumber(),
        discount: d(i.discount).toNumber(),
        gstPercent: d(i.gstPercent).toNumber(),
        gstAmount: d(i.gstAmount).toNumber(),
        lineTotal: d(i.lineTotal).toNumber(),
      })),
    })),
    suppliers,
    materials: materials.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      unitCode: m.unitCode,
      currentStock: d(m.currentStock).toNumber(),
      averageCost: d(m.averageCost).toNumber(),
    })),
    cashBankAccounts,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageSalesPurchases");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = createPurchaseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid purchase bill input" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const party = await tx.party.findUnique({ where: { id: parsed.data.partyId } });
      if (!party) throw new Error("Supplier not found.");

      const purchaseDate = toDbDate(parsed.data.purchaseDate);
      const dueDate = new Date(purchaseDate.getTime() + party.creditTermsDays * 24 * 60 * 60 * 1000);
      const purchaseNumber = await nextPurchaseNumber(tx);

      let subtotal = d(0);
      let discountAmount = d(0);
      let gstAmount = d(0);
      let inventoryAdditionTotal = d(0);

      const itemsData: {
        materialId: string;
        quantity: string;
        unitCode: string;
        rate: string;
        discount: string;
        gstPercent: string;
        gstAmount: string;
        lineTotal: string;
        taxable: ReturnType<typeof round2>;
      }[] = [];

      for (const item of parsed.data.items) {
        const mat = await tx.material.findUnique({ where: { id: item.materialId } });
        if (!mat) throw new Error("Material not found.");

        const qty = d(item.quantity);
        const gross = round2(mul(qty, item.rate));
        const disc = round2(item.discount);
        const taxable = round2(sub(gross, disc));
        if (taxable.lessThan(0)) throw new Error("Discount cannot exceed item amount.");
        const gst = round2(mul(taxable, div(item.gstPercent, 100)));
        const lineTotal = round2(add(taxable, gst));

        subtotal = add(subtotal, gross);
        discountAmount = add(discountAmount, disc);
        gstAmount = add(gstAmount, gst);
        inventoryAdditionTotal = add(inventoryAdditionTotal, taxable);

        itemsData.push({
          materialId: mat.id,
          quantity: qty.toFixed(3),
          unitCode: mat.unitCode,
          rate: toMoneyString(item.rate),
          discount: toMoneyString(disc),
          gstPercent: d(item.gstPercent).toFixed(2),
          gstAmount: toMoneyString(gst),
          lineTotal: toMoneyString(lineTotal),
          taxable,
        });
      }

      const transportCharge = round2(parsed.data.transportCharge);
      const totalAmount = round2(add(inventoryAdditionTotal, gstAmount, transportCharge));
      const paidAmt = round2(parsed.data.paidAmount);
      if (paidAmt.greaterThan(totalAmount)) {
        throw new Error("Paid amount cannot exceed total bill amount.");
      }
      const outstanding = round2(sub(totalAmount, paidAmt));
      const status = outstanding.isZero()
        ? "PAID"
        : paidAmt.greaterThan(0)
        ? "PARTIAL"
        : "FINALIZED";

      const purchase = await tx.purchase.create({
        data: {
          purchaseNumber,
          supplierBillNo: parsed.data.supplierBillNo || null,
          purchaseDate,
          partyId: party.id,
          subtotal: toMoneyString(subtotal),
          discountAmount: toMoneyString(discountAmount),
          gstAmount: toMoneyString(gstAmount),
          transportCharge: toMoneyString(transportCharge),
          totalAmount: toMoneyString(totalAmount),
          paidAmount: toMoneyString(paidAmt),
          outstandingAmount: toMoneyString(outstanding),
          dueDate,
          attachmentFileId: parsed.data.attachmentFileId || null,
          status,
          notes: parsed.data.notes || null,
          createdById: auth.user.id,
          updatedById: auth.user.id,
          items: {
            create: itemsData.map((item) => ({
              materialId: item.materialId,
              quantity: item.quantity,
              unitCode: item.unitCode,
              rate: item.rate,
              discount: item.discount,
              gstPercent: item.gstPercent,
              gstAmount: item.gstAmount,
              lineTotal: item.lineTotal,
            })),
          },
        },
        include: { items: true },
      });

      // Automatically update material stock & weighted average cost
      for (const item of itemsData) {
        const mat = await tx.material.findUnique({ where: { id: item.materialId } });
        if (!mat) continue;
        const qty = d(item.quantity);
        const curStock = d(mat.currentStock);
        const newStock = add(curStock, qty);
        const curVal = mul(curStock.greaterThan(0) ? curStock : d(0), mat.averageCost);
        const newAvg = newStock.greaterThan(0)
          ? round2(div(add(curVal, item.taxable), newStock))
          : round2(item.rate);
        const effectiveRate = round2(div(item.taxable, qty));

        await tx.material.update({
          where: { id: mat.id },
          data: {
            currentStock: newStock.toFixed(3),
            averageCost: toMoneyString(newAvg),
            version: { increment: 1 },
            updatedById: auth.user.id,
          },
        });

        await tx.stockMovement.create({
          data: {
            materialId: mat.id,
            movementType: "PURCHASE",
            quantity: qty.toFixed(3),
            unitRate: toMoneyString(effectiveRate),
            totalValue: toMoneyString(item.taxable),
            balanceAfter: newStock.toFixed(3),
            referenceType: "PURCHASE",
            referenceId: purchase.id,
            reason: `Purchase ${purchaseNumber} from ${party.name}`,
            movementDate: purchaseDate,
            createdById: auth.user.id,
          },
        });
      }

      // Accounting:
      // Dr Raw Material Inventory (inventoryAdditionTotal)
      // Dr GST Input Tax Credit (gstAmount)
      // Dr Porter/Transport Expense (transportCharge if > 0)
      // Cr Accounts Payable (totalAmount)
      const invAcc = await getSystemAccountByCode(tx, "1200");
      const gstInAcc = await getSystemAccountByCode(tx, "1400");
      const transAcc = await getSystemAccountByCode(tx, "5120");
      const apAcc = await getSystemAccountByCode(tx, "2001");

      const purLines = [
        {
          accountId: invAcc.id,
          partyId: party.id,
          debit: inventoryAdditionTotal,
          narration: `Materials purchased (${purchaseNumber})`,
        },
        {
          accountId: apAcc.id,
          partyId: party.id,
          credit: totalAmount,
          narration: `Payable to ${party.name}`,
        },
      ];
      if (gstAmount.greaterThan(0)) {
        purLines.push({
          accountId: gstInAcc.id,
          partyId: party.id,
          debit: gstAmount,
          narration: `Input GST on ${purchaseNumber}`,
        });
      }
      if (transportCharge.greaterThan(0)) {
        purLines.push({
          accountId: transAcc.id,
          partyId: party.id,
          debit: transportCharge,
          narration: `Purchase transport on ${purchaseNumber}`,
        });
      }

      await postJournalEntry(tx, {
        voucherType: "PURCHASE",
        voucherPrefix: "PU",
        entryDate: purchaseDate,
        description: `Purchase Bill ${purchaseNumber} - ${party.name}`,
        referenceNumber: parsed.data.supplierBillNo || purchaseNumber,
        sourceType: "PURCHASE",
        sourceId: purchase.id,
        createdById: auth.user.id,
        lines: purLines,
      });

      // Immediate payment if paidAmt > 0
      if (paidAmt.greaterThan(0)) {
        if (!parsed.data.accountId) {
          throw new Error("Select Cash or Bank account for paid amount.");
        }
        const payAcc = await tx.account.findUnique({ where: { id: parsed.data.accountId } });
        if (!payAcc || !["CASH", "BANK"].includes(payAcc.subType)) {
          throw new Error("Invalid Cash/Bank account.");
        }
        const voucherNo = await nextSimpleCode(tx, "payment", "PAYM");
        const pmt = await tx.payment.create({
          data: {
            voucherNumber: voucherNo,
            paymentDate: purchaseDate,
            direction: "OUTBOUND",
            partyId: party.id,
            purchaseId: purchase.id,
            amount: toMoneyString(paidAmt),
            paymentMethod:
              parsed.data.paymentMethod === "CREDIT" ? "CASH" : parsed.data.paymentMethod,
            accountId: payAcc.id,
            notes: `Paid against ${purchaseNumber}`,
            createdById: auth.user.id,
          },
        });

        await postJournalEntry(tx, {
          voucherType: "PAYMENT",
          voucherPrefix: "PV",
          entryDate: purchaseDate,
          description: `Payment ${voucherNo} for ${purchaseNumber} - ${party.name}`,
          sourceType: "PAYMENT",
          sourceId: pmt.id,
          createdById: auth.user.id,
          lines: [
            { accountId: apAcc.id, partyId: party.id, debit: paidAmt },
            { accountId: payAcc.id, partyId: party.id, credit: paidAmt },
          ],
        });
      }

      await logAudit(
        {
          userId: auth.user.id,
          action: "CREATE",
          entityType: "Purchase",
          entityId: purchase.id,
          summary: `Recorded purchase ${purchaseNumber} from ${party.name}: ₹${toMoneyString(totalAmount)}`,
          newData: purchase,
          ipAddress,
        },
        tx
      );

      return purchase;
    });

    return NextResponse.json({ purchase: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save purchase" },
      { status: 400 }
    );
  }
}
