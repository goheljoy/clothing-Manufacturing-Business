import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, div, mul, round2, sub, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextInvoiceNumber, nextSimpleCode } from "@/lib/sequences";

const saleItemSchema = z.object({
  batchId: z.string().optional().nullable(),
  productName: z.string().trim().min(2).max(150),
  designNumber: z.string().max(60).optional().nullable(),
  categoryName: z.string().max(80).optional().nullable(),
  color: z.string().max(60).optional().nullable(),
  size: z.string().max(40).optional().nullable(),
  quantity: z.coerce.number().positive(),
  rate: z.coerce.number().positive(),
  discount: z.coerce.number().min(0).default(0),
  gstPercent: z.coerce.number().min(0).max(28).default(5),
});

const createSaleSchema = z.object({
  saleDate: z.string(),
  partyId: z.string().min(1),
  receivedAmount: z.coerce.number().min(0).default(0),
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE", "CREDIT"]).default("CREDIT"),
  accountId: z.string().optional().nullable(),
  attachmentFileId: z.string().optional().nullable(),
  notes: z.string().max(400).optional().nullable(),
  items: z.array(saleItemSchema).min(1),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageSalesPurchases");
  if ("error" in auth) return auth.error;

  const [sales, customers, batches, cashBankAccounts] = await Promise.all([
    prisma.sale.findMany({
      include: {
        party: { select: { id: true, code: true, name: true, gstin: true } },
        items: true,
        returns: true,
        payments: true,
      },
      orderBy: [{ saleDate: "desc" }, { createdAt: "desc" }],
      take: 200,
    }),
    prisma.party.findMany({
      where: { partyType: "CUSTOMER", isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.productionBatch.findMany({
      where: { status: { not: "CANCELLED" } },
      include: { category: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.account.findMany({
      where: { subType: { in: ["CASH", "BANK"] }, isActive: true },
      orderBy: { code: "asc" },
    }),
  ]);

  return NextResponse.json({
    sales: sales.map((s) => ({
      ...s,
      subtotal: d(s.subtotal).toNumber(),
      discountAmount: d(s.discountAmount).toNumber(),
      gstAmount: d(s.gstAmount).toNumber(),
      totalAmount: d(s.totalAmount).toNumber(),
      receivedAmount: d(s.receivedAmount).toNumber(),
      outstandingAmount: d(s.outstandingAmount).toNumber(),
      items: s.items.map((i) => ({
        ...i,
        quantity: d(i.quantity).toNumber(),
        rate: d(i.rate).toNumber(),
        discount: d(i.discount).toNumber(),
        gstPercent: d(i.gstPercent).toNumber(),
        gstAmount: d(i.gstAmount).toNumber(),
        lineTotal: d(i.lineTotal).toNumber(),
      })),
    })),
    customers,
    batches: batches.map((b) => ({
      id: b.id,
      batchNumber: b.batchNumber,
      designNumber: b.designNumber,
      productName: b.productName,
      categoryName: b.category.name,
      color: b.color,
      size: b.size,
      costPerPiece: d(b.costPerPiece).toNumber(),
    })),
    cashBankAccounts,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageSalesPurchases");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = createSaleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid sale invoice input" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const party = await tx.party.findUnique({ where: { id: parsed.data.partyId } });
      if (!party) throw new Error("Customer not found.");

      const saleDate = toDbDate(parsed.data.saleDate);
      const dueDate = new Date(saleDate.getTime() + party.creditTermsDays * 24 * 60 * 60 * 1000);

      let subtotal = d(0);
      let discountAmount = d(0);
      let gstAmount = d(0);
      let totalAmount = d(0);

      const itemsCreate = parsed.data.items.map((item) => {
        const gross = round2(mul(item.quantity, item.rate));
        const disc = round2(item.discount);
        const taxable = round2(sub(gross, disc));
        if (taxable.lessThan(0)) throw new Error("Discount cannot exceed line amount.");
        const gst = round2(mul(taxable, div(item.gstPercent, 100)));
        const lineTotal = round2(add(taxable, gst));

        subtotal = add(subtotal, gross);
        discountAmount = add(discountAmount, disc);
        gstAmount = add(gstAmount, gst);
        totalAmount = add(totalAmount, lineTotal);

        return {
          batchId: item.batchId || null,
          productName: item.productName,
          designNumber: item.designNumber || null,
          categoryName: item.categoryName || null,
          color: item.color || null,
          size: item.size || null,
          quantity: d(item.quantity).toFixed(2),
          rate: toMoneyString(item.rate),
          discount: toMoneyString(disc),
          gstPercent: d(item.gstPercent).toFixed(2),
          gstAmount: toMoneyString(gst),
          lineTotal: toMoneyString(lineTotal),
        };
      });

      totalAmount = round2(totalAmount);
      const recAmt = round2(parsed.data.receivedAmount);
      if (recAmt.greaterThan(totalAmount)) {
        throw new Error("Received amount cannot exceed invoice total.");
      }
      const outstanding = round2(sub(totalAmount, recAmt));
      const status = outstanding.isZero()
        ? "PAID"
        : recAmt.greaterThan(0)
        ? "PARTIAL"
        : "FINALIZED";

      const invoiceNumber = await nextInvoiceNumber(tx);

      const sale = await tx.sale.create({
        data: {
          invoiceNumber,
          saleDate,
          partyId: party.id,
          subtotal: toMoneyString(subtotal),
          discountAmount: toMoneyString(discountAmount),
          gstAmount: toMoneyString(gstAmount),
          totalAmount: toMoneyString(totalAmount),
          receivedAmount: toMoneyString(recAmt),
          outstandingAmount: toMoneyString(outstanding),
          dueDate,
          attachmentFileId: parsed.data.attachmentFileId || null,
          status,
          notes: parsed.data.notes || null,
          createdById: auth.user.id,
          updatedById: auth.user.id,
          items: { create: itemsCreate },
        },
        include: { items: true },
      });

      // Accounting: Dr Accounts Receivable (full totalAmount), Cr Sales Revenue (taxable), Cr GST Output Payable (gstAmount)
      const arAcc = await getSystemAccountByCode(tx, "1100");
      const salesAcc = await getSystemAccountByCode(tx, "4001");
      const gstOutAcc = await getSystemAccountByCode(tx, "2200");
      const netRevenue = round2(sub(totalAmount, gstAmount));

      const saleLines = [
        {
          accountId: arAcc.id,
          partyId: party.id,
          debit: totalAmount,
          narration: `Invoice ${invoiceNumber} - ${party.name}`,
        },
        {
          accountId: salesAcc.id,
          partyId: party.id,
          credit: netRevenue,
          narration: `Garment sales (${invoiceNumber})`,
        },
      ];
      if (gstAmount.greaterThan(0)) {
        saleLines.push({
          accountId: gstOutAcc.id,
          partyId: party.id,
          credit: gstAmount,
          narration: `Output GST on ${invoiceNumber}`,
        });
      }

      await postJournalEntry(tx, {
        voucherType: "SALES",
        voucherPrefix: "SV",
        entryDate: saleDate,
        description: `Sales Invoice ${invoiceNumber} - ${party.name}`,
        referenceNumber: invoiceNumber,
        sourceType: "SALE",
        sourceId: sale.id,
        createdById: auth.user.id,
        lines: saleLines,
      });

      // If immediate receipt entered
      if (recAmt.greaterThan(0)) {
        if (!parsed.data.accountId) {
          throw new Error("Select Cash or Bank account for received payment.");
        }
        const payAcc = await tx.account.findUnique({ where: { id: parsed.data.accountId } });
        if (!payAcc || !["CASH", "BANK"].includes(payAcc.subType)) {
          throw new Error("Invalid Cash/Bank account.");
        }
        const voucherNo = await nextSimpleCode(tx, "payment", "RCP");
        const pmt = await tx.payment.create({
          data: {
            voucherNumber: voucherNo,
            paymentDate: saleDate,
            direction: "INBOUND",
            partyId: party.id,
            saleId: sale.id,
            amount: toMoneyString(recAmt),
            paymentMethod:
              parsed.data.paymentMethod === "CREDIT" ? "CASH" : parsed.data.paymentMethod,
            accountId: payAcc.id,
            notes: `Receipt against ${invoiceNumber}`,
            createdById: auth.user.id,
          },
        });

        await postJournalEntry(tx, {
          voucherType: "RECEIPT",
          voucherPrefix: "RV",
          entryDate: saleDate,
          description: `Receipt ${voucherNo} for ${invoiceNumber} - ${party.name}`,
          sourceType: "PAYMENT",
          sourceId: pmt.id,
          createdById: auth.user.id,
          lines: [
            { accountId: payAcc.id, partyId: party.id, debit: recAmt },
            { accountId: arAcc.id, partyId: party.id, credit: recAmt },
          ],
        });
      }

      await logAudit(
        {
          userId: auth.user.id,
          action: "CREATE",
          entityType: "Sale",
          entityId: sale.id,
          summary: `Created sales invoice ${invoiceNumber} for ${party.name}: ₹${toMoneyString(totalAmount)}`,
          newData: sale,
          ipAddress,
        },
        tx
      );

      return sale;
    });

    return NextResponse.json({ sale: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save sale invoice" },
      { status: 400 }
    );
  }
}
