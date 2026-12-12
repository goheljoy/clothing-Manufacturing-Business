"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, Plus, RotateCcw, Trash2, Upload } from "lucide-react";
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

export default function SalesPurchasesPage() {
  const [tab, setTab] = useState<"sales" | "purchases" | "payments">("sales");
  const [sales, setSales] = useState<any[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [materials, setMaterials] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // New Sale Modal
  const [saleOpen, setSaleOpen] = useState(false);
  const [saleForm, setSaleForm] = useState({
    saleDate: getISTDateString(),
    partyId: "",
    receivedAmount: "0",
    paymentMethod: "CREDIT",
    accountId: "",
    attachmentFileId: "",
    notes: "",
  });
  const [saleItems, setSaleItems] = useState([
    { batchId: "", productName: "", designNumber: "", color: "", size: "", quantity: "1", rate: "0", discount: "0", gstPercent: "5" },
  ]);

  // New Purchase Modal
  const [purOpen, setPurOpen] = useState(false);
  const [purForm, setPurForm] = useState({
    purchaseDate: getISTDateString(),
    supplierBillNo: "",
    partyId: "",
    transportCharge: "0",
    paidAmount: "0",
    paymentMethod: "CREDIT",
    accountId: "",
    attachmentFileId: "",
    notes: "",
  });
  const [purItems, setPurItems] = useState([
    { materialId: "", quantity: "1", rate: "0", discount: "0", gstPercent: "5" },
  ]);

  // Payment / Receipt / Contra Modal
  const [pmtOpen, setPmtOpen] = useState(false);
  const [pmtForm, setPmtForm] = useState({
    paymentDate: getISTDateString(),
    direction: "INBOUND",
    saleId: "",
    purchaseId: "",
    partyId: "",
    amount: "",
    paymentMethod: "BANK_TRANSFER",
    accountId: "",
    contraAccountId: "",
    referenceNumber: "",
    notes: "",
  });

  // Sale Return / Purchase Return
  const [saleRetModal, setSaleRetModal] = useState<any | null>(null);
  const [saleRetForm, setSaleRetForm] = useState({ returnDate: getISTDateString(), totalReturnAmount: "", gstReversed: "0", reason: "" });

  const [purRetModal, setPurRetModal] = useState<any | null>(null);
  const [purRetForm, setPurRetForm] = useState({ materialId: "", quantity: "", returnDate: getISTDateString(), totalReturnAmount: "", gstReversed: "0", reason: "" });

  const loadAll = useCallback(async () => {
    const [sRes, pRes, pmRes] = await Promise.all([
      fetch("/api/sales"),
      fetch("/api/purchases"),
      fetch("/api/payments"),
    ]);
    if (sRes.ok) {
      const d = await sRes.json();
      setSales(d.sales ?? []);
      setCustomers(d.customers ?? []);
      setBatches(d.batches ?? []);
      const cba = d.cashBankAccounts ?? [];
      setAccounts(cba);
      if (d.customers?.length && !saleForm.partyId) setSaleForm((f) => ({ ...f, partyId: d.customers[0].id }));
      if (cba.length && !saleForm.accountId) {
        setSaleForm((f) => ({ ...f, accountId: cba[0].id }));
        setPurForm((f) => ({ ...f, accountId: cba[0].id }));
        setPmtForm((f) => ({ ...f, accountId: cba[0].id, contraAccountId: cba[1]?.id || cba[0].id }));
      }
    }
    if (pRes.ok) {
      const d = await pRes.json();
      setPurchases(d.purchases ?? []);
      setSuppliers(d.suppliers ?? []);
      setMaterials(d.materials ?? []);
      if (d.suppliers?.length && !purForm.partyId) setPurForm((f) => ({ ...f, partyId: d.suppliers[0].id }));
      if (d.materials?.length && !purItems[0]?.materialId) {
        setPurItems([{ materialId: d.materials[0].id, quantity: "1", rate: "0", discount: "0", gstPercent: "5" }]);
      }
    }
    if (pmRes.ok) {
      const d = await pmRes.json();
      setPayments(d.payments ?? []);
    }
  }, [saleForm.partyId, saleForm.accountId, purForm.partyId, purItems]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get("tab");
    if (t === "sales" || t === "purchases" || t === "payments") setTab(t);
    if (sp.get("new") === "1") {
      if (t === "payments") setPmtOpen(true);
      else if (t === "purchases") setPurOpen(true);
      else setSaleOpen(true);
    }
  }, []);

  async function uploadAttachment(file: File, target: "sale" | "purchase") {
    const compressed = await compressImageIfNeeded(file);
    const fd = new FormData();
    fd.append("file", compressed);
    fd.append("category", target === "sale" ? "INVOICE" : "BILL");
    const res = await fetch("/api/files/upload", { method: "POST", body: fd });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Upload failed");
      return;
    }
    if (target === "sale") setSaleForm((f) => ({ ...f, attachmentFileId: d.file.id }));
    else setPurForm((f) => ({ ...f, attachmentFileId: d.file.id }));
    setSuccess(`File '${d.file.originalName}' attached.`);
  }

  async function handleCreateSale(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...saleForm,
        attachmentFileId: saleForm.attachmentFileId || null,
        items: saleItems.map((i) => ({ ...i, batchId: i.batchId || null })),
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to save sale invoice");
      return;
    }
    setSuccess(`Sales Invoice ${d.sale.invoiceNumber} created.`);
    setSaleOpen(false);
    loadAll();
  }

  async function handleCreatePurchase(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/purchases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...purForm,
        attachmentFileId: purForm.attachmentFileId || null,
        items: purItems,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to save purchase bill");
      return;
    }
    setSuccess(`Purchase Bill ${d.purchase.purchaseNumber} saved & stock updated.`);
    setPurOpen(false);
    loadAll();
  }

  async function handleCreatePayment(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...pmtForm,
        saleId: pmtForm.saleId || null,
        purchaseId: pmtForm.purchaseId || null,
        partyId: pmtForm.partyId || null,
        contraAccountId: pmtForm.direction === "CONTRA" ? pmtForm.contraAccountId : null,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Payment failed");
      return;
    }
    setSuccess(`Voucher ${d.payment.voucherNumber} recorded.`);
    setPmtOpen(false);
    loadAll();
  }

  async function handleSaleReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!saleRetModal) return;
    const res = await fetch("/api/sales/return", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ saleId: saleRetModal.id, ...saleRetForm }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Return failed");
      return;
    }
    setSuccess(`Sales return ${d.saleReturn.returnNumber} recorded.`);
    setSaleRetModal(null);
    loadAll();
  }

  async function handlePurchaseReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!purRetModal) return;
    const res = await fetch("/api/purchases/return", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ purchaseId: purRetModal.id, ...purRetForm }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Return failed");
      return;
    }
    setSuccess(`Purchase return ${d.purchaseReturn.returnNumber} recorded & stock adjusted.`);
    setPurRetModal(null);
    loadAll();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Sales, Purchases &amp; Payments</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            GST Sales Invoices, Raw Material Purchases, Returns, Partial Receipts &amp; Contra Transfers
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setPmtOpen(true)}>
            <ArrowLeftRight className="h-4 w-4" /> Record Payment / Receipt
          </Button>
          <Button variant="outline" onClick={() => setPurOpen(true)}>
            <Plus className="h-4 w-4" /> New Purchase Bill
          </Button>
          <Button onClick={() => setSaleOpen(true)}>
            <Plus className="h-4 w-4" /> New Sale Invoice
          </Button>
        </div>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      {/* Tabs */}
      <div className="flex gap-2 border-b border-[#e2e5e9] pb-3 dark:border-[#272b33]">
        {[
          { key: "sales", label: `Sales Invoices (${sales.length})` },
          { key: "purchases", label: `Purchase Bills (${purchases.length})` },
          { key: "payments", label: `Payment & Receipt Vouchers (${payments.length})` },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as any)}
            className={`rounded-lg px-4 py-2 text-sm font-medium ${
              tab === t.key
                ? "bg-[#141517] text-white dark:bg-[#f4f5f6] dark:text-[#141517]"
                : "bg-white text-[#4b5563] dark:bg-[#16181c] dark:text-[#d1d5db]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Sales Table */}
      {tab === "sales" && (
        <Card>
          <CardHeader title="Sales Invoices" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Invoice # &amp; Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3 text-right">GST</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Received</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {sales.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold">{s.invoiceNumber}</p>
                      <p className="text-xs text-[#5a6069]">{formatDateDDMMYYYY(s.saleDate)}</p>
                    </td>
                    <td className="px-4 py-3 font-medium">{s.party.name}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(s.gstAmount)}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(s.totalAmount)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#16a34a]">{formatINR(s.receivedAmount)}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#dc2626]">{formatINR(s.outstandingAmount)}</td>
                    <td className="px-4 py-3"><Badge variant={s.status === "PAID" ? "success" : "warning"}>{s.status}</Badge></td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        {s.outstandingAmount > 0 && (
                          <Button
                            size="sm"
                            variant="success"
                            onClick={() => {
                              setPmtForm((f) => ({
                                ...f,
                                direction: "INBOUND",
                                saleId: s.id,
                                purchaseId: "",
                                amount: String(s.outstandingAmount),
                              }));
                              setPmtOpen(true);
                            }}
                          >
                            Receive
                          </Button>
                        )}
                        <Button size="sm" variant="outline" onClick={() => setSaleRetModal(s)}>
                          <RotateCcw className="h-3.5 w-3.5" /> Return
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Purchases Table */}
      {tab === "purchases" && (
        <Card>
          <CardHeader title="Purchase Bills" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Bill # &amp; Date</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3 text-right">GST + Trans.</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {purchases.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold">{p.purchaseNumber}</p>
                      <p className="text-xs text-[#5a6069]">{formatDateDDMMYYYY(p.purchaseDate)} {p.supplierBillNo ? `(${p.supplierBillNo})` : ""}</p>
                    </td>
                    <td className="px-4 py-3 font-medium">{p.party.name}</td>
                    <td className="px-4 py-3 text-right text-xs tabular-nums">
                      {formatINR(p.gstAmount)} + {formatINR(p.transportCharge)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(p.totalAmount)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#16a34a]">{formatINR(p.paidAmount)}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#dc2626]">{formatINR(p.outstandingAmount)}</td>
                    <td className="px-4 py-3"><Badge variant={p.status === "PAID" ? "success" : "warning"}>{p.status}</Badge></td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        {p.outstandingAmount > 0 && (
                          <Button
                            size="sm"
                            variant="success"
                            onClick={() => {
                              setPmtForm((f) => ({
                                ...f,
                                direction: "OUTBOUND",
                                purchaseId: p.id,
                                saleId: "",
                                amount: String(p.outstandingAmount),
                              }));
                              setPmtOpen(true);
                            }}
                          >
                            Pay
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setPurRetForm({
                              materialId: p.items[0]?.materialId || "",
                              quantity: "1",
                              returnDate: getISTDateString(),
                              totalReturnAmount: "",
                              gstReversed: "0",
                              reason: "",
                            });
                            setPurRetModal(p);
                          }}
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Return
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Payments Table */}
      {tab === "payments" && (
        <Card>
          <CardHeader title="Payment, Receipt & Contra Vouchers" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Date &amp; Voucher</th>
                  <th className="px-4 py-3">Direction</th>
                  <th className="px-4 py-3">Party / Reference</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {payments.map((pm) => (
                  <tr key={pm.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold">{pm.voucherNumber}</p>
                      <p className="text-xs text-[#5a6069]">{formatDateDDMMYYYY(pm.paymentDate)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={pm.direction === "INBOUND" ? "success" : pm.direction === "OUTBOUND" ? "danger" : "info"}>
                        {pm.direction}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <p>{pm.party?.name || pm.notes || "-"}</p>
                      <p className="text-xs text-[#5a6069]">
                        {pm.sale?.invoiceNumber || pm.purchase?.purchaseNumber || pm.jobWork?.jobNumber || ""}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs">{pm.paymentMethod}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(pm.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* New Sale Modal */}
      <Modal open={saleOpen} onClose={() => setSaleOpen(false)} title="Create Sales Invoice" maxWidth="max-w-4xl">
        <form onSubmit={handleCreateSale} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <Label required>Customer</Label>
              <Select value={saleForm.partyId} onChange={(e) => setSaleForm({ ...saleForm, partyId: e.target.value })} required>
                <option value="">-- Select Customer --</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </div>
            <div>
              <Label required>Sale Date</Label>
              <Input type="date" value={saleForm.saleDate} onChange={(e) => setSaleForm({ ...saleForm, saleDate: e.target.value })} required />
            </div>
            <div>
              <Label>Received Now (₹)</Label>
              <Input type="number" step="0.01" min="0" value={saleForm.receivedAmount} onChange={(e) => setSaleForm({ ...saleForm, receivedAmount: e.target.value })} />
            </div>
            {Number(saleForm.receivedAmount) > 0 && (
              <>
                <div>
                  <Label>Receipt Method</Label>
                  <Select value={saleForm.paymentMethod} onChange={(e) => setSaleForm({ ...saleForm, paymentMethod: e.target.value })}>
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CHEQUE">Cheque</option>
                  </Select>
                </div>
                <div>
                  <Label>Deposit To</Label>
                  <Select value={saleForm.accountId} onChange={(e) => setSaleForm({ ...saleForm, accountId: e.target.value })}>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </Select>
                </div>
              </>
            )}
            <div>
              <Label>Invoice Attachment</Label>
              <input type="file" accept=".png,.jpg,.jpeg,.pdf" className="text-xs" onChange={(e) => e.target.files?.[0] && uploadAttachment(e.target.files[0], "sale")} />
              {saleForm.attachmentFileId && <Badge variant="success"><Upload className="mr-1 h-3 w-3" /> Uploaded</Badge>}
            </div>
          </div>

          <div className="rounded-lg border p-3 dark:border-[#272b33]">
            <div className="mb-2 flex justify-between">
              <span className="text-sm font-semibold">Line Items</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setSaleItems((p) => [...p, { batchId: "", productName: "", designNumber: "", color: "", size: "", quantity: "1", rate: "0", discount: "0", gstPercent: "5" }])}>
                <Plus className="h-3.5 w-3.5" /> Add Item
              </Button>
            </div>
            {saleItems.map((it, idx) => (
              <div key={idx} className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-8">
                <Select
                  className="sm:col-span-2"
                  value={it.batchId}
                  onChange={(e) => {
                    const b = batches.find((x) => x.id === e.target.value);
                    setSaleItems((p) =>
                      p.map((r, i) =>
                        i === idx
                          ? {
                              ...r,
                              batchId: e.target.value,
                              productName: b ? b.productName : r.productName,
                              designNumber: b ? b.designNumber : r.designNumber,
                            }
                          : r
                      )
                    );
                  }}
                >
                  <option value="">Custom Product</option>
                  {batches.map((b) => <option key={b.id} value={b.id}>{b.batchNumber} - {b.productName}</option>)}
                </Select>
                <Input placeholder="Product *" value={it.productName} onChange={(e) => setSaleItems((p) => p.map((r, i) => (i === idx ? { ...r, productName: e.target.value } : r)))} required />
                <Input placeholder="Design #" value={it.designNumber} onChange={(e) => setSaleItems((p) => p.map((r, i) => (i === idx ? { ...r, designNumber: e.target.value } : r)))} />
                <Input type="number" min="1" placeholder="Qty" value={it.quantity} onChange={(e) => setSaleItems((p) => p.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))} required />
                <Input type="number" step="0.01" placeholder="Rate ₹" value={it.rate} onChange={(e) => setSaleItems((p) => p.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r)))} required />
                <Input type="number" step="0.01" placeholder="GST %" value={it.gstPercent} onChange={(e) => setSaleItems((p) => p.map((r, i) => (i === idx ? { ...r, gstPercent: e.target.value } : r)))} />
                <div className="flex items-center justify-end">
                  {saleItems.length > 1 && (
                    <button type="button" onClick={() => setSaleItems((p) => p.filter((_, i) => i !== idx))} className="text-[#dc2626]"><Trash2 className="h-4 w-4" /></button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSaleOpen(false)}>Cancel</Button>
            <Button type="submit">Save Sale Invoice</Button>
          </div>
        </form>
      </Modal>

      {/* New Purchase Modal */}
      <Modal open={purOpen} onClose={() => setPurOpen(false)} title="Record Material Purchase Bill" maxWidth="max-w-4xl">
        <form onSubmit={handleCreatePurchase} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <Label required>Supplier</Label>
              <Select value={purForm.partyId} onChange={(e) => setPurForm({ ...purForm, partyId: e.target.value })} required>
                <option value="">-- Select Supplier --</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </div>
            <div>
              <Label required>Purchase Date</Label>
              <Input type="date" value={purForm.purchaseDate} onChange={(e) => setPurForm({ ...purForm, purchaseDate: e.target.value })} required />
            </div>
            <div>
              <Label>Supplier Bill No.</Label>
              <Input value={purForm.supplierBillNo} onChange={(e) => setPurForm({ ...purForm, supplierBillNo: e.target.value })} />
            </div>
            <div>
              <Label>Transport Charge (₹)</Label>
              <Input type="number" step="0.01" min="0" value={purForm.transportCharge} onChange={(e) => setPurForm({ ...purForm, transportCharge: e.target.value })} />
            </div>
            <div>
              <Label>Paid Now (₹)</Label>
              <Input type="number" step="0.01" min="0" value={purForm.paidAmount} onChange={(e) => setPurForm({ ...purForm, paidAmount: e.target.value })} />
            </div>
            {Number(purForm.paidAmount) > 0 && (
              <div>
                <Label>Paid From</Label>
                <Select value={purForm.accountId} onChange={(e) => setPurForm({ ...purForm, accountId: e.target.value })}>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
              </div>
            )}
            <div>
              <Label>Bill Attachment</Label>
              <input type="file" accept=".png,.jpg,.jpeg,.pdf" className="text-xs" onChange={(e) => e.target.files?.[0] && uploadAttachment(e.target.files[0], "purchase")} />
            </div>
          </div>

          <div className="rounded-lg border p-3 dark:border-[#272b33]">
            <div className="mb-2 flex justify-between">
              <span className="text-sm font-semibold">Purchased Materials (Auto-updates Inventory)</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setPurItems((p) => [...p, { materialId: materials[0]?.id || "", quantity: "1", rate: "0", discount: "0", gstPercent: "5" }])}>
                <Plus className="h-3.5 w-3.5" /> Add Material
              </Button>
            </div>
            {purItems.map((it, idx) => (
              <div key={idx} className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-6">
                <Select className="sm:col-span-2" value={it.materialId} onChange={(e) => setPurItems((p) => p.map((r, i) => (i === idx ? { ...r, materialId: e.target.value } : r)))} required>
                  {materials.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unitCode})</option>)}
                </Select>
                <Input type="number" step="0.001" placeholder="Qty *" value={it.quantity} onChange={(e) => setPurItems((p) => p.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))} required />
                <Input type="number" step="0.01" placeholder="Rate ₹ *" value={it.rate} onChange={(e) => setPurItems((p) => p.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r)))} required />
                <Input type="number" step="0.01" placeholder="GST %" value={it.gstPercent} onChange={(e) => setPurItems((p) => p.map((r, i) => (i === idx ? { ...r, gstPercent: e.target.value } : r)))} />
                <div className="flex items-center justify-end">
                  {purItems.length > 1 && (
                    <button type="button" onClick={() => setPurItems((p) => p.filter((_, i) => i !== idx))} className="text-[#dc2626]"><Trash2 className="h-4 w-4" /></button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPurOpen(false)}>Cancel</Button>
            <Button type="submit">Save Purchase Bill</Button>
          </div>
        </form>
      </Modal>

      {/* Payment / Receipt / Contra Modal */}
      <Modal open={pmtOpen} onClose={() => setPmtOpen(false)} title="Record Payment / Receipt / Contra" maxWidth="max-w-lg">
        <form onSubmit={handleCreatePayment} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label required>Voucher Type</Label>
              <Select value={pmtForm.direction} onChange={(e) => setPmtForm({ ...pmtForm, direction: e.target.value })}>
                <option value="INBOUND">Customer Receipt (In)</option>
                <option value="OUTBOUND">Supplier / Party Payment (Out)</option>
                <option value="CONTRA">Contra (Cash &harr; Bank)</option>
              </Select>
            </div>
            <div>
              <Label required>Date</Label>
              <Input type="date" value={pmtForm.paymentDate} onChange={(e) => setPmtForm({ ...pmtForm, paymentDate: e.target.value })} required />
            </div>
          </div>

          {pmtForm.direction === "INBOUND" && (
            <div>
              <Label>Link to Pending Sales Invoice (Optional)</Label>
              <Select value={pmtForm.saleId} onChange={(e) => setPmtForm({ ...pmtForm, saleId: e.target.value })}>
                <option value="">General Receipt</option>
                {sales.filter((s) => s.outstandingAmount > 0).map((s) => (
                  <option key={s.id} value={s.id}>{s.invoiceNumber} - {s.party.name} (Due: {formatINR(s.outstandingAmount)})</option>
                ))}
              </Select>
            </div>
          )}

          {pmtForm.direction === "OUTBOUND" && (
            <div>
              <Label>Link to Pending Purchase Bill (Optional)</Label>
              <Select value={pmtForm.purchaseId} onChange={(e) => setPmtForm({ ...pmtForm, purchaseId: e.target.value })}>
                <option value="">General Payment</option>
                {purchases.filter((p) => p.outstandingAmount > 0).map((p) => (
                  <option key={p.id} value={p.id}>{p.purchaseNumber} - {p.party.name} (Due: {formatINR(p.outstandingAmount)})</option>
                ))}
              </Select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label required>Amount (₹)</Label>
              <Input type="number" step="0.01" min="0.01" value={pmtForm.amount} onChange={(e) => setPmtForm({ ...pmtForm, amount: e.target.value })} required />
            </div>
            <div>
              <Label required>Method</Label>
              <Select value={pmtForm.paymentMethod} onChange={(e) => setPmtForm({ ...pmtForm, paymentMethod: e.target.value })}>
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CHEQUE">Cheque</option>
              </Select>
            </div>
          </div>

          <div>
            <Label required>{pmtForm.direction === "CONTRA" ? "From Account" : "Cash / Bank Account"}</Label>
            <Select value={pmtForm.accountId} onChange={(e) => setPmtForm({ ...pmtForm, accountId: e.target.value })} required>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </div>

          {pmtForm.direction === "CONTRA" && (
            <div>
              <Label required>Destination Account</Label>
              <Select value={pmtForm.contraAccountId} onChange={(e) => setPmtForm({ ...pmtForm, contraAccountId: e.target.value })} required>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </Select>
            </div>
          )}

          <div>
            <Label>Reference / Notes</Label>
            <Input value={pmtForm.notes} onChange={(e) => setPmtForm({ ...pmtForm, notes: e.target.value })} />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPmtOpen(false)}>Cancel</Button>
            <Button type="submit">Post Voucher</Button>
          </div>
        </form>
      </Modal>

      {/* Sale Return Modal */}
      <Modal open={!!saleRetModal} onClose={() => setSaleRetModal(null)} title={`Sales Return: ${saleRetModal?.invoiceNumber}`} maxWidth="max-w-md">
        <form onSubmit={handleSaleReturn} className="space-y-4">
          <div>
            <Label required>Return Date</Label>
            <Input type="date" value={saleRetForm.returnDate} onChange={(e) => setSaleRetForm({ ...saleRetForm, returnDate: e.target.value })} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label required>Total Return (₹)</Label>
              <Input type="number" step="0.01" value={saleRetForm.totalReturnAmount} onChange={(e) => setSaleRetForm({ ...saleRetForm, totalReturnAmount: e.target.value })} required />
            </div>
            <div>
              <Label>GST Reversed (₹)</Label>
              <Input type="number" step="0.01" value={saleRetForm.gstReversed} onChange={(e) => setSaleRetForm({ ...saleRetForm, gstReversed: e.target.value })} />
            </div>
          </div>
          <div>
            <Label required>Reason</Label>
            <Input value={saleRetForm.reason} onChange={(e) => setSaleRetForm({ ...saleRetForm, reason: e.target.value })} required />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSaleRetModal(null)}>Cancel</Button>
            <Button type="submit">Post Credit Note</Button>
          </div>
        </form>
      </Modal>

      {/* Purchase Return Modal */}
      <Modal open={!!purRetModal} onClose={() => setPurRetModal(null)} title={`Purchase Return: ${purRetModal?.purchaseNumber}`} maxWidth="max-w-md">
        <form onSubmit={handlePurchaseReturn} className="space-y-4">
          <div>
            <Label required>Material</Label>
            <Select value={purRetForm.materialId} onChange={(e) => setPurRetForm({ ...purRetForm, materialId: e.target.value })} required>
              {(purRetModal?.items ?? []).map((it: any) => (
                <option key={it.materialId} value={it.materialId}>{it.material.name}</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label required>Quantity</Label>
              <Input type="number" step="0.001" value={purRetForm.quantity} onChange={(e) => setPurRetForm({ ...purRetForm, quantity: e.target.value })} required />
            </div>
            <div>
              <Label required>Return Date</Label>
              <Input type="date" value={purRetForm.returnDate} onChange={(e) => setPurRetForm({ ...purRetForm, returnDate: e.target.value })} required />
            </div>
            <div>
              <Label required>Total Return (₹)</Label>
              <Input type="number" step="0.01" value={purRetForm.totalReturnAmount} onChange={(e) => setPurRetForm({ ...purRetForm, totalReturnAmount: e.target.value })} required />
            </div>
            <div>
              <Label>GST Reversed (₹)</Label>
              <Input type="number" step="0.01" value={purRetForm.gstReversed} onChange={(e) => setPurRetForm({ ...purRetForm, gstReversed: e.target.value })} />
            </div>
          </div>
          <div>
            <Label required>Reason</Label>
            <Input value={purRetForm.reason} onChange={(e) => setPurRetForm({ ...purRetForm, reason: e.target.value })} required />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPurRetModal(null)}>Cancel</Button>
            <Button type="submit">Post Debit Note</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
