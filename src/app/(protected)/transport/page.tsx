"use client";

import React, { useCallback, useEffect, useState } from "react";
import { IndianRupee, Plus } from "lucide-react";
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

export default function TransportPage() {
  const [records, setRecords] = useState<any[]>([]);
  const [providers, setProviders] = useState<any[]>([]);
  const [challans, setChallans] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({
    transportDate: getISTDateString(),
    partyId: "",
    providerName: "",
    pickupLocation: "",
    deliveryLocation: "",
    challanId: "",
    goodsDescription: "",
    quantity: "",
    vehicleNumber: "",
    porterCharge: "0",
    loadingCharge: "0",
    unloadingCharge: "0",
    additionalCharge: "0",
    paymentStatus: "PAID",
    paidAmount: "0",
    paymentMethod: "CASH",
    accountId: "",
    notes: "",
  });

  const [payModal, setPayModal] = useState<any | null>(null);
  const [payForm, setPayForm] = useState({
    paymentDate: getISTDateString(),
    amount: "",
    paymentMethod: "CASH",
    accountId: "",
  });

  const loadData = useCallback(async () => {
    const res = await fetch("/api/transport");
    if (res.ok) {
      const d = await res.json();
      setRecords(d.records ?? []);
      setProviders(d.providers ?? []);
      setChallans(d.challans ?? []);
      const cba = d.cashBankAccounts ?? [];
      setAccounts(cba);
      if (cba.length && !form.accountId) {
        setForm((f) => ({ ...f, accountId: cba[0].id }));
        setPayForm((f) => ({ ...f, accountId: cba[0].id }));
      }
    }
  }, [form.accountId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const computedTotal =
    Number(form.porterCharge || 0) +
    Number(form.loadingCharge || 0) +
    Number(form.unloadingCharge || 0) +
    Number(form.additionalCharge || 0);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/transport", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        partyId: form.partyId || null,
        challanId: form.challanId || null,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to save transport record");
      return;
    }
    setSuccess(`Transport record ${d.record.transportNumber} saved & posted once to accounting.`);
    setAddOpen(false);
    loadData();
  }

  async function handleSettle(e: React.FormEvent) {
    e.preventDefault();
    if (!payModal) return;
    const res = await fetch(`/api/transport/${payModal.id}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payForm),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Payment failed");
      return;
    }
    setSuccess("Transport balance settled.");
    setPayModal(null);
    loadData();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Porter &amp; Transportation</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            Porter, loading, unloading &amp; tempo charges linked directly to accounting without duplicates
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Transport Record
        </Button>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      <Card>
        <CardHeader title={`Transport History (${records.length})`} />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
              <tr>
                <th className="px-4 py-3">Date &amp; #</th>
                <th className="px-4 py-3">Provider &amp; Vehicle</th>
                <th className="px-4 py-3">Route &amp; Goods</th>
                <th className="px-4 py-3 text-right">Porter / Load / Unload</th>
                <th className="px-4 py-3 text-right">Total Cost</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#272b33]">
              {records.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-xs text-[#5a6069]">No transport records yet.</td></tr>
              ) : (
                records.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs">{r.transportNumber}</p>
                      <p className="text-xs text-[#5a6069]">{formatDateDDMMYYYY(r.transportDate)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{r.providerName}</p>
                      <p className="text-xs text-[#5a6069]">{r.vehicleNumber || "-"}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs font-medium">{r.pickupLocation} &rarr; {r.deliveryLocation}</p>
                      <p className="text-xs text-[#5a6069]">
                        {r.goodsDescription} {r.challan ? `(${r.challan.challanNumber})` : ""}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right text-xs tabular-nums">
                      P: {formatINR(r.porterCharge)} | L: {formatINR(r.loadingCharge)} | U: {formatINR(r.unloadingCharge)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#dc2626]">
                      {formatINR(r.totalCost)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={r.paymentStatus === "PAID" ? "success" : "warning"}>
                        {r.paymentStatus}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {r.paymentStatus !== "PAID" && (
                        <Button
                          size="sm"
                          variant="success"
                          onClick={() => {
                            setPayForm((f) => ({
                              ...f,
                              amount: String(r.totalCost - r.paidAmount),
                              paymentDate: getISTDateString(),
                            }));
                            setPayModal(r);
                          }}
                        >
                          <IndianRupee className="h-3.5 w-3.5" /> Pay Due
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add Transport Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Record Porter / Transport Expense" maxWidth="max-w-3xl">
        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <Label required>Transport Date</Label>
            <Input type="date" value={form.transportDate} onChange={(e) => setForm({ ...form, transportDate: e.target.value })} required />
          </div>
          <div>
            <Label>Select Saved Provider</Label>
            <Select
              value={form.partyId}
              onChange={(e) => {
                const p = providers.find((x) => x.id === e.target.value);
                setForm({ ...form, partyId: e.target.value, providerName: p ? p.name : form.providerName });
              }}
            >
              <option value="">Custom / Manual</option>
              {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
          <div>
            <Label required>Porter / Provider Name</Label>
            <Input value={form.providerName} onChange={(e) => setForm({ ...form, providerName: e.target.value })} required />
          </div>
          <div>
            <Label required>Pickup Location</Label>
            <Input value={form.pickupLocation} onChange={(e) => setForm({ ...form, pickupLocation: e.target.value })} required />
          </div>
          <div>
            <Label required>Delivery Location</Label>
            <Input value={form.deliveryLocation} onChange={(e) => setForm({ ...form, deliveryLocation: e.target.value })} required />
          </div>
          <div>
            <Label>Related Challan</Label>
            <Select value={form.challanId} onChange={(e) => setForm({ ...form, challanId: e.target.value })}>
              <option value="">None</option>
              {challans.map((c) => <option key={c.id} value={c.id}>{c.challanNumber} - {c.partyName}</option>)}
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Label required>Material / Goods Description</Label>
            <Input value={form.goodsDescription} onChange={(e) => setForm({ ...form, goodsDescription: e.target.value })} required />
          </div>
          <div>
            <Label>Vehicle Number</Label>
            <Input value={form.vehicleNumber} onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value })} />
          </div>
          <div>
            <Label>Porter Charge (₹)</Label>
            <Input type="number" step="0.01" min="0" value={form.porterCharge} onChange={(e) => setForm({ ...form, porterCharge: e.target.value })} />
          </div>
          <div>
            <Label>Loading Charge (₹)</Label>
            <Input type="number" step="0.01" min="0" value={form.loadingCharge} onChange={(e) => setForm({ ...form, loadingCharge: e.target.value })} />
          </div>
          <div>
            <Label>Unloading + Other (₹)</Label>
            <Input type="number" step="0.01" min="0" value={form.unloadingCharge} onChange={(e) => setForm({ ...form, unloadingCharge: e.target.value })} />
          </div>
          <div>
            <Label required>Payment Status</Label>
            <Select value={form.paymentStatus} onChange={(e) => setForm({ ...form, paymentStatus: e.target.value })}>
              <option value="PAID">Paid</option>
              <option value="UNPAID">Unpaid (Credit)</option>
              <option value="PARTIAL">Partial</option>
            </Select>
          </div>
          <div>
            <Label required>Payment Method</Label>
            <Select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CREDIT">Credit</option>
            </Select>
          </div>
          <div>
            <Label>Cash / Bank Account</Label>
            <Select value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </div>
          {form.paymentStatus === "PARTIAL" && (
            <div>
              <Label required>Paid Now (₹)</Label>
              <Input type="number" step="0.01" min="0" value={form.paidAmount} onChange={(e) => setForm({ ...form, paidAmount: e.target.value })} required />
            </div>
          )}
          <div className="sm:col-span-3 flex items-center justify-between rounded-lg bg-[#f5f6f7] p-3 text-sm dark:bg-[#1f2228]">
            <span>Total Transport Cost:</span>
            <strong className="text-lg tabular-nums">{formatINR(computedTotal)}</strong>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-3">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit">Save Transport Record</Button>
          </div>
        </form>
      </Modal>

      {/* Settle Unpaid Transport Modal */}
      <Modal open={!!payModal} onClose={() => setPayModal(null)} title={`Settle Transport: ${payModal?.transportNumber}`} maxWidth="max-w-md">
        <form onSubmit={handleSettle} className="space-y-4">
          <div>
            <Label required>Payment Date</Label>
            <Input type="date" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} required />
          </div>
          <div>
            <Label required>Amount (₹)</Label>
            <Input type="number" step="0.01" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} required />
          </div>
          <div>
            <Label required>Method</Label>
            <Select value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
            </Select>
          </div>
          <div>
            <Label required>Cash / Bank Account</Label>
            <Select value={payForm.accountId} onChange={(e) => setPayForm({ ...payForm, accountId: e.target.value })} required>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPayModal(null)}>Cancel</Button>
            <Button type="submit" variant="success">Record Payment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
