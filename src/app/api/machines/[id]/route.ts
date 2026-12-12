import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { d } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

const updateMachineSchema = z.object({
  name: z.string().trim().min(2).max(120),
  machineType: z.string().trim().min(2).max(80),
  brand: z.string().trim().max(80).optional().nullable(),
  model: z.string().trim().max(80).optional().nullable(),
  serialNumber: z.string().trim().max(80).optional().nullable(),
  purchaseDate: z.string().optional().nullable(),
  purchasePrice: z.coerce.number().min(0).default(0),
  condition: z.enum(["EXCELLENT", "GOOD", "FAIR", "NEEDS_REPAIR", "OUT_OF_SERVICE"]).default("GOOD"),
  lastServiceDate: z.string().optional().nullable(),
  nextServiceDate: z.string().optional().nullable(),
  warrantyDetails: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req, "manageMachines");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: "Machine ID is required" }, { status: 400 });
  }

  const body = await req.json();
  const parsed = updateMachineSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid machine details" },
      { status: 400 }
    );
  }

  const existing = await prisma.machine.findUnique({ where: { id } });
  if (!existing || !existing.isActive) {
    return NextResponse.json({ error: "Machine not found" }, { status: 404 });
  }

  const ipAddress = await getClientIp(req);

  const updated = await prisma.$transaction(async (tx) => {
    const machine = await tx.machine.update({
      where: { id },
      data: {
        name: parsed.data.name,
        machineType: parsed.data.machineType,
        brand: parsed.data.brand || null,
        model: parsed.data.model || null,
        serialNumber: parsed.data.serialNumber || null,
        purchaseDate: parsed.data.purchaseDate ? toDbDate(parsed.data.purchaseDate) : null,
        purchasePrice: d(parsed.data.purchasePrice).toFixed(2),
        condition: parsed.data.condition,
        lastServiceDate: parsed.data.lastServiceDate ? toDbDate(parsed.data.lastServiceDate) : null,
        nextServiceDate: parsed.data.nextServiceDate ? toDbDate(parsed.data.nextServiceDate) : null,
        warrantyDetails: parsed.data.warrantyDetails || null,
        notes: parsed.data.notes || null,
        updatedById: auth.user.id,
      },
    });

    await logAudit(
      {
        userId: auth.user.id,
        action: "UPDATE_MACHINE",
        entityType: "Machine",
        entityId: machine.id,
        summary: `Updated machine ${machine.name} (${machine.machineCode})`,
        oldData: {
          name: existing.name,
          machineType: existing.machineType,
          brand: existing.brand,
          model: existing.model,
          condition: existing.condition,
          lastServiceDate: existing.lastServiceDate,
          nextServiceDate: existing.nextServiceDate,
        },
        newData: {
          name: machine.name,
          machineType: machine.machineType,
          brand: machine.brand,
          model: machine.model,
          condition: machine.condition,
          lastServiceDate: machine.lastServiceDate,
          nextServiceDate: machine.nextServiceDate,
        },
        ipAddress,
      },
      tx
    );

    return machine;
  });

  return NextResponse.json({
    machine: {
      ...updated,
      purchasePrice: d(updated.purchasePrice).toNumber(),
    },
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req, "manageMachines");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: "Machine ID is required" }, { status: 400 });
  }

  const existing = await prisma.machine.findUnique({ where: { id } });
  if (!existing || !existing.isActive) {
    return NextResponse.json({ error: "Machine not found or already removed" }, { status: 404 });
  }

  const ipAddress = await getClientIp(req);

  const updated = await prisma.$transaction(async (tx) => {
    const maintCount = await tx.machineMaintenance.count({
      where: { machineId: id },
    });

    if (maintCount === 0) {
      await tx.machine.delete({ where: { id } });
    } else {
      await tx.machine.update({
        where: { id },
        data: {
          isActive: false,
          updatedById: auth.user.id,
        },
      });
    }

    await logAudit(
      {
        userId: auth.user.id,
        action: "REMOVE_MACHINE",
        entityType: "Machine",
        entityId: existing.id,
        summary: `Removed machine ${existing.name} (${existing.machineCode}) from active register`,
        oldData: {
          machineCode: existing.machineCode,
          name: existing.name,
          isActive: existing.isActive,
        },
        newData: {
          removedPermanently: maintCount === 0,
          isActive: false,
        },
        ipAddress,
      },
      tx
    );

    return existing;
  });

  return NextResponse.json({
    success: true,
    machine: {
      id: updated.id,
      machineCode: updated.machineCode,
      name: updated.name,
    },
  });
}
