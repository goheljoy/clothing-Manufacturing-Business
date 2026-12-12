import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { getISTDateString, toDbDate } from "@/lib/date";
import { d } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

const entrySchema = z.object({
  employeeId: z.string().min(1),
  date: z.string(),
  status: z.enum(["PRESENT", "ABSENT", "HALF_DAY", "LEAVE"]),
  overtimeHours: z.coerce.number().min(0).max(24).default(0),
  pieceCount: z.coerce.number().min(0).default(0),
  pieceRate: z.coerce.number().min(0).default(0),
  notes: z.string().max(250).optional(),
});

const bulkSchema = z.object({
  entries: z.array(entrySchema).min(1),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageAttendance");
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const dateParam = searchParams.get("date");
  const monthParam = searchParams.get("month");
  const yearParam = searchParams.get("year");

  if (monthParam && yearParam) {
    const m = Number(monthParam);
    const y = Number(yearParam);
    const start = new Date(Date.UTC(y, m - 1, 1));
    const end = new Date(Date.UTC(y, m, 0));
    const records = await prisma.attendance.findMany({
      where: { date: { gte: start, lte: end } },
      include: {
        employee: { select: { employeeCode: true, fullName: true, department: true, salaryType: true } },
      },
      orderBy: [{ date: "desc" }],
    });
    return NextResponse.json({
      attendances: records.map((r) => ({
        ...r,
        overtimeHours: d(r.overtimeHours).toNumber(),
        pieceCount: d(r.pieceCount).toNumber(),
        pieceRate: d(r.pieceRate).toNumber(),
      })),
    });
  }

  const targetDate = toDbDate(dateParam || getISTDateString());
  const records = await prisma.attendance.findMany({
    where: { date: targetDate },
    include: {
      employee: { select: { employeeCode: true, fullName: true, department: true, salaryType: true } },
    },
  });

  return NextResponse.json({
    date: targetDate,
    attendances: records.map((r) => ({
      ...r,
      overtimeHours: d(r.overtimeHours).toNumber(),
      pieceCount: d(r.pieceCount).toNumber(),
      pieceRate: d(r.pieceRate).toNumber(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageAttendance");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = bulkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid attendance payload" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  const saved = await prisma.$transaction(async (tx) => {
    const results = [];
    for (const item of parsed.data.entries) {
      const dbDate = toDbDate(item.date);
      const record = await tx.attendance.upsert({
        where: {
          employeeId_date: {
            employeeId: item.employeeId,
            date: dbDate,
          },
        },
        update: {
          status: item.status,
          overtimeHours: item.overtimeHours,
          pieceCount: item.pieceCount,
          pieceRate: item.pieceRate,
          notes: item.notes ?? null,
        },
        create: {
          employeeId: item.employeeId,
          date: dbDate,
          status: item.status,
          overtimeHours: item.overtimeHours,
          pieceCount: item.pieceCount,
          pieceRate: item.pieceRate,
          notes: item.notes ?? null,
          createdById: auth.user.id,
        },
      });
      results.push(record);
    }

    await logAudit(
      {
        userId: auth.user.id,
        action: "UPSERT_ATTENDANCE",
        entityType: "Attendance",
        summary: `Saved ${results.length} attendance record(s)`,
        ipAddress,
      },
      tx
    );

    return results;
  });

  return NextResponse.json({ count: saved.length, attendances: saved });
}
