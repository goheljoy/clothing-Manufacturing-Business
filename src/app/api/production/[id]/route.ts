import { ProductionStage } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { add, d, div, mul, round2, sub, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

const updateSchema = z.object({
  currentStage: z
    .enum([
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
    ])
    .optional(),
  stages: z
    .array(
      z.object({
        stage: z.string(),
        receivedQty: z.coerce.number().int().min(0),
        completedQty: z.coerce.number().int().min(0),
        rejectedQty: z.coerce.number().int().min(0),
        notes: z.string().max(250).optional().nullable(),
      })
    )
    .optional(),
  costs: z
    .object({
      cuttingCost: z.coerce.number().min(0),
      stitchingCost: z.coerce.number().min(0),
      embroideryCost: z.coerce.number().min(0),
      finishingCost: z.coerce.number().min(0),
      allocatedLaborCost: z.coerce.number().min(0),
      allocatedMachinePowerCost: z.coerce.number().min(0),
      packagingCost: z.coerce.number().min(0),
      transportCost: z.coerce.number().min(0),
      otherOverheadCost: z.coerce.number().min(0),
    })
    .optional(),
  addConsumption: z
    .object({
      materialId: z.string().min(1),
      quantity: z.coerce.number().positive(),
    })
    .optional(),
  status: z.enum(["PLANNED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req, "manageProduction");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = await req.json();
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid update payload" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const batch = await tx.productionBatch.findUnique({
        where: { id },
        include: { stages: true },
      });
      if (!batch) throw new Error("Production batch not found.");

      let fabricCost = d(batch.fabricCost);
      let accessoriesCost = d(batch.accessoriesCost);

      // Additional raw material consumption
      if (parsed.data.addConsumption) {
        const mat = await tx.material.findUnique({
          where: { id: parsed.data.addConsumption.materialId },
          include: { category: true },
        });
        if (!mat) throw new Error("Material not found.");
        const qty = d(parsed.data.addConsumption.quantity);
        const nextStock = sub(mat.currentStock, qty);
        if (nextStock.lessThan(0)) {
          throw new Error(`Insufficient stock for ${mat.name}.`);
        }
        const unitCost = d(mat.averageCost);
        const lineCost = round2(mul(qty, unitCost));
        if (mat.category.isFabric) fabricCost = add(fabricCost, lineCost);
        else accessoriesCost = add(accessoriesCost, lineCost);

        await tx.material.update({
          where: { id: mat.id },
          data: { currentStock: nextStock.toFixed(3), version: { increment: 1 } },
        });

        const mov = await tx.stockMovement.create({
          data: {
            materialId: mat.id,
            movementType: "PRODUCTION_CONSUMPTION",
            quantity: qty.toFixed(3),
            unitRate: toMoneyString(unitCost),
            totalValue: toMoneyString(lineCost),
            balanceAfter: nextStock.toFixed(3),
            referenceType: "PRODUCTION_BATCH",
            referenceId: batch.id,
            reason: `Additional consumption in ${batch.batchNumber}`,
            createdById: auth.user.id,
          },
        });

        await tx.productionConsumption.create({
          data: {
            batchId: batch.id,
            materialId: mat.id,
            quantity: qty.toFixed(3),
            unitCost: toMoneyString(unitCost),
            totalCost: toMoneyString(lineCost),
            isFabric: mat.category.isFabric,
            createdById: auth.user.id,
          },
        });

        if (lineCost.greaterThan(0)) {
          const rawInvAcc = await getSystemAccountByCode(tx, "1200");
          const wipAcc = await getSystemAccountByCode(tx, "1210");
          await postJournalEntry(tx, {
            voucherType: "PRODUCTION",
            voucherPrefix: "PD",
            entryDate: new Date(),
            description: `Additional material issued to ${batch.batchNumber}`,
            sourceType: "PRODUCTION_EXTRA_ISSUE",
            sourceId: mov.id,
            createdById: auth.user.id,
            lines: [
              { accountId: wipAcc.id, debit: lineCost },
              { accountId: rawInvAcc.id, credit: lineCost },
            ],
          });
        }
      }

      // Stage updates
      let totalRejected = batch.rejectedQty;
      let readyOrDispatchCompleted = batch.completedQty;

      if (parsed.data.stages) {
        totalRejected = 0;
        for (const st of parsed.data.stages) {
          totalRejected += st.rejectedQty;
          await tx.productionStageProgress.updateMany({
            where: { batchId: batch.id, stage: st.stage as ProductionStage },
            data: {
              receivedQty: st.receivedQty,
              completedQty: st.completedQty,
              rejectedQty: st.rejectedQty,
              notes: st.notes ?? null,
              updatedById: auth.user.id,
            },
          });
          if (st.stage === "READY_STOCK" || st.stage === "DISPATCH") {
            readyOrDispatchCompleted = Math.max(readyOrDispatchCompleted, st.completedQty);
          }
        }
      }

      const pendingQty = Math.max(0, batch.plannedQty - readyOrDispatchCompleted - totalRejected);

      // Cost allocations (NOTE: Cost-accounting only! Does NOT double-post financial expenses)
      const c = parsed.data.costs;
      const cuttingCost = c ? d(c.cuttingCost) : d(batch.cuttingCost);
      const stitchingCost = c ? d(c.stitchingCost) : d(batch.stitchingCost);
      const embroideryCost = c ? d(c.embroideryCost) : d(batch.embroideryCost);
      const finishingCost = c ? d(c.finishingCost) : d(batch.finishingCost);
      const allocatedLaborCost = c ? d(c.allocatedLaborCost) : d(batch.allocatedLaborCost);
      const allocatedMachinePowerCost = c
        ? d(c.allocatedMachinePowerCost)
        : d(batch.allocatedMachinePowerCost);
      const packagingCost = c ? d(c.packagingCost) : d(batch.packagingCost);
      const transportCost = c ? d(c.transportCost) : d(batch.transportCost);
      const otherOverheadCost = c ? d(c.otherOverheadCost) : d(batch.otherOverheadCost);

      const totalCost = round2(
        add(
          fabricCost,
          accessoriesCost,
          cuttingCost,
          stitchingCost,
          embroideryCost,
          finishingCost,
          allocatedLaborCost,
          allocatedMachinePowerCost,
          packagingCost,
          transportCost,
          otherOverheadCost
        )
      );

      const divisor = readyOrDispatchCompleted > 0 ? readyOrDispatchCompleted : batch.plannedQty;
      const costPerPiece = round2(div(totalCost, divisor));

      const nextStatus =
        parsed.data.status ??
        (readyOrDispatchCompleted > 0 && pendingQty === 0 ? "COMPLETED" : batch.status);

      const result = await tx.productionBatch.update({
        where: { id: batch.id },
        data: {
          currentStage: parsed.data.currentStage ?? batch.currentStage,
          completedQty: readyOrDispatchCompleted,
          rejectedQty: totalRejected,
          pendingQty,
          status: nextStatus,
          actualCompletionDate: nextStatus === "COMPLETED" ? new Date() : batch.actualCompletionDate,
          fabricCost: toMoneyString(fabricCost),
          accessoriesCost: toMoneyString(accessoriesCost),
          cuttingCost: toMoneyString(cuttingCost),
          stitchingCost: toMoneyString(stitchingCost),
          embroideryCost: toMoneyString(embroideryCost),
          finishingCost: toMoneyString(finishingCost),
          allocatedLaborCost: toMoneyString(allocatedLaborCost),
          allocatedMachinePowerCost: toMoneyString(allocatedMachinePowerCost),
          packagingCost: toMoneyString(packagingCost),
          transportCost: toMoneyString(transportCost),
          otherOverheadCost: toMoneyString(otherOverheadCost),
          totalCost: toMoneyString(totalCost),
          costPerPiece: toMoneyString(costPerPiece),
          updatedById: auth.user.id,
        },
        include: { stages: { orderBy: { sequenceOrder: "asc" } }, category: true },
      });

      // When batch reaches COMPLETED, move material WIP -> Finished Goods Inventory once
      const totalMaterialValue = round2(add(fabricCost, accessoriesCost));
      if (nextStatus === "COMPLETED" && batch.status !== "COMPLETED" && totalMaterialValue.greaterThan(0)) {
        const existingFg = await tx.journalEntry.findUnique({
          where: {
            sourceType_sourceId: {
              sourceType: "PRODUCTION_FINISHED_GOODS",
              sourceId: batch.id,
            },
          },
        });
        if (!existingFg) {
          const wipAcc = await getSystemAccountByCode(tx, "1210");
          const fgAcc = await getSystemAccountByCode(tx, "1220");
          await postJournalEntry(tx, {
            voucherType: "PRODUCTION",
            voucherPrefix: "PD",
            entryDate: new Date(),
            description: `Finished goods transferred for ${batch.batchNumber}`,
            sourceType: "PRODUCTION_FINISHED_GOODS",
            sourceId: batch.id,
            createdById: auth.user.id,
            lines: [
              { accountId: fgAcc.id, debit: totalMaterialValue },
              { accountId: wipAcc.id, credit: totalMaterialValue },
            ],
          });
        }
      }

      await logAudit(
        {
          userId: auth.user.id,
          action: "UPDATE",
          entityType: "ProductionBatch",
          entityId: batch.id,
          summary: `Updated production batch ${batch.batchNumber} (${result.currentStage}, Cost/pc: ₹${toMoneyString(costPerPiece)})`,
          ipAddress,
        },
        tx
      );

      return result;
    });

    return NextResponse.json({ batch: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update batch" },
      { status: 400 }
    );
  }
}
