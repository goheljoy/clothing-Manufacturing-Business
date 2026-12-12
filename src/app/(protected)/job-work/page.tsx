"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowDownToLine, IndianRupee, Plus } from "lucide-react";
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

export default function JobWorkPage() {
  const [jobWorks, setJobWorks] = useState<any[]>([]);
  const [jobWorkers, setJobWorkers] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    partyId: "",
    workType: "Stitching",
    designNumber: "",
    batchId: "",
    materialDescription: "",
    quantityIssued: "",
    ratePerPiece: "",
    issueDate: getISTDateString(),
    expectedReturnDate: "",
    createChallan: true,
    notes: "",
  });

  const [receiveModal, setReceiveModal] = useState<any | null>(null);
  const [recForm, setRecForm] = useState({
    receiptDate: getISTDateString(),
    quantityReceived: "",
    rejectedQuantity: "0",
    notes: "",
  });

  const [payModal, setPayModal] = useState<any | null>(null);
  const [payForm, setPayForm] = useState({
    paymentDate: getISTDateString(),
    amount: "",
    paymentMethod: "CASH",
    accountId: "",
    referenceNumber: "",
  });

  const loadData = useCallback(async () => {
    const [jwRes, expRes] = await Promise.all([fetch("/api/job-work"), fetch("/api/expenses")]);
    if (jwRes.ok) {
      const d = await jwRes.json();
      setJobWorks(d.jobWorks ?? []);
      setJobWorkers(d.jobWorkers ?? []);
      setBatches(d.batches ?? []);
      if (d.jobWorkers?.length && !form.partyId) {
        setForm((f) => ({ ...f, partyId: d.jobWorkers[0].id }));
      }
    }
    if (expRes.ok) {
      const d = await expRes.json();
      const cba = d.cashBankAccounts ?? [];
      setAccounts(cba);
      if (cba.length && !payForm.accountId) {
        setPayForm((f) => ({ ...f, accountId: cba[0].id }));
      }
    }
  }, [form.partyId, payForm.accountId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/job-work", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, batchId: form.batchId || null }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to issue job work");
      return;
    }
    setSuccess(`Job work ${d.jobWork.jobNumber} issued.`);
    setCreateOpen(false);
    loadData();
  }

  async function handleReceive(e: React.FormEvent) {
    e.preventDefault();
    if (!receiveModal) return;
    setError(null);
    const res = await fetch(`/api/job-work/${receiveModal.id}/receive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(recForm),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to record return");
      return;
    }
    setSuccess("Job work return recorded & contractor ledger updated.");
    setReceiveModal(null);
    loadData();
  }

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    if (!payModal) return;
    setError(null);
    const res = await fetch(`/api/job-work/${payModal.id}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payForm),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Payment failed");
      return;
    }
    setSuccess("Job worker payment recorded.");
    setPayModal(null);
    loadData();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Job Work Management</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            External contractors, material issue challans, partial returns, rejections &amp; payments
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Issue Job Work
        </Button>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      <Card>
        <CardHeader title={`Job Work Orders (${jobWorks.length})`} />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
              <tr>
                <th className="px-4 py-3">Job # &amp; Date</th>
                <th className="px-4 py-3">Contractor</th>
                <th className="px-4 py-3">Work &amp; Design</th>
                <th className="px-4 py-3 text-right">Issued / Rec / Pend</th>
                <th className="px-4 py-3 text-right">Bill / Paid / Due</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#272b33]">
              {jobWorks.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-[#5a6069]">
                    No job work orders yet. Click &ldquo;Issue Job Work&rdquo; to assign external work.
                  </td>
                </tr>
              ) : (
                jobWorks.map((j) => (
                  <tr key={j.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold">{j.jobNumber}</p>
                      <p className="text-xs text-[#5a6069]">{formatDateDDMMYYYY(j.issueDate)}</p>
                      {j.challan && <p className="text-[11px] text-blue-600">{j.challan.challanNumber}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{j.party.name}</p>
                      <p className="text-xs text-[#5a6069]">{j.party.mobile}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{j.workType} — {j.designNumber}</p>
                      <p className="text-xs text-[#5a6069]">{j.materialDescription} @ {formatINR(j.ratePerPiece)}/pc</p>
                    </td>
                    <td className="px-4 py-3 text-right text-xs tabular-nums">
                      <div>Issued: <strong>{j.quantityIssued}</strong></div>
                      <div className="text-emerald-600">Rec: {j.quantityReceived} (Rej: {j.rejectedQuantity})</div>
                      <div className="text-amber-600">Pend: {j.pendingQuantity}</div>
                    </td>
                    <td className="px-4 py-3 text-right text-xs tabular-nums">
                      <div>Bill: <strong>{formatINR(j.totalAmount)}</strong></div>
                      <div className="text-emerald-600">Paid: {formatINR(j.paidAmount)}</div>
                      <div className="font-bold text-[#dc2626]">Due: {formatINR(j.outstandingAmount)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={j.status === "COMPLETED" ? "success" : "warning"}>
                        {j.status.replace("_", " ")}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        {j.pendingQuantity > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setRecForm({
                                receiptDate: getISTDateString(),
                                quantityReceived: String(j.pendingQuantity),
                                rejectedQuantity: "0",
                                notes: "",
                              });
                              setReceiveModal(j);
                            }}
                          >
                            <ArrowDownToLine className="h-3.5 w-3.5" /> Receive
                          </Button>
                        )}
                        {j.outstandingAmount > 0 && (
                          <Button
                            size="sm"
                            variant="success"
                            onClick={() => {
                              setPayForm((f) => ({
                                ...f,
                                amount: String(j.outstandingAmount),
                                paymentDate: getISTDateString(),
                              }));
                              setPayModal(j);
                            }}
                          >
                            <IndianRupee className="h-3.5 w-3.5" /> Pay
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

      {/* Issue Job Work Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Issue Job Work">
        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label required>Job Worker / Contractor</Label>
            <Select value={form.partyId} onChange={(e) => setForm({ ...form, partyId: e.target.value })} required>
              <option value="">-- Select Job Worker --</option>
              {jobWorkers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
          <div>
            <Label required>Work Type</Label>
            <Input value={form.workType} onChange={(e) => setForm({ ...form, workType: e.target.value })} required placeholder="e.g. Embroidery, Stitching" />
          </div>
          <div>
            <Label required>Design Number</Label>
            <Input value={form.designNumber} onChange={(e) => setForm({ ...form, designNumber: e.target.value })} required />
          </div>
          <div>
            <Label>Linked Production Batch</Label>
            <Select value={form.batchId} onChange={(e) => setForm({ ...form, batchId: e.target.value })}>
              <option value="">None</option>
              {batches.map((b) => <option key={b.id} value={b.id}>{b.batchNumber} - {b.productName}</option>)}
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Label required>Material Issued Description</Label>
            <Input value={form.materialDescription} onChange={(e) => setForm({ ...form, materialDescription: e.target.value })} required placeholder="e.g. Cut Kurti Panels (Maroon Cotton)" />
          </div>
          <div>
            <Label required>Quantity Issued (Pieces)</Label>
            <Input type="number" min="1" value={form.quantityIssued} onChange={(e) => setForm({ ...form, quantityIssued: e.target.value })} required />
          </div>
          <div>
            <Label required>Rate per Piece (₹)</Label>
            <Input type="number" step="0.01" min="0.01" value={form.ratePerPiece} onChange={(e) => setForm({ ...form, ratePerPiece: e.target.value })} required />
          </div>
          <div>
            <Label required>Issue Date</Label>
            <Input type="date" value={form.issueDate} onChange={(e) => setForm({ ...form, issueDate: e.target.value })} required />
          </div>
          <div>
            <Label>Expected Return Date</Label>
            <Input type="date" value={form.expectedReturnDate} onChange={(e) => setForm({ ...form, expectedReturnDate: e.target.value })} />
          </div>
          <label className="flex items-center gap-2 text-xs sm:col-span-2">
            <input type="checkbox" checked={form.createChallan} onChange={(e) => setForm({ ...form, createChallan: e.target.checked })} />
            Automatically generate a finalized Job Work Challan
          </label>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Issue Job Work</Button>
          </div>
        </form>
      </Modal>

      {/* Receive Return Modal */}
      <Modal open={!!receiveModal} onClose={() => setReceiveModal(null)} title={`Receive Return: ${receiveModal?.jobNumber}`} maxWidth="max-w-md">
        <form onSubmit={handleReceive} className="space-y-4">
          <p className="text-xs text-[#5a6069]">Pending Qty: <strong>{receiveModal?.pendingQuantity}</strong> pcs</p>
          <div>
            <Label required>Return Date</Label>
            <Input type="date" value={recForm.receiptDate} onChange={(e) => setRecForm({ ...recForm, receiptDate: e.target.value })} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label required>Good Pieces Received</Label>
              <Input type="number" min="0" value={recForm.quantityReceived} onChange={(e) => setRecForm({ ...recForm, quantityReceived: e.target.value })} required />
            </div>
            <div>
              <Label>Rejected Pieces</Label>
              <Input type="number" min="0" value={recForm.rejectedQuantity} onChange={(e) => setRecForm({ ...recForm, rejectedQuantity: e.target.value })} />
            </div>
          </div>
          <div>
            <Label>Notes</Label>
            <Input value={recForm.notes} onChange={(e) => setRecForm({ ...recForm, notes: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReceiveModal(null)}>Cancel</Button>
            <Button type="submit">Save Return &amp; Bill</Button>
          </div>
        </form>
      </Modal>

      {/* Pay Job Worker Modal */}
      <Modal open={!!payModal} onClose={() => setPayModal(null)} title={`Pay Job Worker: ${payModal?.jobNumber}`} maxWidth="max-w-md">
        <form onSubmit={handlePay} className="space-y-4">
          <p className="text-xs text-[#5a6069]">Outstanding Balance: <strong className="text-[#dc2626]">{formatINR(payModal?.outstandingAmount ?? 0)}</strong></p>
          <div>
            <Label required>Payment Date</Label>
            <Input type="date" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} required />
          </div>
          <div>
            <Label required>Amount (₹)</Label>
            <Input type="number" step="0.01" min="1" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} required />
          </div>
          <div>
            <Label required>Method</Label>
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
