import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { d } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextChallanNumber, nextSimpleCode } from "@/lib/sequences";

const createSchema = z.object({
  partyId: z.string().min(1),
  workType: z.string().trim().min(2).max(100),
  designNumber: z.string().trim().min(1).max(60),
  batchId: z.string().optional().nullable(),
  materialId: z.string().optional().nullable(),
  materialDescription: z.string().trim().min(2).max(200),
  quantityIssued: z.coerce.number().positive(),
  ratePerPiece: z.coerce.number().positive(),
  issueDate: z.string(),
  expectedReturnDate: z.string().optional().nullable(),
  createChallan: z.boolean().default(true),
  notes: z.string().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageJobWork");
  if ("error" in auth) return auth.error;

  const [jobWorks, jobWorkers, batches, materials] = await Promise.all([
    prisma.jobWork.findMany({
      include: {
        party: { select: { id: true, code: true, name: true, mobile: true } },
        batch: { select: { id: true, batchNumber: true, productName: true } },
        challan: { select: { id: true, challanNumber: true } },
        receipts: { orderBy: { receiptDate: "desc" } },
        payments: { orderBy: { paymentDate: "desc" } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.party.findMany({
      where: { partyType: "JOB_WORKER", isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.productionBatch.findMany({
      where: { status: { in: ["PLANNED", "IN_PROGRESS"] } },
      select: { id: true, batchNumber: true, designNumber: true, productName: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.material.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true, unitCode: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return NextResponse.json({
    jobWorks: jobWorks.map((j) => ({
      ...j,
      quantityIssued: d(j.quantityIssued).toNumber(),
      quantityReceived: d(j.quantityReceived).toNumber(),
      rejectedQuantity: d(j.rejectedQuantity).toNumber(),
      pendingQuantity: d(j.pendingQuantity).toNumber(),
      ratePerPiece: d(j.ratePerPiece).toNumber(),
      totalAmount: d(j.totalAmount).toNumber(),
      paidAmount: d(j.paidAmount).toNumber(),
      outstandingAmount: d(j.outstandingAmount).toNumber(),
      receipts: j.receipts.map((r) => ({
        ...r,
        quantityReceived: d(r.quantityReceived).toNumber(),
        rejectedQuantity: d(r.rejectedQuantity).toNumber(),
        billAmount: d(r.billAmount).toNumber(),
      })),
      payments: j.payments.map((p) => ({
        ...p,
        amount: d(p.amount).toNumber(),
      })),
    })),
    jobWorkers,
    batches,
    materials,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageJobWork");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid job work input" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const party = await tx.party.findUnique({ where: { id: parsed.data.partyId } });
      if (!party) throw new Error("Job worker party not found.");

      const issueDate = toDbDate(parsed.data.issueDate);
      let challanId: string | null = null;

      if (parsed.data.createChallan) {
        const challanNumber = await nextChallanNumber(tx);
        const ch = await tx.challan.create({
          data: {
            challanNumber,
            challanType: "JOB_WORK",
            challanDate: issueDate,
            partyId: party.id,
            partyName: party.name,
            partyAddress: party.address,
            partyMobile: party.mobile,
            totalQuantity: d(parsed.data.quantityIssued).toFixed(3),
            totalAmount: "0.00",
            remarks: `Job Work: ${parsed.data.workType} | Design ${parsed.data.designNumber}`,
            status: "FINALIZED",
            createdById: auth.user.id,
            updatedById: auth.user.id,
            items: {
              create: [
                {
                  itemDescription: `${parsed.data.materialDescription} (${parsed.data.workType})`,
                  designNumber: parsed.data.designNumber,
                  quantity: d(parsed.data.quantityIssued).toFixed(3),
                  unit: "PIECE",
                  rate: d(parsed.data.ratePerPiece).toFixed(2),
                  amount: d(parsed.data.quantityIssued).times(parsed.data.ratePerPiece).toFixed(2),
                },
              ],
            },
          },
        });
        challanId = ch.id;
      }

      const jobNumber = await nextSimpleCode(tx, "jobWork", "JW");
      const jw = await tx.jobWork.create({
        data: {
          jobNumber,
          partyId: party.id,
          workType: parsed.data.workType,
          designNumber: parsed.data.designNumber,
          batchId: parsed.data.batchId || null,
          materialId: parsed.data.materialId || null,
          materialDescription: parsed.data.materialDescription,
          quantityIssued: d(parsed.data.quantityIssued).toFixed(2),
          pendingQuantity: d(parsed.data.quantityIssued).toFixed(2),
          ratePerPiece: d(parsed.data.ratePerPiece).toFixed(2),
          issueDate,
          expectedReturnDate: parsed.data.expectedReturnDate
            ? toDbDate(parsed.data.expectedReturnDate)
            : null,
          challanId,
          status: "ISSUED",
          notes: parsed.data.notes ?? null,
          createdById: auth.user.id,
          updatedById: auth.user.id,
        },
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "CREATE",
          entityType: "JobWork",
          entityId: jw.id,
          summary: `Issued job work ${jobNumber} to ${party.name} (${parsed.data.quantityIssued} pcs)`,
          newData: jw,
          ipAddress,
        },
        tx
      );

      return jw;
    });

    return NextResponse.json({ jobWork: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create job work" },
      { status: 400 }
    );
  }
}
