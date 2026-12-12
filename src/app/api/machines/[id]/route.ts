import { NextRequest, NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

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
    const archived = await tx.machine.update({
      where: { id },
      data: {
        isActive: false,
        updatedById: auth.user.id,
      },
    });

    await logAudit(
      {
        userId: auth.user.id,
        action: "REMOVE_MACHINE",
        entityType: "Machine",
        entityId: archived.id,
        summary: `Removed machine ${archived.name} (${archived.machineCode}) from active register`,
        oldData: {
          machineCode: existing.machineCode,
          name: existing.name,
          isActive: existing.isActive,
        },
        newData: {
          isActive: false,
        },
        ipAddress,
      },
      tx
    );

    return archived;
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
