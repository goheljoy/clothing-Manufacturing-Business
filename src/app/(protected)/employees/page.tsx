"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CalendarCheck, IndianRupee, Plus, Printer, Search, UserPlus, Wallet } from "lucide-react";
import { useApp } from "@/components/providers/AppContext";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Input,
  Label,
  Modal,
  Select,
  StatusAlert,
} from "@/components/ui/primitives";
import { formatDateDDMMYYYY, getISTDateString, getISTYearMonth } from "@/lib/date";
import { formatINR } from "@/lib/decimal";

interface EmployeeRow {
  id: string;
  employeeCode: string;
  fullName: string;
  mobile: string;
  address: string | null;
  department: string;
  designation: string;
  joiningDate: string;
  salaryType: "MONTHLY" | "DAILY" | "PIECE_RATE";
  salaryAmount: number;
  overtimeRate: number;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  upiId: string | null;
  isActive: boolean;
  outstandingSalary: number;
  openAdvance: number;
}

interface PayrollRow {
  id: string;
  payrollNumber: string;
  employeeId: string;
  month: number;
  year: number;
  presentDays: number;
  halfDays: number;
  leaveDays: number;
  absentDays: number;
  overtimeHours: number;
  pieceCount: number;
  baseEarned: number;
  overtimePay: number;
  piecePay: number;
  bonus: number;
  deductions: number;
  advanceDeducted: number;
  grossSalary: number;
  netPayable: number;
  paidAmount: number;
  status: string;
  paidAt: string | null;
  paymentMethod: string | null;
  employee: {
    employeeCode: string;
    fullName: string;
    department: string;
    designation: string;
    salaryType: string;
    bankName: string | null;
    bankAccountNumber: string | null;
    bankIfsc: string | null;
  };
}

export default function EmployeesPage() {
  const { company, can } = useApp();
  const [tab, setTab] = useState<"directory" | "attendance" | "payroll" | "advances">("directory");
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [payrolls, setPayrolls] = useState<PayrollRow[]>([]);
  const [advances, setAdvances] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<{ id: string; name: string; subType: string }[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Add Employee Modal
  const [addOpen, setAddOpen] = useState(false);
  const [empForm, setEmpForm] = useState({
    fullName: "",
    mobile: "",
    address: "",
    department: "Stitching",
    designation: "Tailor",
    joiningDate: getISTDateString(),
    salaryType: "MONTHLY",
    salaryAmount: "",
    overtimeRate: "0",
    bankName: "",
    bankAccountNumber: "",
    bankIfsc: "",
    upiId: "",
  });

  // Daily Attendance state
  const [attDate, setAttDate] = useState(getISTDateString());
  const [attMap, setAttMap] = useState<
    Record<string, { status: string; overtimeHours: string; pieceCount: string; pieceRate: string }>
  >({});

  // Payroll Generate state
  const { year: curYear, month: curMonth } = getISTYearMonth();
  const [payMonth, setPayMonth] = useState(curMonth);
  const [payYear, setPayYear] = useState(curYear);
  const [genOpen, setGenOpen] = useState(false);
  const [genForm, setGenForm] = useState({
    employeeId: "",
    bonus: "0",
    deductions: "0",
    advanceDeducted: "0",
    notes: "",
  });

  // Pay Salary Modal
  const [payModal, setPayModal] = useState<PayrollRow | null>(null);
  const [payForm, setPayForm] = useState({
    paymentDate: getISTDateString(),
    paymentMethod: "BANK_TRANSFER",
    accountId: "",
    referenceNumber: "",
    notes: "",
  });

  // Advance Modal
  const [advOpen, setAdvOpen] = useState(false);
  const [advForm, setAdvForm] = useState({
    employeeId: "",
    advanceDate: getISTDateString(),
    amount: "",
    paymentMethod: "CASH",
    accountId: "",
    notes: "",
  });

  // Printable Salary Slip Modal
  const [slipPayroll, setSlipPayroll] = useState<PayrollRow | null>(null);

  // Employee Ledger Modal
  const [ledgerData, setLedgerData] = useState<any | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [empRes, payRes, advRes, expRes] = await Promise.all([
        fetch("/api/employees"),
        fetch(`/api/employees/payroll?month=${payMonth}&year=${payYear}`),
        fetch("/api/employees/advances"),
        fetch("/api/expenses"),
      ]);
      if (empRes.ok) {
        const d = await empRes.json();
        setEmployees(d.employees ?? []);
      }
      if (payRes.ok) {
        const d = await payRes.json();
        setPayrolls(d.payrolls ?? []);
      }
      if (advRes.ok) {
        const d = await advRes.json();
        setAdvances(d.advances ?? []);
      }
      if (expRes.ok) {
        const d = await expRes.json();
        const cba = d.cashBankAccounts ?? [];
        setAccounts(cba);
        if (cba.length > 0) {
          setPayForm((f) => ({ ...f, accountId: f.accountId || cba[0].id }));
          setAdvForm((f) => ({ ...f, accountId: f.accountId || cba[0].id }));
        }
      }
    } catch {
      setError("Failed to load employee records.");
    }
  }, [payMonth, payYear]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("tab") === "payroll") setTab("payroll");
  }, []);

  // Load attendance for selected date
  useEffect(() => {
    if (tab !== "attendance" || employees.length === 0) return;
    fetch(`/api/employees/attendance?date=${attDate}`)
      .then((r) => r.json())
      .then((d) => {
        const next: Record<string, { status: string; overtimeHours: string; pieceCount: string; pieceRate: string }> = {};
        for (const emp of employees) {
          const found = (d.attendances ?? []).find((a: any) => a.employeeId === emp.id);
          next[emp.id] = {
            status: found?.status || "PRESENT",
            overtimeHours: String(found?.overtimeHours ?? 0),
            pieceCount: String(found?.pieceCount ?? 0),
            pieceRate: String(found?.pieceRate ?? (emp.salaryType === "PIECE_RATE" ? emp.salaryAmount : 0)),
          };
        }
        setAttMap(next);
      });
  }, [tab, attDate, employees]);

  async function handleAddEmployee(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/employees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(empForm),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to add employee");
      return;
    }
    setSuccess(`Employee ${d.employee.fullName} (${d.employee.employeeCode}) added.`);
    setAddOpen(false);
    setEmpForm({
      fullName: "",
      mobile: "",
      address: "",
      department: "Stitching",
      designation: "Tailor",
      joiningDate: getISTDateString(),
      salaryType: "MONTHLY",
      salaryAmount: "",
      overtimeRate: "0",
      bankName: "",
      bankAccountNumber: "",
      bankIfsc: "",
      upiId: "",
    });
    loadAll();
  }

  async function handleSaveAttendance() {
    setError(null);
    setSuccess(null);
    const entries = employees
      .filter((e) => e.isActive)
      .map((emp) => {
        const row = attMap[emp.id] ?? { status: "PRESENT", overtimeHours: "0", pieceCount: "0", pieceRate: "0" };
        return {
          employeeId: emp.id,
          date: attDate,
          status: row.status,
          overtimeHours: Number(row.overtimeHours || 0),
          pieceCount: Number(row.pieceCount || 0),
          pieceRate: Number(row.pieceRate || 0),
        };
      });

    const res = await fetch("/api/employees/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to save attendance");
      return;
    }
    setSuccess(`Saved daily attendance for ${d.count} employees on ${formatDateDDMMYYYY(attDate)}.`);
  }

  async function handleGeneratePayroll(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/employees/payroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        employeeId: genForm.employeeId,
        month: payMonth,
        year: payYear,
        bonus: Number(genForm.bonus || 0),
        deductions: Number(genForm.deductions || 0),
        advanceDeducted: Number(genForm.advanceDeducted || 0),
        notes: genForm.notes,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to generate payroll");
      return;
    }
    setSuccess(`Payroll ${d.payroll.payrollNumber} generated!`);
    setGenOpen(false);
    loadAll();
  }

  async function handlePaySalary(e: React.FormEvent) {
    e.preventDefault();
    if (!payModal) return;
    setError(null);
    const res = await fetch(`/api/employees/payroll/${payModal.id}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payForm),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Salary payment failed");
      return;
    }
    setSuccess(`Salary ${payModal.payrollNumber} marked PAID.`);
    setPayModal(null);
    loadAll();
  }

  async function handleCreateAdvance(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/employees/advances", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(advForm),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to issue advance");
      return;
    }
    setSuccess(`Salary advance ${d.advance.advanceNumber} issued.`);
    setAdvOpen(false);
    loadAll();
  }

  async function openEmployeeLedger(empId: string) {
    const res = await fetch(`/api/employees/${empId}`);
    if (res.ok) {
      const d = await res.json();
      setLedgerData(d.employee);
    }
  }

  const filteredEmployees = employees.filter(
    (e) =>
      e.fullName.toLowerCase().includes(search.toLowerCase()) ||
      e.employeeCode.toLowerCase().includes(search.toLowerCase()) ||
      e.department.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Employees &amp; Payroll</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            Manage workers, daily attendance, piece-rate / monthly payroll, advances &amp; salary slips
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can("managePayroll") && (
            <Button variant="outline" onClick={() => setAdvOpen(true)}>
              <Wallet className="h-4 w-4" />
              Issue Advance
            </Button>
          )}
          <Button onClick={() => setAddOpen(true)}>
            <UserPlus className="h-4 w-4" />
            Add Employee
          </Button>
        </div>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      {/* Tabs */}
      <div className="no-print flex flex-wrap gap-2 border-b border-[#e2e5e9] pb-3 dark:border-[#272b33]">
        {[
          { key: "directory", label: "Employee Directory" },
          { key: "attendance", label: "Daily Attendance" },
          { key: "payroll", label: "Monthly Payroll & Slips" },
          { key: "advances", label: "Salary Advances" },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key as any)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              tab === item.key
                ? "bg-[#141517] text-white dark:bg-[#f4f5f6] dark:text-[#141517]"
                : "bg-white text-[#4b5563] hover:bg-[#eef0f2] dark:bg-[#16181c] dark:text-[#d1d5db]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Directory Tab */}
      {tab === "directory" && (
        <Card className="no-print">
          <CardHeader
            title={`Employees (${filteredEmployees.length})`}
            action={
              <div className="relative w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9ca3af]" />
                <Input
                  placeholder="Search name, ID, dept..."
                  className="h-9 pl-9"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e2e5e9] bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Name &amp; Mobile</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Salary Type</th>
                  <th className="px-4 py-3 text-right">Rate / Salary</th>
                  <th className="px-4 py-3 text-right">Open Advance</th>
                  <th className="px-4 py-3 text-right">Unpaid Salary</th>
                  <th className="px-4 py-3 text-right">Ledger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e5e9] dark:divide-[#272b33]">
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-[#f8f9fa] dark:hover:bg-[#1f2228]">
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{emp.employeeCode}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{emp.fullName}</p>
                      <p className="text-xs text-[#5a6069]">{emp.mobile}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p>{emp.department}</p>
                      <p className="text-xs text-[#5a6069]">{emp.designation}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge>{emp.salaryType.replace("_", " ")}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(emp.salaryAmount)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-amber-600">
                      {formatINR(emp.openAdvance)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#dc2626]">
                      {formatINR(emp.outstandingSalary)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="outline" onClick={() => openEmployeeLedger(emp.id)}>
                        View Ledger
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Attendance Tab */}
      {tab === "attendance" && (
        <Card className="no-print">
          <CardHeader
            title="Daily Attendance Register"
            subtitle="Prevents duplicate entries automatically (one record per employee per day)"
            action={
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  className="h-9 w-40"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                />
                <Button onClick={handleSaveAttendance}>
                  <CalendarCheck className="h-4 w-4" />
                  Save Attendance
                </Button>
              </div>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e2e5e9] bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Salary Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Overtime (Hrs)</th>
                  <th className="px-4 py-3">Pieces Done</th>
                  <th className="px-4 py-3">Piece Rate (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e5e9] dark:divide-[#272b33]">
                {employees.filter((e) => e.isActive).map((emp) => {
                  const row = attMap[emp.id] ?? {
                    status: "PRESENT",
                    overtimeHours: "0",
                    pieceCount: "0",
                    pieceRate: "0",
                  };
                  return (
                    <tr key={emp.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium">{emp.fullName}</p>
                        <p className="text-xs text-[#5a6069]">{emp.employeeCode} • {emp.department}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge>{emp.salaryType}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Select
                          className="h-9 w-36"
                          value={row.status}
                          onChange={(e) =>
                            setAttMap((prev) => ({
                              ...prev,
                              [emp.id]: { ...row, status: e.target.value },
                            }))
                          }
                        >
                          <option value="PRESENT">Present</option>
                          <option value="HALF_DAY">Half Day</option>
                          <option value="LEAVE">Leave</option>
                          <option value="ABSENT">Absent</option>
                        </Select>
                      </td>
                      <td className="px-4 py-3">
                        <Input
                          type="number"
                          step="0.5"
                          min="0"
                          className="h-9 w-24"
                          value={row.overtimeHours}
                          onChange={(e) =>
                            setAttMap((prev) => ({
                              ...prev,
                              [emp.id]: { ...row, overtimeHours: e.target.value },
                            }))
                          }
                        />
                      </td>
                      <td className="px-4 py-3">
                        <Input
                          type="number"
                          min="0"
                          className="h-9 w-24"
                          value={row.pieceCount}
                          onChange={(e) =>
                            setAttMap((prev) => ({
                              ...prev,
                              [emp.id]: { ...row, pieceCount: e.target.value },
                            }))
                          }
                        />
                      </td>
                      <td className="px-4 py-3">
                        <Input
                          type="number"
                          min="0"
                          className="h-9 w-24"
                          value={row.pieceRate}
                          onChange={(e) =>
                            setAttMap((prev) => ({
                              ...prev,
                              [emp.id]: { ...row, pieceRate: e.target.value },
                            }))
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Payroll Tab */}
      {tab === "payroll" && (
        <Card className="no-print">
          <CardHeader
            title={`Payroll Register (${payMonth}/${payYear})`}
            subtitle="Duplicate payroll generation & duplicate salary payments are blocked automatically"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  className="h-9 w-28"
                  value={payMonth}
                  onChange={(e) => setPayMonth(Number(e.target.value))}
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>
                      Month {m}
                    </option>
                  ))}
                </Select>
                <Input
                  type="number"
                  className="h-9 w-24"
                  value={payYear}
                  onChange={(e) => setPayYear(Number(e.target.value))}
                />
                {can("managePayroll") && (
                  <Button
                    onClick={() => {
                      if (employees.length > 0 && !genForm.employeeId) {
                        setGenForm((f) => ({ ...f, employeeId: employees[0].id }));
                      }
                      setGenOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    Calculate Payroll
                  </Button>
                )}
              </div>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e2e5e9] bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Payroll #</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Days / Pcs</th>
                  <th className="px-4 py-3 text-right">Gross</th>
                  <th className="px-4 py-3 text-right">Advance / Ded.</th>
                  <th className="px-4 py-3 text-right">Net Payable</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e5e9] dark:divide-[#272b33]">
                {payrolls.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-xs text-[#5a6069]">
                      No payroll entries generated for {payMonth}/{payYear} yet.
                    </td>
                  </tr>
                ) : (
                  payrolls.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3 font-mono text-xs">{p.payrollNumber}</td>
                      <td className="px-4 py-3">
                        <p className="font-medium">{p.employee.fullName}</p>
                        <p className="text-xs text-[#5a6069]">{p.employee.employeeCode}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        P:{p.presentDays} H:{p.halfDays} L:{p.leaveDays} OT:{p.overtimeHours}h
                        {p.pieceCount > 0 ? ` • ${p.pieceCount} pcs` : ""}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatINR(p.grossSalary)}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-amber-600">
                        {formatINR(p.advanceDeducted + p.deductions)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatINR(p.netPayable)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={p.status === "PAID" ? "success" : "danger"}>{p.status}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => setSlipPayroll(p)}>
                            <Printer className="h-3.5 w-3.5" />
                            Slip
                          </Button>
                          {p.status !== "PAID" && can("managePayroll") && (
                            <Button size="sm" variant="success" onClick={() => setPayModal(p)}>
                              <IndianRupee className="h-3.5 w-3.5" />
                              Pay
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Advances Tab */}
      {tab === "advances" && (
        <Card className="no-print">
          <CardHeader title="Salary Advances" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e2e5e9] bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Advance #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Recovered</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e5e9] dark:divide-[#272b33]">
                {advances.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-mono text-xs">{a.advanceNumber}</td>
                    <td className="px-4 py-3">{formatDateDDMMYYYY(a.advanceDate)}</td>
                    <td className="px-4 py-3">{a.employee.fullName} ({a.employee.employeeCode})</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(a.amount)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(a.recoveredAmount)}</td>
                    <td className="px-4 py-3">
                      <Badge variant={a.status === "SETTLED" ? "success" : "warning"}>{a.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Add Employee Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add New Employee">
        <form onSubmit={handleAddEmployee} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label required>Full Name</Label>
            <Input value={empForm.fullName} onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })} required />
          </div>
          <div>
            <Label required>Mobile Number</Label>
            <Input value={empForm.mobile} onChange={(e) => setEmpForm({ ...empForm, mobile: e.target.value })} required />
          </div>
          <div>
            <Label required>Department</Label>
            <Input value={empForm.department} onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })} required />
          </div>
          <div>
            <Label required>Designation</Label>
            <Input value={empForm.designation} onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })} required />
          </div>
          <div>
            <Label required>Joining Date</Label>
            <Input type="date" value={empForm.joiningDate} onChange={(e) => setEmpForm({ ...empForm, joiningDate: e.target.value })} required />
          </div>
          <div>
            <Label required>Salary Type</Label>
            <Select value={empForm.salaryType} onChange={(e) => setEmpForm({ ...empForm, salaryType: e.target.value })}>
              <option value="MONTHLY">Monthly Fixed</option>
              <option value="DAILY">Daily Wage</option>
              <option value="PIECE_RATE">Piece Rate</option>
            </Select>
          </div>
          <div>
            <Label required>Salary / Rate Amount (₹)</Label>
            <Input type="number" step="0.01" value={empForm.salaryAmount} onChange={(e) => setEmpForm({ ...empForm, salaryAmount: e.target.value })} required />
          </div>
          <div>
            <Label>Overtime Hourly Rate (₹)</Label>
            <Input type="number" step="0.01" value={empForm.overtimeRate} onChange={(e) => setEmpForm({ ...empForm, overtimeRate: e.target.value })} />
          </div>
          <div>
            <Label>Bank Name</Label>
            <Input value={empForm.bankName} onChange={(e) => setEmpForm({ ...empForm, bankName: e.target.value })} />
          </div>
          <div>
            <Label>Bank Account No.</Label>
            <Input value={empForm.bankAccountNumber} onChange={(e) => setEmpForm({ ...empForm, bankAccountNumber: e.target.value })} />
          </div>
          <div>
            <Label>IFSC Code</Label>
            <Input value={empForm.bankIfsc} onChange={(e) => setEmpForm({ ...empForm, bankIfsc: e.target.value })} />
          </div>
          <div>
            <Label>UPI ID</Label>
            <Input value={empForm.upiId} onChange={(e) => setEmpForm({ ...empForm, upiId: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <Label>Address</Label>
            <Input value={empForm.address} onChange={(e) => setEmpForm({ ...empForm, address: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit">Save Employee</Button>
          </div>
        </form>
      </Modal>

      {/* Calculate Payroll Modal */}
      <Modal open={genOpen} onClose={() => setGenOpen(false)} title={`Calculate Payroll (${payMonth}/${payYear})`} maxWidth="max-w-lg">
        <form onSubmit={handleGeneratePayroll} className="space-y-4">
          <div>
            <Label required>Employee</Label>
            <Select value={genForm.employeeId} onChange={(e) => setGenForm({ ...genForm, employeeId: e.target.value })} required>
              <option value="">-- Select Employee --</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName} ({emp.employeeCode}) — Adv: {formatINR(emp.openAdvance)}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Bonus (₹)</Label>
              <Input type="number" min="0" value={genForm.bonus} onChange={(e) => setGenForm({ ...genForm, bonus: e.target.value })} />
            </div>
            <div>
              <Label>Deductions (₹)</Label>
              <Input type="number" min="0" value={genForm.deductions} onChange={(e) => setGenForm({ ...genForm, deductions: e.target.value })} />
            </div>
            <div>
              <Label>Recover Advance (₹)</Label>
              <Input type="number" min="0" value={genForm.advanceDeducted} onChange={(e) => setGenForm({ ...genForm, advanceDeducted: e.target.value })} />
            </div>
          </div>
          <div>
            <Label>Notes</Label>
            <Input value={genForm.notes} onChange={(e) => setGenForm({ ...genForm, notes: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setGenOpen(false)}>Cancel</Button>
            <Button type="submit">Generate Payroll</Button>
          </div>
        </form>
      </Modal>

      {/* Pay Salary Modal */}
      <Modal open={!!payModal} onClose={() => setPayModal(null)} title={`Pay Salary: ${payModal?.payrollNumber}`} maxWidth="max-w-md">
        {payModal && (
          <form onSubmit={handlePaySalary} className="space-y-4">
            <div className="rounded-lg bg-[#f5f6f7] p-3 text-sm dark:bg-[#1f2228]">
              <p className="font-semibold">{payModal.employee.fullName}</p>
              <p>Net Payable: <strong className="text-[#16a34a]">{formatINR(payModal.netPayable)}</strong></p>
            </div>
            <div>
              <Label required>Payment Date</Label>
              <Input type="date" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} required />
            </div>
            <div>
              <Label required>Payment Method</Label>
              <Select value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}>
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CHEQUE">Cheque</option>
              </Select>
            </div>
            <div>
              <Label required>Cash / Bank Account</Label>
              <Select value={payForm.accountId} onChange={(e) => setPayForm({ ...payForm, accountId: e.target.value })} required>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Reference Number</Label>
              <Input value={payForm.referenceNumber} onChange={(e) => setPayForm({ ...payForm, referenceNumber: e.target.value })} />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setPayModal(null)}>Cancel</Button>
              <Button type="submit" variant="success">Confirm Salary Payment</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Issue Advance Modal */}
      <Modal open={advOpen} onClose={() => setAdvOpen(false)} title="Issue Salary Advance" maxWidth="max-w-md">
        <form onSubmit={handleCreateAdvance} className="space-y-4">
          <div>
            <Label required>Employee</Label>
            <Select value={advForm.employeeId} onChange={(e) => setAdvForm({ ...advForm, employeeId: e.target.value })} required>
              <option value="">-- Select Employee --</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>{emp.fullName} ({emp.employeeCode})</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label required>Date</Label>
              <Input type="date" value={advForm.advanceDate} onChange={(e) => setAdvForm({ ...advForm, advanceDate: e.target.value })} required />
            </div>
            <div>
              <Label required>Amount (₹)</Label>
              <Input type="number" min="1" value={advForm.amount} onChange={(e) => setAdvForm({ ...advForm, amount: e.target.value })} required />
            </div>
          </div>
          <div>
            <Label required>Payment Method</Label>
            <Select value={advForm.paymentMethod} onChange={(e) => setAdvForm({ ...advForm, paymentMethod: e.target.value })}>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
            </Select>
          </div>
          <div>
            <Label required>Cash / Bank Account</Label>
            <Select value={advForm.accountId} onChange={(e) => setAdvForm({ ...advForm, accountId: e.target.value })} required>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAdvOpen(false)}>Cancel</Button>
            <Button type="submit">Issue Advance</Button>
          </div>
        </form>
      </Modal>

      {/* Printable Salary Slip */}
      {slipPayroll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:static print:bg-white print:p-0">
          <div className="print-only-container w-full max-w-xl rounded-xl bg-white p-6 text-[#141517] shadow-xl print:shadow-none">
            <div className="no-print mb-4 flex justify-end gap-2">
              <Button size="sm" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print Salary Slip
              </Button>
              <Button size="sm" variant="outline" onClick={() => setSlipPayroll(null)}>Close</Button>
            </div>
            <div className="border border-gray-300 p-5">
              <div className="border-b border-gray-300 pb-3 text-center">
                <h2 className="text-lg font-bold">{company?.companyName}</h2>
                <p className="text-xs text-gray-600">{company?.address}</p>
                <p className="mt-1 text-sm font-semibold">SALARY SLIP — {slipPayroll.month}/{slipPayroll.year}</p>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <p><strong>Employee:</strong> {slipPayroll.employee.fullName}</p>
                <p><strong>Emp Code:</strong> {slipPayroll.employee.employeeCode}</p>
                <p><strong>Department:</strong> {slipPayroll.employee.department}</p>
                <p><strong>Payroll No:</strong> {slipPayroll.payrollNumber}</p>
                <p><strong>Attendance:</strong> P:{slipPayroll.presentDays} H:{slipPayroll.halfDays} L:{slipPayroll.leaveDays} A:{slipPayroll.absentDays}</p>
                <p><strong>Status:</strong> {slipPayroll.status} {slipPayroll.paidAt ? `(${formatDateDDMMYYYY(slipPayroll.paidAt)})` : ""}</p>
              </div>
              <table className="mt-4 w-full border-collapse border border-gray-300 text-xs">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="border border-gray-300 px-3 py-1.5 text-left">Earnings</th>
                    <th className="border border-gray-300 px-3 py-1.5 text-right">Amount (₹)</th>
                    <th className="border border-gray-300 px-3 py-1.5 text-left">Deductions</th>
                    <th className="border border-gray-300 px-3 py-1.5 text-right">Amount (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-gray-300 px-3 py-1.5">Base Salary / Piece Earned</td>
                    <td className="border border-gray-300 px-3 py-1.5 text-right">{formatINR(slipPayroll.baseEarned)}</td>
                    <td className="border border-gray-300 px-3 py-1.5">Other Deductions</td>
                    <td className="border border-gray-300 px-3 py-1.5 text-right">{formatINR(slipPayroll.deductions)}</td>
                  </tr>
                  <tr>
                    <td className="border border-gray-300 px-3 py-1.5">Overtime ({slipPayroll.overtimeHours} hrs)</td>
                    <td className="border border-gray-300 px-3 py-1.5 text-right">{formatINR(slipPayroll.overtimePay)}</td>
                    <td className="border border-gray-300 px-3 py-1.5">Advance Recovery</td>
                    <td className="border border-gray-300 px-3 py-1.5 text-right">{formatINR(slipPayroll.advanceDeducted)}</td>
                  </tr>
                  <tr>
                    <td className="border border-gray-300 px-3 py-1.5">Bonus</td>
                    <td className="border border-gray-300 px-3 py-1.5 text-right">{formatINR(slipPayroll.bonus)}</td>
                    <td className="border border-gray-300 px-3 py-1.5"></td>
                    <td className="border border-gray-300 px-3 py-1.5"></td>
                  </tr>
                  <tr className="font-bold">
                    <td className="border border-gray-300 px-3 py-1.5">Gross Salary</td>
                    <td className="border border-gray-300 px-3 py-1.5 text-right">{formatINR(slipPayroll.grossSalary)}</td>
                    <td className="border border-gray-300 px-3 py-1.5">Net Payable</td>
                    <td className="border border-gray-300 px-3 py-1.5 text-right">{formatINR(slipPayroll.netPayable)}</td>
                  </tr>
                </tbody>
              </table>
              <div className="mt-8 flex justify-between text-xs">
                <span>Employee Signature</span>
                <span>Authorized Signatory</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Employee Ledger Modal */}
      <Modal
        open={!!ledgerData}
        onClose={() => setLedgerData(null)}
        title={`Employee Ledger: ${ledgerData?.fullName} (${ledgerData?.employeeCode})`}
        maxWidth="max-w-3xl"
      >
        {ledgerData && (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-[#f8f9fa] uppercase dark:bg-[#1f2228]">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Voucher</th>
                    <th className="px-3 py-2">Account</th>
                    <th className="px-3 py-2">Description</th>
                    <th className="px-3 py-2 text-right">Debit</th>
                    <th className="px-3 py-2 text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(ledgerData.journalLines ?? []).length === 0 ? (
                    <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-500">No accounting entries yet</td></tr>
                  ) : (
                    ledgerData.journalLines.map((l: any) => (
                      <tr key={l.id}>
                        <td className="px-3 py-2">{formatDateDDMMYYYY(l.journalEntry.entryDate)}</td>
                        <td className="px-3 py-2 font-mono">{l.journalEntry.voucherNumber}</td>
                        <td className="px-3 py-2">{l.account.name}</td>
                        <td className="px-3 py-2">{l.narration || l.journalEntry.description}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.debit)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.credit)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
