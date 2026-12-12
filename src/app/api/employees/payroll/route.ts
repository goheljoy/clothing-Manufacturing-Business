import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSystemAccountByCode, JournalLineInput, postJournalEntry } from "@/lib/accounting";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { add, d, div, mul, round2, sub, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextSimpleCode } from "@/lib/sequences";

const generateSchema = z.object({
  employeeId: z.string().min(1),
  month: z.coerce.number().int().min(1).max(12),
  year: z.coerce.number().int().min(2020).max(2100),
  bonus: z.coerce.number().min(0).default(0),
  deductions: z.coerce.number().min(0).default(0),
  advanceDeducted: z.coerce.number().min(0).default(0),
  notes: z.string().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageEmployees");
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const month = searchParams.get("month") ? Number(searchParams.get("month")) : undefined;
  const year = searchParams.get("year") ? Number(searchParams.get("year")) : undefined;

  const payrolls = await prisma.payroll.findMany({
    where: {
      ...(month ? { month } : {}),
      ...(year ? { year } : {}),
    },
    include: {
      employee: {
        select: {
          employeeCode: true,
          fullName: true,
          department: true,
          designation: true,
          salaryType: true,
          salaryAmount: true,
          bankName: true,
          bankAccountNumber: true,
          bankIfsc: true,
        },
      },
    },
    orderBy: [{ year: "desc" }, { month: "desc" }, { createdAt: "desc" }],
  });

  return NextResponse.json({
    payrolls: payrolls.map((p) => ({
      ...p,
      presentDays: d(p.presentDays).toNumber(),
      halfDays: d(p.halfDays).toNumber(),
      leaveDays: d(p.leaveDays).toNumber(),
      absentDays: d(p.absentDays).toNumber(),
      overtimeHours: d(p.overtimeHours).toNumber(),
      pieceCount: d(p.pieceCount).toNumber(),
      baseEarned: d(p.baseEarned).toNumber(),
      overtimePay: d(p.overtimePay).toNumber(),
      piecePay: d(p.piecePay).toNumber(),
      bonus: d(p.bonus).toNumber(),
      deductions: d(p.deductions).toNumber(),
      advanceDeducted: d(p.advanceDeducted).toNumber(),
      grossSalary: d(p.grossSalary).toNumber(),
      netPayable: d(p.netPayable).toNumber(),
      paidAmount: d(p.paidAmount).toNumber(),
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "managePayroll");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = generateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid payroll input" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const { employeeId, month, year, bonus, deductions, advanceDeducted, notes } = parsed.data;

      // Duplicate payroll check
      const existing = await tx.payroll.findUnique({
        where: { employeeId_month_year: { employeeId, month, year } },
      });
      if (existing) {
        throw new Error(
          `Payroll for ${month}/${year} already exists (${existing.payrollNumber}). Duplicate payroll entries are not allowed.`
        );
      }

      const employee = await tx.employee.findUnique({ where: { id: employeeId } });
      if (!employee) throw new Error("Employee not found.");

      const monthStart = new Date(Date.UTC(year, month - 1, 1));
      const monthEnd = new Date(Date.UTC(year, month, 0));
      const daysInMonth = monthEnd.getUTCDate();

      const attendances = await tx.attendance.findMany({
        where: {
          employeeId,
          date: { gte: monthStart, lte: monthEnd },
        },
      });

      let presentDays = 0;
      let halfDays = 0;
      let leaveDays = 0;
      let absentDays = 0;
      let overtimeHours = d(0);
      let pieceCount = d(0);
      let piecePay = d(0);

      for (const att of attendances) {
        if (att.status === "PRESENT") presentDays += 1;
        else if (att.status === "HALF_DAY") halfDays += 1;
        else if (att.status === "LEAVE") leaveDays += 1;
        else if (att.status === "ABSENT") absentDays += 1;

        overtimeHours = add(overtimeHours, att.overtimeHours);
        const pcs = d(att.pieceCount);
        if (pcs.greaterThan(0)) {
          pieceCount = add(pieceCount, pcs);
          const rate = d(att.pieceRate).greaterThan(0)
            ? d(att.pieceRate)
            : d(employee.salaryAmount);
          piecePay = add(piecePay, mul(pcs, rate));
        }
      }

      const payableDays = add(presentDays, leaveDays, mul(halfDays, 0.5));
      let baseEarned = d(0);

      if (employee.salaryType === "MONTHLY") {
        if (attendances.length === 0) {
          // If attendance wasn't marked for a monthly employee, default to full monthly salary
          baseEarned = round2(employee.salaryAmount);
        } else {
          baseEarned = round2(mul(div(employee.salaryAmount, daysInMonth), payableDays));
        }
      } else if (employee.salaryType === "DAILY") {
        baseEarned = round2(mul(employee.salaryAmount, payableDays));
      } else if (employee.salaryType === "PIECE_RATE") {
        baseEarned = round2(piecePay);
        piecePay = d(0); // Avoid double counting since piecePay is the baseEarned for PIECE_RATE
      }

      const overtimePay = round2(mul(overtimeHours, employee.overtimeRate));
      const grossSalary = round2(add(baseEarned, overtimePay, piecePay, bonus));

      // Verify advance deduction does not exceed open advances
      const openAdvances = await tx.salaryAdvance.findMany({
        where: { employeeId, status: { in: ["OPEN", "PARTIAL"] } },
        orderBy: { advanceDate: "asc" },
      });
      const totalOpenAdvance = openAdvances.reduce(
        (s, a) => add(s, sub(a.amount, a.recoveredAmount)),
        d(0)
      );

      const advDeduct = round2(advanceDeducted);
      if (advDeduct.greaterThan(totalOpenAdvance)) {
        throw new Error(
          `Advance deduction (₹${toMoneyString(advDeduct)}) exceeds open advance balance (₹${toMoneyString(totalOpenAdvance)}).`
        );
      }

      const netPayable = round2(sub(grossSalary, add(deductions, advDeduct)));
      if (netPayable.lessThan(0)) {
        throw new Error("Net payable salary cannot be negative after deductions and advance recovery.");
      }

      // Apply advance recovery FIFO
      let remainingRecovery = advDeduct;
      for (const adv of openAdvances) {
        if (remainingRecovery.lessThanOrEqualTo(0)) break;
        const avail = sub(adv.amount, adv.recoveredAmount);
        const take = remainingRecovery.lessThanOrEqualTo(avail) ? remainingRecovery : avail;
        const newRecovered = add(adv.recoveredAmount, take);
        await tx.salaryAdvance.update({
          where: { id: adv.id },
          data: {
            recoveredAmount: toMoneyString(newRecovered),
            status: newRecovered.greaterThanOrEqualTo(d(adv.amount)) ? "SETTLED" : "PARTIAL",
          },
        });
        remainingRecovery = sub(remainingRecovery, take);
      }

      const payrollNumber = await nextSimpleCode(tx, "payroll", "PAY");
      const payroll = await tx.payroll.create({
        data: {
          payrollNumber,
          employeeId,
          month,
          year,
          presentDays,
          halfDays,
          leaveDays,
          absentDays,
          overtimeHours: overtimeHours.toFixed(2),
          pieceCount: pieceCount.toFixed(2),
          baseEarned: toMoneyString(baseEarned),
          overtimePay: toMoneyString(overtimePay),
          piecePay: toMoneyString(piecePay),
          bonus: toMoneyString(bonus),
          deductions: toMoneyString(deductions),
          advanceDeducted: toMoneyString(advDeduct),
          grossSalary: toMoneyString(grossSalary),
          netPayable: toMoneyString(netPayable),
          paidAmount: "0.00",
          status: netPayable.isZero() ? "PAID" : "UNPAID",
          notes: notes ?? null,
          createdById: auth.user.id,
          updatedById: auth.user.id,
        },
      });

      // Post Accrual Journal Entry:
      // Dr Employee Salaries & Wages (gross - deductions)
      // Cr Employee Salary Advances (if advance recovered)
      // Cr Salary Payable (netPayable)
      const netEarnedExpense = round2(sub(grossSalary, deductions));
      if (netEarnedExpense.greaterThan(0)) {
        const salaryExpAcc = await getSystemAccountByCode(tx, "5100");
        const salaryPayableAcc = await getSystemAccountByCode(tx, "2100");
        const advanceAssetAcc = await getSystemAccountByCode(tx, "1300");

        const lines: JournalLineInput[] = [
          {
            accountId: salaryExpAcc.id,
            employeeId,
            debit: netEarnedExpense,
            narration: `Salary accrual ${month}/${year} for ${employee.fullName}`,
          },
        ];
        if (advDeduct.greaterThan(0)) {
          lines.push({
            accountId: advanceAssetAcc.id,
            employeeId,
            credit: advDeduct,
            narration: `Advance recovered from ${payrollNumber}`,
          });
        }
        if (netPayable.greaterThan(0)) {
          lines.push({
            accountId: salaryPayableAcc.id,
            employeeId,
            credit: netPayable,
            narration: `Net salary payable ${payrollNumber}`,
          });
        }

        await postJournalEntry(tx, {
          voucherType: "PAYROLL",
          voucherPrefix: "PY",
          entryDate: monthEnd,
          description: `Payroll accrual ${payrollNumber} (${month}/${year}) - ${employee.fullName}`,
          sourceType: "PAYROLL_ACCRUAL",
          sourceId: payroll.id,
          createdById: auth.user.id,
          lines,
        });
      }

      await logAudit(
        {
          userId: auth.user.id,
          action: "CREATE",
          entityType: "Payroll",
          entityId: payroll.id,
          summary: `Generated payroll ${payrollNumber} for ${employee.fullName} (${month}/${year}): Net ₹${toMoneyString(netPayable)}`,
          newData: payroll,
          ipAddress,
        },
        tx
      );

      return payroll;
    });

    return NextResponse.json({ payroll: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate payroll" },
      { status: 400 }
    );
  }
}
