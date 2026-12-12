import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, postJournalEntry, reverseJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, round2, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const maintSchema = z.object({
  machineId: z.string().min(1),
  repairDate: z.string(),
  problemDescription: z.string().trim().min(3).max(300),
  technicianName: z.string().trim().min(2).max(100),
  serviceCharges: z.coerce.number().min(0).default(0),
  sparePartsCost: z.coerce.number().min(0).default(0),
  downtimeHours: z.coerce.number().min(0).default(0),
  nextServiceDate: z.string().optional().nullable(),
  conditionAfter: z.enum(["EXCELLENT", "GOOD", "FAIR", "NEEDS_REPAIR", "OUT_OF_SERVICE"]).optional(),
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE", "CREDIT"]),
  accountId: z.string().optional().nullable(),
  notes: z.string().max(300).optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageMachines");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = maintSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid maintenance details" },
      { status: 400 }
    );
  }

  const totalCost = round2(add(parsed.data.serviceCharges, parsed.data.sparePartsCost));
  const ipAddress = await getClientIp(req);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const machine = await tx.machine.findUnique({ where: { id: parsed.data.machineId } });
      if (!machine) throw new Error("Machine not found.");

      const apAcc = await getSystemAccountByCode(tx, "2001");
      let creditAccId = apAcc.id;
      if (totalCost.greaterThan(0) && parsed.data.paymentMethod !== "CREDIT") {
        if (!parsed.data.accountId) throw new Error("Select Cash or Bank account.");
        const payAcc = await tx.account.findUnique({ where: { id: parsed.data.accountId } });
        if (!payAcc || !["CASH", "BANK"].includes(payAcc.subType)) {
          throw new Error("Invalid Cash/Bank account.");
        }
        creditAccId = payAcc.id;
      }

      const maintenanceNumber = await nextSimpleCode(tx, "maintenance", "MNT");
      const repDate = toDbDate(parsed.data.repairDate);

      const maint = await tx.machineMaintenance.create({
        data: {
          maintenanceNumber,
          machineId: machine.id,
          repairDate: repDate,
          problemDescription: parsed.data.problemDescription,
          technicianName: parsed.data.technicianName,
          serviceCharges: toMoneyString(parsed.data.serviceCharges),
          sparePartsCost: toMoneyString(parsed.data.sparePartsCost),
          totalCost: toMoneyString(totalCost),
          downtimeHours: parsed.data.downtimeHours,
          nextServiceDate: parsed.data.nextServiceDate
            ? toDbDate(parsed.data.nextServiceDate)
            : null,
          paymentMethod: parsed.data.paymentMethod,
          accountId: creditAccId,
          notes: parsed.data.notes ?? null,
          createdById: auth.user.id,
        },
      });

      await tx.machine.update({
        where: { id: machine.id },
        data: {
          lastServiceDate: repDate,
          ...(parsed.data.nextServiceDate
            ? { nextServiceDate: toDbDate(parsed.data.nextServiceDate) }
            : {}),
          ...(parsed.data.conditionAfter ? { condition: parsed.data.conditionAfter } : {}),
          updatedById: auth.user.id,
        },
      });

      if (totalCost.greaterThan(0)) {
        const maintExpAcc = await getSystemAccountByCode(tx, "5200");
        await postJournalEntry(tx, {
          voucherType: "MAINTENANCE",
          voucherPrefix: "MN",
          entryDate: repDate,
          description: `Machine maintenance ${maintenanceNumber} - ${machine.name} (${parsed.data.problemDescription})`,
          sourceType: "MACHINE_MAINTENANCE",
          sourceId: maint.id,
          createdById: auth.user.id,
          lines: [
            { accountId: maintExpAcc.id, debit: totalCost, narration: `Technician: ${parsed.data.technicianName}` },
            { accountId: creditAccId, credit: totalCost, narration: `Paid via ${parsed.data.paymentMethod}` },
          ],
        });
      }

      await logAudit(
        {
          userId: auth.user.id,
          action: "CREATE",
          entityType: "MachineMaintenance",
          entityId: maint.id,
          summary: `Recorded maintenance ${maintenanceNumber} for ${machine.name}: ₹${toMoneyString(totalCost)}`,
          newData: maint,
          ipAddress,
        },
        tx
      );

      return maint;
    });

    return NextResponse.json({ maintenance: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save maintenance record" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageMachines");
  if ("error" in auth) return auth.error;

  const ipAddress = await getClientIp(req);

  try {
    const clearedCount = await prisma.$transaction(async (tx) => {
      const records = await tx.machineMaintenance.findMany({
        where: { status: "APPROVED" },
        include: { machine: { select: { id: true, name: true, machineCode: true } } },
      });

      if (records.length === 0) return 0;

      const affectedMachineIds = new Set<string>();
      for (const maint of records) {
        affectedMachineIds.add(maint.machineId);
        await tx.machineMaintenance.update({
          where: { id: maint.id },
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
      }

      for (const machineId of affectedMachineIds) {
        await tx.machine.update({
          where: { id: machineId },
          data: {
            lastServiceDate: null,
            updatedById: auth.user.id,
          },
        });
      }

      await logAudit(
        {
          userId: auth.user.id,
          action: "CLEAR_MAINTENANCE_HISTORY",
          entityType: "MachineMaintenance",
          summary: `Cleared ${records.length} maintenance history record(s)`,
          ipAddress,
        },
        tx
      );

      return records.length;
    });

    return NextResponse.json({ success: true, clearedCount });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to clear maintenance history" },
      { status: 400 }
    );
  }
}
