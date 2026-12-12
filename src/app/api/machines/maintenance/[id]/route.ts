import { NextRequest, NextResponse } from "next/server";
import { reverseJournalEntry } from "@/lib/accounting";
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
    return NextResponse.json({ error: "Maintenance ID is required" }, { status: 400 });
  }

  const ipAddress = await getClientIp(req);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const maint = await tx.machineMaintenance.findUnique({
        where: { id },
        include: { machine: { select: { id: true, name: true, machineCode: true } } },
      });

      if (!maint || maint.status === "REVERSED") {
        throw new Error("Maintenance record not found or already cleared.");
      }

      await tx.machineMaintenance.update({
        where: { id },
        data: { status: "REVERSED" },
      });

      const je = await tx.journalEntry.findUnique({
        where: {
          sourceType_sourceId: {
            sourceType: "MACHINE_MAINTENANCE",
            sourceId: maint.id,
          },
        },
      });
      if (je && !je.isReversed) {
        await reverseJournalEntry(
          tx,
          je.id,
          `Cleared maintenance ${maint.maintenanceNumber}`,
          auth.user.id
        );
      }

      const latestRemaining = await tx.machineMaintenance.findFirst({
        where: { machineId: maint.machineId, status: "APPROVED" },
        orderBy: { repairDate: "desc" },
        select: { repairDate: true },
      });

      await tx.machine.update({
        where: { id: maint.machineId },
        data: {
          lastServiceDate: latestRemaining?.repairDate ?? null,
          updatedById: auth.user.id,
        },
      });

      await logAudit(
        {
          userId: auth.user.id,
          action: "REVERSE_MAINTENANCE",
          entityType: "MachineMaintenance",
          entityId: maint.id,
          summary: `Cleared maintenance ${maint.maintenanceNumber} for ${maint.machine.name} (${maint.machine.machineCode})`,
          ipAddress,
        },
        tx
      );

      return maint;
    });

    return NextResponse.json({
      success: true,
      maintenanceNumber: result.maintenanceNumber,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to clear maintenance record" },
      { status: 400 }
    );
  }
}
