import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { add, d, mul, round2, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const createSchema = z.object({
  name: z.string().trim().min(2).max(150),
  categoryId: z.string().min(1),
  fabricType: z.string().trim().max(100).optional(),
  color: z.string().trim().max(80).optional(),
  unitCode: z.string().trim().min(1).max(30),
  openingStock: z.coerce.number().min(0).default(0),
  reorderLevel: z.coerce.number().min(0).default(0),
  averageCost: z.coerce.number().min(0).default(0),
  storageLocation: z.string().trim().max(100).optional(),
  notes: z.string().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageInventory");
  if ("error" in auth) return auth.error;

  const [materials, categories, units] = await Promise.all([
    prisma.material.findMany({
      where: { isActive: true },
      include: { category: true },
      orderBy: { code: "asc" },
    }),
    prisma.materialCategory.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.measurementUnit.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    }),
  ]);

  let totalValuation = d(0);
  const rows = materials.map((m) => {
    const stock = d(m.currentStock);
    const rate = d(m.averageCost);
    const val = round2(mul(stock, rate));
    totalValuation = add(totalValuation, val);
    return {
      ...m,
      openingStock: d(m.openingStock).toNumber(),
      currentStock: stock.toNumber(),
      reorderLevel: d(m.reorderLevel).toNumber(),
      averageCost: rate.toNumber(),
      stockValue: val.toNumber(),
      isLowStock: stock.lessThanOrEqualTo(d(m.reorderLevel)),
    };
  });

  return NextResponse.json({
    materials: rows,
    categories,
    units,
    totalValuation: round2(totalValuation).toNumber(),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageInventory");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid material input" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  const created = await prisma.$transaction(async (tx) => {
    const code = await nextSimpleCode(tx, "material", "MAT");
    const openQty = d(parsed.data.openingStock);
    const rate = d(parsed.data.averageCost);

    const mat = await tx.material.create({
      data: {
        code,
        name: parsed.data.name,
        categoryId: parsed.data.categoryId,
        fabricType: parsed.data.fabricType || null,
        color: parsed.data.color || null,
        unitCode: parsed.data.unitCode,
        openingStock: openQty.toFixed(3),
        currentStock: openQty.toFixed(3),
        reorderLevel: d(parsed.data.reorderLevel).toFixed(3),
        averageCost: toMoneyString(rate),
        storageLocation: parsed.data.storageLocation || null,
        notes: parsed.data.notes || null,
        createdById: auth.user.id,
        updatedById: auth.user.id,
      },
      include: { category: true },
    });

    if (openQty.greaterThan(0)) {
      await tx.stockMovement.create({
        data: {
          materialId: mat.id,
          movementType: "OPENING",
          quantity: openQty.toFixed(3),
          unitRate: toMoneyString(rate),
          totalValue: toMoneyString(mul(openQty, rate)),
          balanceAfter: openQty.toFixed(3),
          reason: "Opening stock on material creation",
          createdById: auth.user.id,
        },
      });
    }

    await logAudit(
      {
        userId: auth.user.id,
        action: "CREATE",
        entityType: "Material",
        entityId: mat.id,
        summary: `Added material ${mat.name} (${mat.code})`,
        newData: mat,
        ipAddress,
      },
      tx
    );

    return mat;
  });

  return NextResponse.json({ material: created }, { status: 201 });
}
