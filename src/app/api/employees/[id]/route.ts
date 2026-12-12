import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { d } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

const updateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  mobile: z.string().trim().min(8).max(20).optional(),
  address: z.string().trim().max(300).nullable().optional(),
  department: z.string().trim().min(1).max(80).optional(),
  designation: z.string().trim().min(1).max(80).optional(),
  salaryType: z.enum(["MONTHLY", "DAILY", "PIECE_RATE"]).optional(),
  salaryAmount: z.coerce.number().positive().optional(),
  overtimeRate: z.coerce.number().min(0).optional(),
  bankName: z.string().trim().max(100).nullable().optional(),
  bankAccountNumber: z.string().trim().max(40).nullable().optional(),
  bankIfsc: z.string().trim().max(20).nullable().optional(),
  upiId: z.string().trim().max(80).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req, "manageEmployees");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const employee = await prisma.employee.findUnique({
    where: { id },
    include: {
      payrolls: { orderBy: [{ year: "desc" }, { month: "desc" }] },
      advances: { orderBy: { advanceDate: "desc" } },
      attendances: { orderBy: { date: "desc" }, take: 60 },
      journalLines: {
        include: {
          journalEntry: { select: { voucherNumber: true, entryDate: true, description: true, voucherType: true } },
          account: { select: { name: true, code: true } },
        },
        orderBy: { journalEntry: { entryDate: "desc" } },
        take: 100,
      },
    },
  });

  if (!employee) {
    return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  }

  return NextResponse.json({
    employee: {
      ...employee,
      salaryAmount: d(employee.salaryAmount).toNumber(),
      overtimeRate: d(employee.overtimeRate).toNumber(),
    },
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req, "manageEmployees");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = await req.json();
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }

  const existing = await prisma.employee.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  }

  const ipAddress = await getClientIp(req);
  const updated = await prisma.$transaction(async (tx) => {
    const emp = await tx.employee.update({
      where: { id },
      data: {
        ...parsed.data,
        updatedById: auth.user.id,
      },
    });
    await logAudit(
      {
        userId: auth.user.id,
        action: "UPDATE",
        entityType: "Employee",
        entityId: emp.id,
        summary: `Updated employee ${emp.fullName} (${emp.employeeCode})`,
        oldData: existing,
        newData: emp,
        ipAddress,
      },
      tx
    );
    return emp;
  });

  return NextResponse.json({ employee: updated });
}
