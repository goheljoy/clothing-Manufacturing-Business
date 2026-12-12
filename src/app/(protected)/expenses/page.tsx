"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, RotateCcw, Upload } from "lucide-react";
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
import { formatDateDDMMYYYY, getISTDateString } from "@/lib/date";
import { formatINR } from "@/lib/decimal";
import { compressImageIfNeeded } from "@/lib/image-compress";

export default function ExpensesPage() {
  const { can } = useApp();
  const [expenses, setExpenses] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [parties, setParties] = useState<any[]>([]);
  const [catFilter, setCatFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [form, setForm] = useState({
    expenseDate: getISTDateString(),
    categoryId: "",
    amount: "",
    paidTo: "",
    partyId: "",
    paymentMethod: "CASH",
    accountId: "",
    referenceNumber: "",
    description: "",
    receiptFileId: "",
  });

  const loadData = useCallback(async () => {
    const res = await fetch(`/api/expenses${catFilter ? `?categoryId=${catFilter}` : ""}`);
    if (res.ok) {
      const d = await res.json();
      setExpenses(d.expenses ?? []);
      setCategories(d.categories ?? []);
      setAccounts(d.cashBankAccounts ?? []);
      setParties(d.parties ?? []);
      if (d.categories?.length && !form.categoryId) {
        setForm((f) => ({ ...f, categoryId: d.categories[0].id }));
      }
      if (d.cashBankAccounts?.length && !form.accountId) {
        setForm((f) => ({ ...f, accountId: d.cashBankAccounts[0].id }));
      }
    }
  }, [catFilter, form.categoryId, form.accountId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("new") === "1") setAddOpen(true);
  }, []);

  async function handleReceiptUpload(file: File) {
    const compressed = await compressImageIfNeeded(file);
    const fd = new FormData();
    fd.append("file", compressed);
    fd.append("category", "RECEIPT");
    const res = await fetch("/api/files/upload", { method: "POST", body: fd });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Upload failed");
      return;
    }
    setForm((f) => ({ ...f, receiptFileId: d.file.id }));
    setSuccess(`Receipt '${d.file.originalName}' attached.`);
  }

  async function handleCreateExpense(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        partyId: form.partyId || null,
        receiptFileId: form.receiptFileId || null,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to save expense");
      return;
    }
    setSuccess(`Expense ${d.expense.expenseNumber} saved & posted to accounting.`);
    setAddOpen(false);
    setForm((f) => ({ ...f, amount: "", paidTo: "", referenceNumber: "", description: "", receiptFileId: "" }));
    loadData();
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "CREATE_CATEGORY", name: newCatName }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to add category");
      return;
    }
    setSuccess(`Category '${d.category.name}' added.`);
    setNewCatName("");
    setCatOpen(false);
    loadData();
  }

  async function handleReverse(expId: string) {
    const reason = window.prompt("Enter reason for reversing this expense:");
    if (!reason || reason.trim().length < 3) return;
    const res = await fetch(`/api/expenses/${expId}/reverse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Reversal failed");
      return;
    }
    setSuccess("Expense reversed with offsetting accounting entry.");
    loadData();
  }

  const totalApproved = expenses
    .filter((e) => e.status === "APPROVED")
    .reduce((s, e) => s + e.amount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Daily Expense Management</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            Record every small or large factory &amp; office expense with automatic accounting posting
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setCatOpen(true)}>
            + Custom Category
          </Button>
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Expense
          </Button>
        </div>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      <Card>
        <CardHeader
          title={`Expenses (${expenses.length}) — Total Approved: ${formatINR(totalApproved)}`}
          action={
            <Select className="h-9 w-56" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option value="">All Categories</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
              <tr>
                <th className="px-4 py-3">Date &amp; #</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Paid To &amp; Description</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#272b33]">
              {expenses.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-xs text-[#5a6069]">No expenses recorded yet.</td></tr>
              ) : (
                expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs">{ex.expenseNumber}</p>
                      <p className="text-xs text-[#5a6069]">{formatDateDDMMYYYY(ex.expenseDate)}</p>
                    </td>
                    <td className="px-4 py-3"><Badge>{ex.category.name}</Badge></td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{ex.paidTo}</p>
                      <p className="text-xs text-[#5a6069]">{ex.description || "-"}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {ex.paymentMethod}
                      {ex.receiptFileId && (
                        <a href={`/api/files/${ex.receiptFileId}`} target="_blank" className="ml-2 text-blue-600 underline">
                          Receipt
                        </a>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#dc2626]">
                      {formatINR(ex.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={ex.status === "APPROVED" ? "success" : "danger"}>{ex.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {ex.status === "APPROVED" && can("reverseTransactions") && (
                        <Button size="sm" variant="outline" onClick={() => handleReverse(ex.id)}>
                          <RotateCcw className="h-3.5 w-3.5" /> Reverse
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

      {/* Add Expense Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Record Daily Expense">
        <form onSubmit={handleCreateExpense} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label required>Expense Date</Label>
            <Input type="date" value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} required />
          </div>
          <div>
            <Label required>Category</Label>
            <Select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} required>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
          <div>
            <Label required>Amount (₹)</Label>
            <Input type="number" step="0.01" min="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
          </div>
          <div>
            <Label required>Paid To</Label>
            <Input value={form.paidTo} onChange={(e) => setForm({ ...form, paidTo: e.target.value })} required placeholder="Vendor / Person name" />
          </div>
          <div>
            <Label required>Payment Method</Label>
            <Select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CHEQUE">Cheque</option>
              <option value="CREDIT">Credit (Payable)</option>
            </Select>
          </div>
          {form.paymentMethod !== "CREDIT" && (
            <div>
              <Label required>Cash / Bank Account</Label>
              <Select value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })} required>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </Select>
            </div>
          )}
          <div>
            <Label>Linked Party (Optional)</Label>
            <Select value={form.partyId} onChange={(e) => setForm({ ...form, partyId: e.target.value })}>
              <option value="">None</option>
              {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
          <div>
            <Label>Reference Number</Label>
            <Input value={form.referenceNumber} onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <Label>Description / Notes</Label>
            <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <Label>Receipt Attachment (PNG/JPG/PDF)</Label>
            <div className="flex items-center gap-3">
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf"
                onChange={(e) => e.target.files?.[0] && handleReceiptUpload(e.target.files[0])}
                className="text-xs"
              />
              {form.receiptFileId && <Badge variant="success"><Upload className="mr-1 h-3 w-3" /> Attached</Badge>}
            </div>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit">Save Expense</Button>
          </div>
        </form>
      </Modal>

      {/* Add Custom Category Modal */}
      <Modal open={catOpen} onClose={() => setCatOpen(false)} title="Add Custom Expense Category" maxWidth="max-w-md">
        <form onSubmit={handleAddCategory} className="space-y-4">
          <div>
            <Label required>Category Name</Label>
            <Input value={newCatName} onChange={(e) => setNewCatName(e.target.value)} required placeholder="e.g. Dyeing & Washing Charges" />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCatOpen(false)}>Cancel</Button>
            <Button type="submit">Create Category</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
