import { ProductionStage } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, div, mul, round2, sub, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextBatchNumber } from "@/lib/sequences";

const ALL_STAGES: ProductionStage[] = [
  "FABRIC_RECEIVED",
  "CUTTING",
  "STITCHING",
  "EMBROIDERY",
  "FINISHING",
  "QUALITY_CHECKING",
  "IRONING",
  "PACKING",
  "READY_STOCK",
  "DISPATCH",
];

const createBatchSchema = z.object({
  designNumber: z.string().trim().min(1).max(60),
  categoryId: z.string().min(1),
  productName: z.string().trim().min(2).max(150),
  color: z.string().trim().min(1).max(60),
  size: z.string().trim().min(1).max(60),
  plannedQty: z.coerce.number().int().positive(),
  startDate: z.string(),
  expectedCompletionDate: z.string().optional(),
  notes: z.string().max(400).optional(),
  consumptions: z
    .array(
      z.object({
        materialId: z.string().min(1),
        quantity: z.coerce.number().positive(),
      })
    )
    .optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageProduction");
  if ("error" in auth) return auth.error;

  const [batches, categories, materials] = await Promise.all([
    prisma.productionBatch.findMany({
      include: {
        category: true,
        stages: { orderBy: { sequenceOrder: "asc" } },
        consumption: {
          include: {
            material: { select: { code: true, name: true, unitCode: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.productCategory.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.material.findMany({
      where: { isActive: true },
      include: { category: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return NextResponse.json({
    batches: batches.map((b) => ({
      ...b,
      fabricCost: d(b.fabricCost).toNumber(),
      accessoriesCost: d(b.accessoriesCost).toNumber(),
      cuttingCost: d(b.cuttingCost).toNumber(),
      stitchingCost: d(b.stitchingCost).toNumber(),
      embroideryCost: d(b.embroideryCost).toNumber(),
      finishingCost: d(b.finishingCost).toNumber(),
      allocatedLaborCost: d(b.allocatedLaborCost).toNumber(),
      allocatedMachinePowerCost: d(b.allocatedMachinePowerCost).toNumber(),
      packagingCost: d(b.packagingCost).toNumber(),
      transportCost: d(b.transportCost).toNumber(),
      otherOverheadCost: d(b.otherOverheadCost).toNumber(),
      totalCost: d(b.totalCost).toNumber(),
      costPerPiece: d(b.costPerPiece).toNumber(),
      consumption: b.consumption.map((c) => ({
        ...c,
        quantity: d(c.quantity).toNumber(),
        unitCost: d(c.unitCost).toNumber(),
        totalCost: d(c.totalCost).toNumber(),
      })),
    })),
    categories,
    materials: materials.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      unitCode: m.unitCode,
      currentStock: d(m.currentStock).toNumber(),
      averageCost: d(m.averageCost).toNumber(),
      isFabric: m.category.isFabric,
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageProduction");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = createBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid production batch input" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  try {
    const batch = await prisma.$transaction(async (tx) => {
      const batchNumber = await nextBatchNumber(tx);
      const startDate = toDbDate(parsed.data.startDate);

      let fabricCost = d(0);
      let accessoriesCost = d(0);

      const created = await tx.productionBatch.create({
        data: {
          batchNumber,
          designNumber: parsed.data.designNumber,
          categoryId: parsed.data.categoryId,
          productName: parsed.data.productName,
          color: parsed.data.color,
          size: parsed.data.size,
          plannedQty: parsed.data.plannedQty,
          completedQty: 0,
          rejectedQty: 0,
          pendingQty: parsed.data.plannedQty,
          currentStage: "FABRIC_RECEIVED",
          startDate,
          expectedCompletionDate: parsed.data.expectedCompletionDate
            ? toDbDate(parsed.data.expectedCompletionDate)
            : null,
          status: "IN_PROGRESS",
          notes: parsed.data.notes ?? null,
          createdById: auth.user.id,
          updatedById: auth.user.id,
          stages: {
            create: ALL_STAGES.map((stage, idx) => ({
              stage,
              sequenceOrder: idx + 1,
              receivedQty: idx === 0 ? parsed.data.plannedQty : 0,
              completedQty: 0,
              rejectedQty: 0,
            })),
          },
        },
      });

      // Consume raw materials if supplied
      const items = parsed.data.consumptions ?? [];
      for (const item of items) {
        const mat = await tx.material.findUnique({
          where: { id: item.materialId },
          include: { category: true },
        });
        if (!mat) throw new Error("Selected raw material not found.");

        const qty = d(item.quantity);
        const nextStock = sub(mat.currentStock, qty);
        if (nextStock.lessThan(0)) {
          throw new Error(
            `Insufficient stock for ${mat.name}. Available: ${d(mat.currentStock).toNumber()} ${mat.unitCode}.`
          );
        }

        const unitCost = d(mat.averageCost);
        const lineCost = round2(mul(qty, unitCost));
        if (mat.category.isFabric) {
          fabricCost = add(fabricCost, lineCost);
        } else {
          accessoriesCost = add(accessoriesCost, lineCost);
        }

        const upd = await tx.material.updateMany({
          where: { id: mat.id, version: mat.version },
          data: {
            currentStock: nextStock.toFixed(3),
            version: { increment: 1 },
            updatedById: auth.user.id,
          },
        });
        if (upd.count === 0) throw new Error("Concurrent stock update detected. Retry.");

        await tx.stockMovement.create({
          data: {
            materialId: mat.id,
            movementType: "PRODUCTION_CONSUMPTION",
            quantity: qty.toFixed(3),
            unitRate: toMoneyString(unitCost),
            totalValue: toMoneyString(lineCost),
            balanceAfter: nextStock.toFixed(3),
            referenceType: "PRODUCTION_BATCH",
            referenceId: created.id,
            reason: `Consumed in ${batchNumber}`,
            movementDate: startDate,
            createdById: auth.user.id,
          },
        });

        await tx.productionConsumption.create({
          data: {
            batchId: created.id,
            materialId: mat.id,
            quantity: qty.toFixed(3),
            unitCost: toMoneyString(unitCost),
            totalCost: toMoneyString(lineCost),
            isFabric: mat.category.isFabric,
            createdById: auth.user.id,
          },
        });
      }

      const totalMaterialCost = round2(add(fabricCost, accessoriesCost));
      const costPerPiece = round2(div(totalMaterialCost, parsed.data.plannedQty));

      const finalBatch = await tx.productionBatch.update({
        where: { id: created.id },
        data: {
          fabricCost: toMoneyString(fabricCost),
          accessoriesCost: toMoneyString(accessoriesCost),
          totalCost: toMoneyString(totalMaterialCost),
          costPerPiece: toMoneyString(costPerPiece),
        },
      });

      // Transfer consumed raw material inventory value to WIP (does NOT duplicate expense!)
      if (totalMaterialCost.greaterThan(0)) {
        const rawInvAcc = await getSystemAccountByCode(tx, "1200");
        const wipAcc = await getSystemAccountByCode(tx, "1210");
        await postJournalEntry(tx, {
          voucherType: "PRODUCTION",
          voucherPrefix: "PD",
          entryDate: startDate,
          description: `Raw material issued to production ${batchNumber}`,
          sourceType: "PRODUCTION_ISSUE_INIT",
          sourceId: created.id,
          createdById: auth.user.id,
          lines: [
            {
              accountId: wipAcc.id,
              debit: totalMaterialCost,
              narration: `WIP material cost for ${batchNumber}`,
            },
            {
              accountId: rawInvAcc.id,
              credit: totalMaterialCost,
              narration: `Raw material consumed in ${batchNumber}`,
            },
          ],
        });
      }

      await logAudit(
        {
          userId: auth.user.id,
          action: "CREATE",
          entityType: "ProductionBatch",
          entityId: created.id,
          summary: `Started batch ${batchNumber} (${parsed.data.productName}, Qty: ${parsed.data.plannedQty})`,
          newData: finalBatch,
          ipAddress,
        },
        tx
      );

      return finalBatch;
    });

    return NextResponse.json({ batch }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create production batch" },
      { status: 400 }
    );
  }
}
