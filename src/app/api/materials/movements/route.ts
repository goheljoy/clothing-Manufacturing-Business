import { StockMovementType } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, div, mul, round2, sub, toMoneyString } from "@/lib/decimal";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

const movementSchema = z.object({
  materialId: z.string().min(1),
  movementType: z.enum([
    "OUTGOING",
    "RETURN_IN",
    "RETURN_OUT",
    "DAMAGED",
    "WASTAGE",
    "ADJUSTMENT_ADD",
    "ADJUSTMENT_SUB",
  ]),
  quantity: z.coerce.number().positive("Quantity must be greater than zero"),
  unitRate: z.coerce.number().min(0).optional(),
  movementDate: z.string().optional(),
  reason: z.string().trim().min(2, "Reason is required for stock movement").max(300),
  allowNegativeOverride: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageInventory");
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const materialId = searchParams.get("materialId");
  const page = Math.max(1, Number(searchParams.get("page") || "1"));
  const limit = Math.min(100, Math.max(10, Number(searchParams.get("limit") || "50")));
  const where = materialId ? { materialId } : undefined;

  const [total, movements] = await Promise.all([
    prisma.stockMovement.count({ where }),
    prisma.stockMovement.findMany({
      where,
      include: {
        material: { select: { code: true, name: true, unitCode: true } },
      },
      orderBy: { movementDate: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return NextResponse.json({
    movements: movements.map((m) => ({
      ...m,
      quantity: d(m.quantity).toNumber(),
      unitRate: d(m.unitRate).toNumber(),
      totalValue: d(m.totalValue).toNumber(),
      balanceAfter: d(m.balanceAfter).toNumber(),
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageInventory");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = movementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid stock movement" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);
  const isAddition = ["RETURN_IN", "ADJUSTMENT_ADD"].includes(parsed.data.movementType);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const mat = await tx.material.findUnique({ where: { id: parsed.data.materialId } });
      if (!mat) throw new Error("Material not found.");

      const settings = await tx.companySettings.findUnique({ where: { id: "default" } });
      const qty = d(parsed.data.quantity);
      const current = d(mat.currentStock);
      const nextStock = isAddition ? add(current, qty) : sub(current, qty);

      if (nextStock.lessThan(0)) {
        const canNegative =
          Boolean(settings?.allowNegativeStock) ||
          (Boolean(parsed.data.allowNegativeOverride) &&
            hasPermission(auth.user, "allowNegativeStock"));
        if (!canNegative) {
          throw new Error(
            `Insufficient stock for ${mat.name}. Available: ${current.toNumber()} ${mat.unitCode}, requested deduction: ${qty.toNumber()}. Negative stock requires administrator authorization.`
          );
        }
      }

      const rate = parsed.data.unitRate !== undefined ? d(parsed.data.unitRate) : d(mat.averageCost);
      const totalValue = round2(mul(qty, rate));

      // Recalculate weighted average cost on additions with positive value
      let newAvgCost = d(mat.averageCost);
      if (isAddition && nextStock.greaterThan(0) && rate.greaterThan(0)) {
        const existingVal = mul(current.greaterThan(0) ? current : d(0), newAvgCost);
        newAvgCost = round2(div(add(existingVal, totalValue), nextStock));
      }

      const updated = await tx.material.updateMany({
        where: { id: mat.id, version: mat.version },
        data: {
          currentStock: nextStock.toFixed(3),
          averageCost: toMoneyString(newAvgCost),
          version: { increment: 1 },
          updatedById: auth.user.id,
        },
      });
      if (updated.count === 0) {
        throw new Error("Stock was updated concurrently by another user. Please retry.");
      }

      const movement = await tx.stockMovement.create({
        data: {
          materialId: mat.id,
          movementType: parsed.data.movementType as StockMovementType,
          quantity: qty.toFixed(3),
          unitRate: toMoneyString(rate),
          totalValue: toMoneyString(totalValue),
          balanceAfter: nextStock.toFixed(3),
          referenceType: "MANUAL_MOVEMENT",
          reason: parsed.data.reason,
          movementDate: toDbDate(parsed.data.movementDate),
          createdById: auth.user.id,
        },
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "STOCK_MOVEMENT",
          entityType: "Material",
          entityId: mat.id,
          summary: `${parsed.data.movementType} ${qty.toNumber()} ${mat.unitCode} on ${mat.name} (${parsed.data.reason})`,
          newData: movement,
          ipAddress,
        },
        tx
      );

      return movement;
    });

    return NextResponse.json({ movement: result }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update stock" },
      { status: 400 }
    );
  }
}
