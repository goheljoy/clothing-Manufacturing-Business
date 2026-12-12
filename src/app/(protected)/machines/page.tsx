"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Wrench } from "lucide-react";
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
import { formatDateDDMMYYYY, getISTDateString } from "@/lib/date";
import { formatINR } from "@/lib/decimal";

const DEFAULT_MACHINE_FORM = {
  name: "",
  machineType: "Single Needle Lockstitch",
  brand: "",
  model: "",
  serialNumber: "",
  purchaseDate: "",
  purchasePrice: "0",
  condition: "GOOD",
  nextServiceDate: "",
  warrantyDetails: "",
};

export default function MachinesPage() {
  const [machines, setMachines] = useState<any[]>([]);
  const [maintenances, setMaintenances] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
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
    const res = await fetch("/api/machines");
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
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleAddMachine(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/machines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mForm),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || "Failed to add machine");
        return;
      }
      setSuccess(`Machine ${d.machine.name} (${d.machine.machineCode}) added.`);
      setMForm(DEFAULT_MACHINE_FORM);
      setAddOpen(false);
      await loadData();
    } catch {
      setError("Network error while adding machine.");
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

  async function handleRemoveMachine(machine: any) {
    if (removingId) return;
    const confirmed = window.confirm(
      `Remove ${machine.name} (${machine.machineCode}) from the active machine register?`
    );
    if (!confirmed) return;

    setError(null);
    setSuccess(null);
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
      setSuccess(`Machine ${machine.name} (${machine.machineCode}) removed.`);
      await loadData();
    } catch {
      setError("Network error while removing machine.");
    } finally {
      setRemovingId(null);
    }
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
          <Button onClick={() => setAddOpen(true)}>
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
        <CardHeader title="Maintenance &amp; Repair History" />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
              <tr>
                <th className="px-4 py-3">Date &amp; #</th>
                <th className="px-4 py-3">Machine</th>
                <th className="px-4 py-3">Problem &amp; Technician</th>
                <th className="px-4 py-3 text-right">Service + Parts</th>
                <th className="px-4 py-3 text-right">Total Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#272b33]">
              {maintenances.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-xs text-[#5a6069]">No maintenance records yet.</td></tr>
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
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add Machine Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Machine to Register">
        <form onSubmit={handleAddMachine} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
            <Label>Purchase Date</Label>
            <Input type="date" value={mForm.purchaseDate} onChange={(e) => setMForm({ ...mForm, purchaseDate: e.target.value })} />
          </div>
          <div>
            <Label>Purchase Price (₹)</Label>
            <Input type="number" min="0" value={mForm.purchasePrice} onChange={(e) => setMForm({ ...mForm, purchasePrice: e.target.value })} />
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
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)} disabled={submitting}>Cancel</Button>
            <Button type="submit" loading={submitting}>Save Machine</Button>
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
    </div>
  );
}
