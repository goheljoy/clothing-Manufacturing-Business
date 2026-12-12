import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, round2 } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

const createMachineSchema = z.object({
  name: z.string().trim().min(2).max(120),
  machineType: z.string().trim().min(2).max(80),
  brand: z.string().max(80).optional(),
  model: z.string().max(80).optional(),
  serialNumber: z.string().max(80).optional(),
  purchaseDate: z.string().optional().nullable(),
  purchasePrice: z.coerce.number().min(0).default(0),
  condition: z.enum(["EXCELLENT", "GOOD", "FAIR", "NEEDS_REPAIR", "OUT_OF_SERVICE"]).default("GOOD"),
  lastServiceDate: z.string().optional().nullable(),
  nextServiceDate: z.string().optional().nullable(),
  warrantyDetails: z.string().max(200).optional(),
  notes: z.string().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageMachines");
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const period = searchParams.get("period") || "all";
  const monthParam = searchParams.get("month") || "";
  const yearParam = searchParams.get("year") || "";
  const machineIdParam = searchParams.get("machineId") || "";

  let repairDateFilter: { gte: Date; lte: Date } | undefined;
  if (period === "month" && /^\d{4}-\d{2}$/.test(monthParam)) {
    const [y, m] = monthParam.split("-").map(Number);
    if (y >= 2000 && m >= 1 && m <= 12) {
      repairDateFilter = {
        gte: new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0)),
        lte: new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)),
      };
    }
  } else if (period === "year" && yearParam) {
    if (yearParam.startsWith("FY-")) {
      const fyStart = parseInt(yearParam.slice(3), 10);
      if (!Number.isNaN(fyStart) && fyStart >= 2000) {
        repairDateFilter = {
          gte: new Date(Date.UTC(fyStart, 3, 1, 0, 0, 0, 0)),
          lte: new Date(Date.UTC(fyStart + 1, 2, 31, 23, 59, 59, 999)),
        };
      }
    } else {
      const calYear = parseInt(yearParam.replace(/^CAL-/, ""), 10);
      if (!Number.isNaN(calYear) && calYear >= 2000) {
        repairDateFilter = {
          gte: new Date(Date.UTC(calYear, 0, 1, 0, 0, 0, 0)),
          lte: new Date(Date.UTC(calYear, 11, 31, 23, 59, 59, 999)),
        };
      }
    }
  }

  const maintWhere: {
    status: "APPROVED";
    repairDate?: { gte: Date; lte: Date };
    machineId?: string;
  } = { status: "APPROVED" };
  if (repairDateFilter) maintWhere.repairDate = repairDateFilter;
  if (machineIdParam) maintWhere.machineId = machineIdParam;

  const [machines, maintenances, cashBankAccounts] = await Promise.all([
    prisma.machine.findMany({
      where: { isActive: true },
      include: {
        maintenances: {
          where: { status: "APPROVED" },
          orderBy: { repairDate: "desc" },
        },
      },
      orderBy: { machineCode: "asc" },
    }),
    prisma.machineMaintenance.findMany({
      where: maintWhere,
      include: {
        machine: { select: { machineCode: true, name: true } },
      },
      orderBy: { repairDate: "desc" },
      take: period === "all" ? 200 : 2000,
    }),
    prisma.account.findMany({
      where: { subType: { in: ["CASH", "BANK"] }, isActive: true },
      orderBy: { code: "asc" },
    }),
  ]);

  return NextResponse.json({
    machines: machines.map((m) => {
      const totalMaint = m.maintenances.reduce((s, r) => add(s, r.totalCost), d(0));
      return {
        ...m,
        purchasePrice: d(m.purchasePrice).toNumber(),
        totalMaintenanceCost: round2(totalMaint).toNumber(),
        maintenanceCount: m.maintenances.length,
      };
    }),
    maintenances: maintenances.map((r) => ({
      ...r,
      serviceCharges: d(r.serviceCharges).toNumber(),
      sparePartsCost: d(r.sparePartsCost).toNumber(),
      totalCost: d(r.totalCost).toNumber(),
      downtimeHours: d(r.downtimeHours).toNumber(),
    })),
    cashBankAccounts,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageMachines");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = createMachineSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid machine details" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);
  const created = await prisma.$transaction(async (tx) => {
    // Clean up any previously archived machines that have no maintenance history so their codes (e.g. MCH-0002) can be reused cleanly.
    await tx.machine.deleteMany({
      where: {
        isActive: false,
        maintenances: { none: {} },
      },
    });

    const existingCodes = await tx.machine.findMany({
      where: { machineCode: { startsWith: "MCH-" } },
      select: { machineCode: true },
    });
    const usedNumbers = new Set(
      existingCodes
        .map((r) => parseInt(r.machineCode.slice(4), 10))
        .filter((n) => !Number.isNaN(n) && n >= 1)
    );
    let nextSeq = 1;
    while (usedNumbers.has(nextSeq)) {
      nextSeq += 1;
    }
    const machineCode = `MCH-${String(nextSeq).padStart(4, "0")}`;

    const m = await tx.machine.create({
      data: {
        machineCode,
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
        createdById: auth.user.id,
        updatedById: auth.user.id,
      },
    });
    await logAudit(
      {
        userId: auth.user.id,
        action: "CREATE",
        entityType: "Machine",
        entityId: m.id,
        summary: `Added machine ${m.name} (${m.machineCode})`,
        newData: m,
        ipAddress,
      },
      tx
    );
    return m;
  });

  return NextResponse.json({ machine: created }, { status: 201 });
}
