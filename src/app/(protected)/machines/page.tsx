"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, Pencil, Plus, Trash2, Wrench } from "lucide-react";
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
import { exportToExcel, exportToPdf, ExportColumn } from "@/lib/export";

const DEFAULT_MACHINE_FORM = {
  name: "",
  machineType: "Single Needle Lockstitch",
  brand: "",
  model: "",
  serialNumber: "",
  purchaseDate: "",
  purchasePrice: "0",
  condition: "GOOD",
  lastServiceDate: "",
  nextServiceDate: "",
  warrantyDetails: "",
};

function toDateInputValue(val?: string | null): string {
  if (!val) return "";
  return String(val).slice(0, 10);
}

export default function MachinesPage() {
  const { company } = useApp();
  const { year: istYear, month: istMonth } = useMemo(() => getISTYearMonth(), []);
  const defaultFyStart = istMonth >= 4 ? istYear : istYear - 1;

  const [machines, setMachines] = useState<any[]>([]);
  const [maintenances, setMaintenances] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removingMaintId, setRemovingMaintId] = useState<string | null>(null);
  const [clearingMaint, setClearingMaint] = useState(false);

  const [confirmAction, setConfirmAction] = useState<
    | { type: "removeMachine"; machine: any; requiredWord: "REMOVE" }
    | { type: "removeMaint"; record: any; requiredWord: "REMOVE" }
    | { type: "clearAllMaint"; requiredWord: "CLEAR" }
    | null
  >(null);
  const [confirmText, setConfirmText] = useState("");

  const [histPeriod, setHistPeriod] = useState<"all" | "month" | "year">("all");
  const [histMonth, setHistMonth] = useState<string>(() => getISTDateString().slice(0, 7));
  const [histYear, setHistYear] = useState<string>(() => `FY-${defaultFyStart}`);
  const [histMachineId, setHistMachineId] = useState<string>("");

  const yearOptions = useMemo(() => {
    const opts: { value: string; label: string }[] = [];
    for (let y = defaultFyStart + 1; y >= defaultFyStart - 3; y--) {
      opts.push({
        value: `FY-${y}`,
        label: `FY ${y}-${String(y + 1).slice(-2)} (Apr ${y} - Mar ${y + 1})`,
      });
    }
    for (let y = istYear + 1; y >= istYear - 3; y--) {
      opts.push({
        value: `CAL-${y}`,
        label: `Calendar Year ${y} (Jan - Dec)`,
      });
    }
    return opts;
  }, [defaultFyStart, istYear]);

  const [addOpen, setAddOpen] = useState(false);
  const [editingMachineId, setEditingMachineId] = useState<string | null>(null);
  const [mForm, setMForm] = useState(DEFAULT_MACHINE_FORM);

  const [maintOpen, setMaintOpen] = useState(false);
  const [rForm, setRForm] = useState({
    machineId: "",
    repairDate: getISTDateString(),
    problemDescription: "",
    technicianName: "",
    serviceCharges: "0",
    sparePartsCost: "0",
    downtimeHours: "0",
    nextServiceDate: "",
    conditionAfter: "GOOD",
    paymentMethod: "CASH",
    accountId: "",
  });

  const loadData = useCallback(async () => {
    const params = new URLSearchParams({ period: histPeriod });
    if (histPeriod === "month" && histMonth) params.set("month", histMonth);
    if (histPeriod === "year" && histYear) params.set("year", histYear);
    if (histMachineId) params.set("machineId", histMachineId);

    const res = await fetch(`/api/machines?${params.toString()}`);
    if (res.ok) {
      const d = await res.json();
      const activeMachines = d.machines ?? [];
      setMachines(activeMachines);
      setMaintenances(d.maintenances ?? []);
      const cba = d.cashBankAccounts ?? [];
      setAccounts(cba);
      setRForm((f) => {
        const hasCurrentMachine = activeMachines.some((m: any) => m.id === f.machineId);
        const nextMachineId = hasCurrentMachine ? f.machineId : (activeMachines[0]?.id ?? "");
        const nextAccountId = f.accountId || cba[0]?.id || "";
        if (nextMachineId === f.machineId && nextAccountId === f.accountId) return f;
        return { ...f, machineId: nextMachineId, accountId: nextAccountId };
      });
    }
  }, [histPeriod, histMonth, histYear, histMachineId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function openAddMachineModal() {
    setError(null);
    setEditingMachineId(null);
    setMForm(DEFAULT_MACHINE_FORM);
    setAddOpen(true);
  }

  function openEditMachineModal(machine: any) {
    setError(null);
    setEditingMachineId(machine.id);
    setMForm({
      name: machine.name || "",
      machineType: machine.machineType || "",
      brand: machine.brand || "",
      model: machine.model || "",
      serialNumber: machine.serialNumber || "",
      purchaseDate: toDateInputValue(machine.purchaseDate),
      purchasePrice: String(machine.purchasePrice ?? 0),
      condition: machine.condition || "GOOD",
      lastServiceDate: toDateInputValue(machine.lastServiceDate),
      nextServiceDate: toDateInputValue(machine.nextServiceDate),
      warrantyDetails: machine.warrantyDetails || "",
    });
    setAddOpen(true);
  }

  async function handleSaveMachine(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    const isEditing = Boolean(editingMachineId);
    try {
      const res = await fetch(isEditing ? `/api/machines/${editingMachineId}` : "/api/machines", {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mForm),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || (isEditing ? "Failed to update machine" : "Failed to add machine"));
        return;
      }
      setSuccess(
        `Machine ${d.machine.name} (${d.machine.machineCode}) ${isEditing ? "updated" : "added"}.`
      );
      setEditingMachineId(null);
      setMForm(DEFAULT_MACHINE_FORM);
      setAddOpen(false);
      await loadData();
    } catch {
      setError(isEditing ? "Network error while updating machine." : "Network error while adding machine.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddMaintenance(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/machines/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rForm),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || "Failed to record maintenance");
        return;
      }
      setSuccess(`Maintenance ${d.maintenance.maintenanceNumber} saved & posted to accounting.`);
      setMaintOpen(false);
      await loadData();
    } catch {
      setError("Network error while recording maintenance.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleRemoveMachine(machine: any) {
    if (removingId || clearingMaint || removingMaintId) return;
    setConfirmText("");
    setConfirmAction({ type: "removeMachine", machine, requiredWord: "REMOVE" });
  }

  function handleRemoveMaintenance(record: any) {
    if (removingMaintId || clearingMaint || removingId) return;
    setConfirmText("");
    setConfirmAction({ type: "removeMaint", record, requiredWord: "REMOVE" });
  }

  function handleClearAllMaintenance() {
    if (clearingMaint || removingMaintId || removingId || maintenances.length === 0) return;
    setConfirmText("");
    setConfirmAction({ type: "clearAllMaint", requiredWord: "CLEAR" });
  }

  const isConfirmMatch =
    Boolean(confirmAction) &&
    confirmText.trim().toUpperCase() === confirmAction?.requiredWord;

  const isConfirmBusy = Boolean(removingId || removingMaintId || clearingMaint);

  async function handleConfirmSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmAction || !isConfirmMatch || isConfirmBusy) return;

    setError(null);
    setSuccess(null);

    if (confirmAction.type === "removeMachine") {
      const machine = confirmAction.machine;
      setRemovingId(machine.id);
      try {
        const res = await fetch(`/api/machines/${machine.id}`, {
          method: "DELETE",
        });
        const d = await res.json();
        if (!res.ok) {
          setError(d.error || "Failed to remove machine");
          return;
        }
        setConfirmAction(null);
        setConfirmText("");
        setSuccess(`Machine ${machine.name} (${machine.machineCode}) removed.`);
        await loadData();
      } catch {
        setError("Network error while removing machine.");
      } finally {
        setRemovingId(null);
      }
      return;
    }

    if (confirmAction.type === "removeMaint") {
      const record = confirmAction.record;
      setRemovingMaintId(record.id);
      try {
        const res = await fetch(`/api/machines/maintenance/${record.id}`, {
          method: "DELETE",
        });
        const d = await res.json();
        if (!res.ok) {
          setError(d.error || "Failed to clear maintenance record");
          return;
        }
        setConfirmAction(null);
        setConfirmText("");
        setSuccess(`Maintenance ${record.maintenanceNumber} cleared & accounting reversed.`);
        await loadData();
      } catch {
        setError("Network error while clearing maintenance record.");
      } finally {
        setRemovingMaintId(null);
      }
      return;
    }

    if (confirmAction.type === "clearAllMaint") {
      setClearingMaint(true);
      try {
        const res = await fetch("/api/machines/maintenance", {
          method: "DELETE",
        });
        const d = await res.json();
        if (!res.ok) {
          setError(d.error || "Failed to clear maintenance history");
          return;
        }
        setConfirmAction(null);
        setConfirmText("");
        setSuccess(`Cleared ${d.clearedCount ?? 0} maintenance history record(s).`);
        await loadData();
      } catch {
        setError("Network error while clearing maintenance history.");
      } finally {
        setClearingMaint(false);
      }
    }
  }

  const maintSummary = useMemo(() => {
    return maintenances.reduce(
      (acc, r) => {
        acc.service += Number(r.serviceCharges || 0);
        acc.parts += Number(r.sparePartsCost || 0);
        acc.total += Number(r.totalCost || 0);
        acc.downtime += Number(r.downtimeHours || 0);
        return acc;
      },
      { service: 0, parts: 0, total: 0, downtime: 0 }
    );
  }, [maintenances]);

  const periodLabel = useMemo(() => {
    if (histPeriod === "month" && histMonth) {
      const [y, m] = histMonth.split("-").map(Number);
      const monthName = new Intl.DateTimeFormat("en-IN", {
        month: "long",
        year: "numeric",
      }).format(new Date(y, (m || 1) - 1, 1));
      return `Monthly (${monthName})`;
    }
    if (histPeriod === "year") {
      const found = yearOptions.find((o) => o.value === histYear);
      return `Yearly (${found?.label || histYear})`;
    }
    return "All Records";
  }, [histPeriod, histMonth, histYear, yearOptions]);

  function buildExportData() {
    const columns: ExportColumn[] = [
      { header: "Maint #", key: "maintenanceNumber", width: 14 },
      { header: "Repair Date", key: "repairDate", width: 13 },
      { header: "Machine ID", key: "machineCode", width: 12 },
      { header: "Machine Name", key: "machineName", width: 22 },
      { header: "Problem Description", key: "problemDescription", width: 28 },
      { header: "Technician", key: "technicianName", width: 16 },
      { header: "Downtime (Hrs)", key: "downtimeHours", width: 14 },
      { header: "Service (Rs.)", key: "serviceCharges", width: 14 },
      { header: "Spare Parts (Rs.)", key: "sparePartsCost", width: 15 },
      { header: "Total Cost (Rs.)", key: "totalCost", width: 15 },
      { header: "Payment", key: "paymentMethod", width: 13 },
      { header: "Next Service", key: "nextServiceDate", width: 13 },
    ];

    const rows: Record<string, unknown>[] = maintenances.map((r) => ({
      maintenanceNumber: r.maintenanceNumber,
      repairDate: formatDateDDMMYYYY(r.repairDate),
      machineCode: r.machine?.machineCode || "-",
      machineName: r.machine?.name || "-",
      problemDescription: r.problemDescription || "-",
      technicianName: r.technicianName || "-",
      downtimeHours: Number(r.downtimeHours || 0),
      serviceCharges: Number(r.serviceCharges || 0),
      sparePartsCost: Number(r.sparePartsCost || 0),
      totalCost: Number(r.totalCost || 0),
      paymentMethod: r.paymentMethod || "-",
      nextServiceDate: formatDateDDMMYYYY(r.nextServiceDate),
    }));

    rows.push({
      maintenanceNumber: "TOTAL",
      repairDate: `${maintenances.length} records`,
      machineCode: "",
      machineName: "",
      problemDescription: "",
      technicianName: "",
      downtimeHours: Number(maintSummary.downtime.toFixed(2)),
      serviceCharges: Number(maintSummary.service.toFixed(2)),
      sparePartsCost: Number(maintSummary.parts.toFixed(2)),
      totalCost: Number(maintSummary.total.toFixed(2)),
      paymentMethod: "",
      nextServiceDate: "",
    });

    const slugPeriod =
      histPeriod === "month"
        ? `monthly-${histMonth}`
        : histPeriod === "year"
          ? `yearly-${histYear.toLowerCase()}`
          : "all";

    return { columns, rows, filename: `machine-maintenance-${slugPeriod}` };
  }

  function handleExportPdf() {
    if (maintenances.length === 0) return;
    const { columns, rows, filename } = buildExportData();
    const machineFilterText = histMachineId
      ? machines.find((m) => m.id === histMachineId)?.name || "Selected Machine"
      : "All Machines";
    exportToPdf(
      filename,
      "Machine Maintenance & Repair History",
      `Period: ${periodLabel} | Machine: ${machineFilterText}`,
      columns,
      rows,
      company?.companyName || "Siddhi Vinayak Creation",
      "landscape"
    );
  }

  async function handleExportExcel() {
    if (maintenances.length === 0) return;
    const { columns, rows, filename } = buildExportData();
    await exportToExcel(filename, "Maintenance History", columns, rows);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Machines &amp; Maintenance</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            Sewing, overlock &amp; embroidery machine register, service reminders &amp; repair costs
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setMaintOpen(true)}>
            <Wrench className="h-4 w-4" /> Log Repair / Service
          </Button>
          <Button onClick={openAddMachineModal}>
            <Plus className="h-4 w-4" /> Add Machine
          </Button>
        </div>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      {/* Machine Register */}
      <Card>
        <CardHeader title={`Machine Register (${machines.length})`} />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
              <tr>
                <th className="px-4 py-3">Machine ID</th>
                <th className="px-4 py-3">Name &amp; Brand</th>
                <th className="px-4 py-3">Condition</th>
                <th className="px-4 py-3">Last Service</th>
                <th className="px-4 py-3">Next Service</th>
                <th className="px-4 py-3 text-right">Total Maint. Spend</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#272b33]">
              {machines.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-[#5a6069]">
                    No machines registered yet. Click &quot;Add Machine&quot; to add one.
                  </td>
                </tr>
              ) : (
                machines.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{m.machineCode}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{m.name}</p>
                      <p className="text-xs text-[#5a6069]">{m.brand} {m.model} • {m.machineType}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={m.condition === "NEEDS_REPAIR" || m.condition === "OUT_OF_SERVICE" ? "danger" : "success"}>
                        {m.condition.replace(/_/g, " ")}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs">{formatDateDDMMYYYY(m.lastServiceDate)}</td>
                    <td className="px-4 py-3 text-xs font-medium">{formatDateDDMMYYYY(m.nextServiceDate)}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatINR(m.totalMaintenanceCost)} ({m.maintenanceCount})
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={Boolean(removingId)}
                          onClick={() => openEditMachineModal(m)}
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          loading={removingId === m.id}
                          disabled={Boolean(removingId && removingId !== m.id)}
                          onClick={() => handleRemoveMachine(m)}
                          className="text-[#dc2626] hover:bg-[#fee2e2] hover:text-[#b91c1c] dark:hover:bg-[#3b1515]"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Maintenance History */}
      <Card>
        <CardHeader
          title={`Maintenance & Repair History (${maintenances.length})`}
          subtitle={`${periodLabel} • Total Spend: ${formatINR(maintSummary.total)}`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={maintenances.length === 0}
                onClick={handleExportPdf}
              >
                <Download className="h-4 w-4" /> PDF
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={maintenances.length === 0}
                onClick={handleExportExcel}
              >
                <FileSpreadsheet className="h-4 w-4" /> Excel
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={clearingMaint}
                disabled={maintenances.length === 0 || Boolean(removingMaintId)}
                onClick={handleClearAllMaintenance}
                className="text-[#dc2626] hover:bg-[#fee2e2] hover:text-[#b91c1c] dark:hover:bg-[#3b1515]"
              >
                <Trash2 className="h-4 w-4" /> Clear History
              </Button>
            </div>
          }
        />
        <div className="flex flex-wrap items-end gap-3 border-b border-[#e2e5e9] bg-[#f8f9fa] px-5 py-3 dark:border-[#272b33] dark:bg-[#1f2228]">
          <div>
            <Label className="mb-1 text-xs">Period</Label>
            <Select
              value={histPeriod}
              onChange={(e) => setHistPeriod(e.target.value as "all" | "month" | "year")}
              className="h-9 min-w-[140px] text-xs"
            >
              <option value="all">All Records</option>
              <option value="month">Monthly</option>
              <option value="year">Yearly</option>
            </Select>
          </div>
          {histPeriod === "month" && (
            <div>
              <Label className="mb-1 text-xs">Select Month</Label>
              <Input
                type="month"
                value={histMonth}
                onChange={(e) => setHistMonth(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          )}
          {histPeriod === "year" && (
            <div>
              <Label className="mb-1 text-xs">Select Year / FY</Label>
              <Select
                value={histYear}
                onChange={(e) => setHistYear(e.target.value)}
                className="h-9 min-w-[230px] text-xs"
              >
                {yearOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div>
            <Label className="mb-1 text-xs">Machine</Label>
            <Select
              value={histMachineId}
              onChange={(e) => setHistMachineId(e.target.value)}
              className="h-9 min-w-[180px] text-xs"
            >
              <option value="">All Machines</option>
              {machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.machineCode})
                </option>
              ))}
            </Select>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-4 text-xs text-[#5a6069] dark:text-[#9ca3af]">
            <span>Service: <strong className="text-[#141517] dark:text-[#f4f5f6]">{formatINR(maintSummary.service)}</strong></span>
            <span>Parts: <strong className="text-[#141517] dark:text-[#f4f5f6]">{formatINR(maintSummary.parts)}</strong></span>
            <span>Downtime: <strong className="text-[#141517] dark:text-[#f4f5f6]">{maintSummary.downtime}h</strong></span>
            <span>Total: <strong className="text-[#dc2626]">{formatINR(maintSummary.total)}</strong></span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
              <tr>
                <th className="px-4 py-3">Date &amp; #</th>
                <th className="px-4 py-3">Machine</th>
                <th className="px-4 py-3">Problem &amp; Technician</th>
                <th className="px-4 py-3 text-right">Service + Parts</th>
                <th className="px-4 py-3 text-right">Total Cost</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#272b33]">
              {maintenances.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-[#5a6069]">No maintenance records found for this filter.</td></tr>
              ) : (
                maintenances.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs">{r.maintenanceNumber}</p>
                      <p className="text-xs text-[#5a6069]">{formatDateDDMMYYYY(r.repairDate)}</p>
                    </td>
                    <td className="px-4 py-3">{r.machine.name} ({r.machine.machineCode})</td>
                    <td className="px-4 py-3">
                      <p>{r.problemDescription}</p>
                      <p className="text-xs text-[#5a6069]">Tech: {r.technicianName} • Downtime: {r.downtimeHours}h</p>
                    </td>
                    <td className="px-4 py-3 text-right text-xs tabular-nums">
                      {formatINR(r.serviceCharges)} + {formatINR(r.sparePartsCost)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#dc2626]">
                      {formatINR(r.totalCost)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        loading={removingMaintId === r.id}
                        disabled={clearingMaint || Boolean(removingMaintId && removingMaintId !== r.id)}
                        onClick={() => handleRemoveMaintenance(r)}
                        className="text-[#dc2626] hover:bg-[#fee2e2] hover:text-[#b91c1c] dark:hover:bg-[#3b1515]"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add / Edit Machine Modal */}
      <Modal
        open={addOpen}
        onClose={() => {
          if (!submitting) {
            setAddOpen(false);
            setEditingMachineId(null);
          }
        }}
        title={editingMachineId ? "Edit Machine Details" : "Add Machine to Register"}
      >
        <form onSubmit={handleSaveMachine} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label required>Machine Name</Label>
            <Input value={mForm.name} onChange={(e) => setMForm({ ...mForm, name: e.target.value })} required />
          </div>
          <div>
            <Label required>Machine Type</Label>
            <Input value={mForm.machineType} onChange={(e) => setMForm({ ...mForm, machineType: e.target.value })} required />
          </div>
          <div>
            <Label>Brand</Label>
            <Input value={mForm.brand} onChange={(e) => setMForm({ ...mForm, brand: e.target.value })} />
          </div>
          <div>
            <Label>Model</Label>
            <Input value={mForm.model} onChange={(e) => setMForm({ ...mForm, model: e.target.value })} />
          </div>
          <div>
            <Label>Serial Number</Label>
            <Input value={mForm.serialNumber} onChange={(e) => setMForm({ ...mForm, serialNumber: e.target.value })} />
          </div>
          <div>
            <Label>Condition</Label>
            <Select value={mForm.condition} onChange={(e) => setMForm({ ...mForm, condition: e.target.value })}>
              <option value="EXCELLENT">Excellent</option>
              <option value="GOOD">Good</option>
              <option value="FAIR">Fair</option>
              <option value="NEEDS_REPAIR">Needs Repair</option>
              <option value="OUT_OF_SERVICE">Out of Service</option>
            </Select>
          </div>
          <div>
            <Label>Purchase Date</Label>
            <Input type="date" value={mForm.purchaseDate} onChange={(e) => setMForm({ ...mForm, purchaseDate: e.target.value })} />
          </div>
          <div>
            <Label>Purchase Price (₹)</Label>
            <Input type="number" min="0" value={mForm.purchasePrice} onChange={(e) => setMForm({ ...mForm, purchasePrice: e.target.value })} />
          </div>
          <div>
            <Label>Last Service Date</Label>
            <Input type="date" value={mForm.lastServiceDate} onChange={(e) => setMForm({ ...mForm, lastServiceDate: e.target.value })} />
          </div>
          <div>
            <Label>Next Service Date</Label>
            <Input type="date" value={mForm.nextServiceDate} onChange={(e) => setMForm({ ...mForm, nextServiceDate: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <Label>Warranty Details</Label>
            <Input value={mForm.warrantyDetails} onChange={(e) => setMForm({ ...mForm, warrantyDetails: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setAddOpen(false);
                setEditingMachineId(null);
              }}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              {editingMachineId ? "Update Machine" : "Save Machine"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Record Maintenance Modal */}
      <Modal open={maintOpen} onClose={() => setMaintOpen(false)} title="Record Machine Repair / Service">
        <form onSubmit={handleAddMaintenance} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label required>Machine</Label>
            <Select value={rForm.machineId} onChange={(e) => setRForm({ ...rForm, machineId: e.target.value })} required>
              {machines.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.machineCode})</option>)}
            </Select>
          </div>
          <div>
            <Label required>Repair / Service Date</Label>
            <Input type="date" value={rForm.repairDate} onChange={(e) => setRForm({ ...rForm, repairDate: e.target.value })} required />
          </div>
          <div className="sm:col-span-2">
            <Label required>Problem Description</Label>
            <Input value={rForm.problemDescription} onChange={(e) => setRForm({ ...rForm, problemDescription: e.target.value })} required />
          </div>
          <div>
            <Label required>Technician Name</Label>
            <Input value={rForm.technicianName} onChange={(e) => setRForm({ ...rForm, technicianName: e.target.value })} required />
          </div>
          <div>
            <Label>Downtime (Hours)</Label>
            <Input type="number" step="0.5" min="0" value={rForm.downtimeHours} onChange={(e) => setRForm({ ...rForm, downtimeHours: e.target.value })} />
          </div>
          <div>
            <Label>Service Charges (₹)</Label>
            <Input type="number" step="0.01" min="0" value={rForm.serviceCharges} onChange={(e) => setRForm({ ...rForm, serviceCharges: e.target.value })} />
          </div>
          <div>
            <Label>Spare Parts Cost (₹)</Label>
            <Input type="number" step="0.01" min="0" value={rForm.sparePartsCost} onChange={(e) => setRForm({ ...rForm, sparePartsCost: e.target.value })} />
          </div>
          <div>
            <Label>Next Service Date</Label>
            <Input type="date" value={rForm.nextServiceDate} onChange={(e) => setRForm({ ...rForm, nextServiceDate: e.target.value })} />
          </div>
          <div>
            <Label>Condition After Service</Label>
            <Select value={rForm.conditionAfter} onChange={(e) => setRForm({ ...rForm, conditionAfter: e.target.value })}>
              <option value="EXCELLENT">Excellent</option>
              <option value="GOOD">Good</option>
              <option value="FAIR">Fair</option>
              <option value="NEEDS_REPAIR">Needs Repair</option>
            </Select>
          </div>
          <div>
            <Label required>Payment Method</Label>
            <Select value={rForm.paymentMethod} onChange={(e) => setRForm({ ...rForm, paymentMethod: e.target.value })}>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CREDIT">Credit</option>
            </Select>
          </div>
          <div>
            <Label>Cash / Bank Account</Label>
            <Select value={rForm.accountId} onChange={(e) => setRForm({ ...rForm, accountId: e.target.value })}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setMaintOpen(false)} disabled={submitting}>Cancel</Button>
            <Button type="submit" loading={submitting}>Save Maintenance</Button>
          </div>
        </form>
      </Modal>

      {/* Typed Confirmation Modal */}
      <Modal
        open={Boolean(confirmAction)}
        onClose={() => {
          if (!isConfirmBusy) {
            setConfirmAction(null);
            setConfirmText("");
          }
        }}
        title={
          confirmAction?.type === "removeMachine"
            ? "Confirm Machine Removal"
            : confirmAction?.type === "removeMaint"
              ? "Confirm Maintenance Entry Removal"
              : "Confirm Clear Maintenance History"
        }
      >
        {confirmAction && (
          <form onSubmit={handleConfirmSubmit} className="space-y-4">
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] p-3 text-sm text-[#991b1b] dark:border-[#7f1d1d] dark:bg-[#2a1215] dark:text-[#fca5a5]">
              {confirmAction.type === "removeMachine" && (
                <p>
                  You are about to remove machine{" "}
                  <strong>
                    {confirmAction.machine.name} ({confirmAction.machine.machineCode})
                  </strong>{" "}
                  from the active register.
                </p>
              )}
              {confirmAction.type === "removeMaint" && (
                <p>
                  You are about to clear maintenance entry{" "}
                  <strong>{confirmAction.record.maintenanceNumber}</strong> (
                  {confirmAction.record.machine?.name}) and reverse its linked accounting entry.
                </p>
              )}
              {confirmAction.type === "clearAllMaint" && (
                <p>
                  You are about to clear <strong>all {maintenances.length} maintenance history record(s)</strong>{" "}
                  and reverse their linked accounting entries.
                </p>
              )}
            </div>

            <div>
              <Label required>
                Type{" "}
                <span className="rounded bg-[#eef0f2] px-1.5 py-0.5 font-mono text-xs font-bold text-[#141517] dark:bg-[#23262d] dark:text-[#f4f5f6]">
                  {confirmAction.requiredWord}
                </span>{" "}
                to confirm
              </Label>
              <Input
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={`Type ${confirmAction.requiredWord} here`}
                autoFocus
                required
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isConfirmBusy}
                onClick={() => {
                  setConfirmAction(null);
                  setConfirmText("");
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="danger"
                loading={isConfirmBusy}
                disabled={!isConfirmMatch}
              >
                {confirmAction.type === "clearAllMaint" ? "Confirm Clear History" : "Confirm Remove"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
