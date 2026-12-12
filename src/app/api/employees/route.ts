import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, round2, sub } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const createSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  mobile: z.string().trim().min(8).max(20),
  address: z.string().trim().max(300).optional(),
  department: z.string().trim().min(1).max(80),
  designation: z.string().trim().min(1).max(80),
  joiningDate: z.string(),
  salaryType: z.enum(["MONTHLY", "DAILY", "PIECE_RATE"]),
  salaryAmount: z.coerce.number().positive(),
  overtimeRate: z.coerce.number().min(0).default(0),
  bankName: z.string().trim().max(100).optional(),
  bankAccountNumber: z.string().trim().max(40).optional(),
  bankIfsc: z.string().trim().max(20).optional(),
  upiId: z.string().trim().max(80).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageEmployees");
  if ("error" in auth) return auth.error;

  const employees = await prisma.employee.findMany({
    orderBy: { employeeCode: "asc" },
    include: {
      payrolls: {
        where: { status: { not: "CANCELLED" } },
        select: { netPayable: true, paidAmount: true },
      },
      advances: {
        where: { status: { in: ["OPEN", "PARTIAL"] } },
        select: { amount: true, recoveredAmount: true },
      },
    },
  });

  const data = employees.map((emp) => {
    const unpaidSalary = emp.payrolls.reduce(
      (s, p) => add(s, sub(p.netPayable, p.paidAmount)),
      d(0)
    );
    const openAdvance = emp.advances.reduce(
      (s, a) => add(s, sub(a.amount, a.recoveredAmount)),
      d(0)
    );
    return {
      ...emp,
      salaryAmount: d(emp.salaryAmount).toNumber(),
      overtimeRate: d(emp.overtimeRate).toNumber(),
      outstandingSalary: round2(unpaidSalary).toNumber(),
      openAdvance: round2(openAdvance).toNumber(),
    };
  });

  return NextResponse.json({ employees: data });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageEmployees");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Validation failed" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);
  const created = await prisma.$transaction(async (tx) => {
    const employeeCode = await nextSimpleCode(tx, "employee", "EMP");
    const emp = await tx.employee.create({
      data: {
        employeeCode,
        fullName: parsed.data.fullName,
        mobile: parsed.data.mobile,
        address: parsed.data.address || null,
        department: parsed.data.department,
        designation: parsed.data.designation,
        joiningDate: toDbDate(parsed.data.joiningDate),
        salaryType: parsed.data.salaryType,
        salaryAmount: parsed.data.salaryAmount,
        overtimeRate: parsed.data.overtimeRate,
        bankName: parsed.data.bankName || null,
        bankAccountNumber: parsed.data.bankAccountNumber || null,
        bankIfsc: parsed.data.bankIfsc || null,
        upiId: parsed.data.upiId || null,
        createdById: auth.user.id,
        updatedById: auth.user.id,
      },
    });
    await logAudit(
      {
        userId: auth.user.id,
        action: "CREATE",
        entityType: "Employee",
        entityId: emp.id,
        summary: `Created employee ${emp.fullName} (${emp.employeeCode})`,
        newData: emp,
        ipAddress,
      },
      tx
    );
    return emp;
  });

  return NextResponse.json({ employee: created }, { status: 201 });
}
