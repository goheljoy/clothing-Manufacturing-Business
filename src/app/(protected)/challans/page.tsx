"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, FileCheck, FileX, Plus, Printer, Search, Trash2 } from "lucide-react";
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
import { downloadChallanPdf } from "@/lib/export";

export default function ChallansPage() {
  const { company } = useApp();
  const [challans, setChallans] = useState<any[]>([]);
  const [parties, setParties] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    challanType: "DELIVERY",
    challanDate: getISTDateString(),
    partyId: "",
    partyName: "",
    partyAddress: "",
    partyMobile: "",
    transportDetails: "",
    vehicleNumber: "",
    remarks: "",
    status: "FINALIZED",
  });
  const [items, setItems] = useState([
    { itemDescription: "", designNumber: "", color: "", size: "", quantity: "1", unit: "PIECE", rate: "0" },
  ]);

  // Print preview state
  const [printChallan, setPrintChallan] = useState<any | null>(null);
  const [paperSize, setPaperSize] = useState<"A4" | "A5">("A4");
  const [copyMode, setCopyMode] = useState<"ORIGINAL" | "DUPLICATE" | "BOTH">("BOTH");

  const loadData = useCallback(async () => {
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (typeFilter) params.set("type", typeFilter);
    const res = await fetch(`/api/challans?${params.toString()}`);
    if (res.ok) {
      const d = await res.json();
      setChallans(d.challans ?? []);
      setParties(d.parties ?? []);
      setUnits(d.units ?? []);
    }
  }, [search, typeFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("new") === "1") setCreateOpen(true);
  }, []);

  async function handleCreateChallan(saveStatus: "DRAFT" | "FINALIZED") {
    setError(null);
    const res = await fetch("/api/challans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        partyId: form.partyId || null,
        status: saveStatus,
        items: items.map((i) => ({
          ...i,
          quantity: Number(i.quantity),
          rate: Number(i.rate || 0),
        })),
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to save challan");
      return;
    }
    setSuccess(`Challan ${d.challan.challanNumber} saved as ${saveStatus}.`);
    setCreateOpen(false);
    setItems([{ itemDescription: "", designNumber: "", color: "", size: "", quantity: "1", unit: "PIECE", rate: "0" }]);
    loadData();
  }

  async function handleFinalize(id: string) {
    const res = await fetch(`/api/challans/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "FINALIZE" }),
    });
    if (res.ok) {
      setSuccess("Challan finalized.");
      loadData();
    }
  }

  async function handleCancelChallan(id: string) {
    const reason = window.prompt("Enter cancellation reason (preserved in audit history):");
    if (!reason || reason.trim().length < 3) return;
    const res = await fetch(`/api/challans/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "CANCEL", cancelReason: reason }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Cancellation failed");
      return;
    }
    setSuccess("Challan cancelled with audit log.");
    loadData();
  }

  function buildPdfPayload(ch: any) {
    return {
      companyName: company?.companyName || "Siddhi Vinayak Creation",
      companyAddress: company?.address || "",
      companyMobile: company?.mobile || "",
      companyGstin: company?.showGstinOnPrint ? company?.gstin : null,
      challanNumber: ch.challanNumber,
      challanType: ch.challanType,
      challanDate: ch.challanDate,
      status: ch.status,
      partyName: ch.partyName,
      partyAddress: ch.partyAddress,
      partyMobile: ch.partyMobile,
      transportDetails: ch.transportDetails,
      vehicleNumber: ch.vehicleNumber,
      totalQuantity: ch.totalQuantity,
      totalAmount: ch.totalAmount,
      remarks: ch.remarks,
      items: ch.items,
      paperSize,
      copyLabel: copyMode === "BOTH" ? undefined : copyMode,
      footerNote: company?.printFooterNote,
    };
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Challan Management &amp; Printing</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            Material Inward, Outward, Job Work, Delivery &amp; Return Challans (A4 / A5, Original &amp; Duplicate)
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" /> Create Challan
        </Button>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      <Card className="no-print">
        <CardHeader
          title={`Challans (${challans.length})`}
          action={
            <div className="flex flex-wrap gap-2">
              <Select className="h-9 w-48" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                <option value="">All Challan Types</option>
                <option value="MATERIAL_INWARD">Material Inward</option>
                <option value="MATERIAL_OUTWARD">Material Outward</option>
                <option value="JOB_WORK">Job Work</option>
                <option value="DELIVERY">Delivery</option>
                <option value="MATERIAL_RETURN">Material Return</option>
              </Select>
              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9ca3af]" />
                <Input className="h-9 pl-9" placeholder="Search challan # or party..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
              <tr>
                <th className="px-4 py-3">Challan # &amp; Date</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Party</th>
                <th className="px-4 py-3 text-right">Items / Total Qty</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#272b33]">
              {challans.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-xs text-[#5a6069]">No challans found.</td></tr>
              ) : (
                challans.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold">{c.challanNumber}</p>
                      <p className="text-xs text-[#5a6069]">{formatDateDDMMYYYY(c.challanDate)}</p>
                    </td>
                    <td className="px-4 py-3"><Badge>{c.challanType.replace(/_/g, " ")}</Badge></td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{c.partyName}</p>
                      <p className="text-xs text-[#5a6069]">{c.vehicleNumber || c.transportDetails || "-"}</p>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {c.items.length} items ({c.totalQuantity})
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(c.totalAmount)}</td>
                    <td className="px-4 py-3">
                      <Badge variant={c.status === "FINALIZED" ? "success" : c.status === "CANCELLED" ? "danger" : "warning"}>
                        {c.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => setPrintChallan(c)}>
                          <Printer className="h-3.5 w-3.5" /> Print / PDF
                        </Button>
                        {c.status === "DRAFT" && (
                          <Button size="sm" variant="success" onClick={() => handleFinalize(c.id)}>
                            <FileCheck className="h-3.5 w-3.5" /> Finalize
                          </Button>
                        )}
                        {c.status === "FINALIZED" && (
                          <Button size="sm" variant="danger" onClick={() => handleCancelChallan(c.id)}>
                            <FileX className="h-3.5 w-3.5" /> Cancel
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

      {/* Create Challan Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create New Challan" maxWidth="max-w-4xl">
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <Label required>Challan Type</Label>
              <Select value={form.challanType} onChange={(e) => setForm({ ...form, challanType: e.target.value })}>
                <option value="DELIVERY">Delivery Challan</option>
                <option value="MATERIAL_INWARD">Material Inward Challan</option>
                <option value="MATERIAL_OUTWARD">Material Outward Challan</option>
                <option value="JOB_WORK">Job Work Challan</option>
                <option value="MATERIAL_RETURN">Material Return Challan</option>
              </Select>
            </div>
            <div>
              <Label required>Challan Date</Label>
              <Input type="date" value={form.challanDate} onChange={(e) => setForm({ ...form, challanDate: e.target.value })} />
            </div>
            <div>
              <Label>Select Saved Party</Label>
              <Select
                value={form.partyId}
                onChange={(e) => {
                  const p = parties.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    partyId: e.target.value,
                    partyName: p ? p.name : form.partyName,
                    partyAddress: p ? p.address || "" : form.partyAddress,
                    partyMobile: p ? p.mobile || "" : form.partyMobile,
                  });
                }}
              >
                <option value="">Manual Entry</option>
                {parties.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.partyType})</option>)}
              </Select>
            </div>
            <div>
              <Label required>Party Name</Label>
              <Input value={form.partyName} onChange={(e) => setForm({ ...form, partyName: e.target.value })} required />
            </div>
            <div>
              <Label>Party Mobile</Label>
              <Input value={form.partyMobile} onChange={(e) => setForm({ ...form, partyMobile: e.target.value })} />
            </div>
            <div>
              <Label>Vehicle / Transport Details</Label>
              <Input value={form.vehicleNumber} onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value })} placeholder="GJ-05-XX-1234 / Tempo" />
            </div>
            <div className="sm:col-span-3">
              <Label>Party Address</Label>
              <Input value={form.partyAddress} onChange={(e) => setForm({ ...form, partyAddress: e.target.value })} />
            </div>
          </div>

          {/* Items Table */}
          <div className="rounded-lg border border-[#e2e5e9] p-3 dark:border-[#272b33]">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold">Challan Items</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { itemDescription: "", designNumber: "", color: "", size: "", quantity: "1", unit: "PIECE", rate: "0" },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Row
              </Button>
            </div>
            <div className="space-y-2">
              {items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-2 gap-2 sm:grid-cols-8">
                  <Input
                    className="sm:col-span-2"
                    placeholder="Item Description *"
                    value={item.itemDescription}
                    onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, itemDescription: e.target.value } : r)))}
                  />
                  <Input
                    placeholder="Design #"
                    value={item.designNumber}
                    onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, designNumber: e.target.value } : r)))}
                  />
                  <Input
                    placeholder="Color"
                    value={item.color}
                    onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, color: e.target.value } : r)))}
                  />
                  <Input
                    type="number"
                    step="0.001"
                    min="0.001"
                    placeholder="Qty *"
                    value={item.quantity}
                    onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))}
                  />
                  <Select
                    value={item.unit}
                    onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r)))}
                  >
                    {units.map((u) => <option key={u.id} value={u.code}>{u.code}</option>)}
                  </Select>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Rate (₹)"
                    value={item.rate}
                    onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r)))}
                  />
                  <div className="flex items-center justify-end">
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems((p) => p.filter((_, i) => i !== idx))}
                        className="p-2 text-[#dc2626]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <Label>Remarks</Label>
            <Input value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="button" variant="secondary" onClick={() => handleCreateChallan("DRAFT")}>Save as Draft</Button>
            <Button type="button" onClick={() => handleCreateChallan("FINALIZED")}>Finalize Challan</Button>
          </div>
        </div>
      </Modal>

      {/* Print / PDF Preview */}
      {printChallan && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 p-4 print:static print:bg-white print:p-0">
          <div className="mx-auto max-w-4xl space-y-4">
            {/* Controls hidden in print */}
            <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 shadow-lg">
              <div className="flex items-center gap-2">
                <Select className="h-9 w-28" value={paperSize} onChange={(e) => setPaperSize(e.target.value as any)}>
                  <option value="A4">A4 Size</option>
                  <option value="A5">A5 Size</option>
                </Select>
                <Select className="h-9 w-44" value={copyMode} onChange={(e) => setCopyMode(e.target.value as any)}>
                  <option value="BOTH">Original + Duplicate</option>
                  <option value="ORIGINAL">Original Only</option>
                  <option value="DUPLICATE">Duplicate Only</option>
                </Select>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => downloadChallanPdf(buildPdfPayload(printChallan))}>
                  <Download className="h-4 w-4" /> Download PDF
                </Button>
                <Button size="sm" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" /> Print Now
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setPrintChallan(null)}>Close</Button>
              </div>
            </div>

            {(copyMode === "BOTH" ? ["ORIGINAL FOR RECIPIENT", "DUPLICATE FOR OFFICE"] : [copyMode]).map(
              (copyLabel, idx, arr) => (
                <div
                  key={copyLabel}
                  className={`print-only-container mx-auto bg-white p-6 text-[#141517] shadow-xl print:shadow-none ${
                    paperSize === "A5" ? "max-w-[148mm]" : "max-w-[210mm]"
                  } ${idx < arr.length - 1 ? "print-page-break" : ""}`}
                >
                  <div className="border border-gray-400 p-4">
                    <div className="flex items-start justify-between border-b border-gray-300 pb-3">
                      <div className="flex items-center gap-3">
                        {company?.logoFileId && (
                          <img src={`/api/files/${company.logoFileId}`} alt="Logo" className="h-12 w-12 object-contain" />
                        )}
                        <div>
                          <h2 className="text-lg font-bold">{company?.companyName}</h2>
                          <p className="text-xs text-gray-600">{company?.address}</p>
                          <p className="text-xs text-gray-600">
                            Mob: {company?.mobile}
                            {company?.showGstinOnPrint && company?.gstin ? ` | GSTIN: ${company.gstin}` : ""}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="border border-gray-800 px-2 py-0.5 text-[10px] font-bold">{copyLabel}</span>
                        <p className="mt-1 text-sm font-bold">{printChallan.challanType.replace(/_/g, " ")}</p>
                        {printChallan.status === "CANCELLED" && (
                          <span className="text-xs font-bold text-red-600">[CANCELLED]</span>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <p><strong>To Party:</strong> {printChallan.partyName}</p>
                        {printChallan.partyAddress && <p>{printChallan.partyAddress}</p>}
                        {printChallan.partyMobile && <p>Mobile: {printChallan.partyMobile}</p>}
                      </div>
                      <div className="text-right">
                        <p><strong>Challan No:</strong> {printChallan.challanNumber}</p>
                        <p><strong>Date:</strong> {formatDateDDMMYYYY(printChallan.challanDate)}</p>
                        {printChallan.vehicleNumber && <p><strong>Vehicle / Transport:</strong> {printChallan.vehicleNumber}</p>}
                      </div>
                    </div>

                    <table className="mt-4 w-full border-collapse border border-gray-300 text-xs">
                      <thead>
                        <tr className="bg-gray-100">
                          <th className="border border-gray-300 px-2 py-1.5 text-left">#</th>
                          <th className="border border-gray-300 px-2 py-1.5 text-left">Item Description</th>
                          <th className="border border-gray-300 px-2 py-1.5 text-left">Design</th>
                          <th className="border border-gray-300 px-2 py-1.5 text-left">Color / Size</th>
                          <th className="border border-gray-300 px-2 py-1.5 text-right">Qty</th>
                          <th className="border border-gray-300 px-2 py-1.5 text-left">Unit</th>
                          <th className="border border-gray-300 px-2 py-1.5 text-right">Rate</th>
                          <th className="border border-gray-300 px-2 py-1.5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {printChallan.items.map((item: any, i: number) => (
                          <tr key={item.id}>
                            <td className="border border-gray-300 px-2 py-1">{i + 1}</td>
                            <td className="border border-gray-300 px-2 py-1">{item.itemDescription}</td>
                            <td className="border border-gray-300 px-2 py-1">{item.designNumber || "-"}</td>
                            <td className="border border-gray-300 px-2 py-1">
                              {[item.color, item.size].filter(Boolean).join(" / ") || "-"}
                            </td>
                            <td className="border border-gray-300 px-2 py-1 text-right">{item.quantity}</td>
                            <td className="border border-gray-300 px-2 py-1">{item.unit}</td>
                            <td className="border border-gray-300 px-2 py-1 text-right">{item.rate > 0 ? formatINR(item.rate) : "-"}</td>
                            <td className="border border-gray-300 px-2 py-1 text-right">{item.amount > 0 ? formatINR(item.amount) : "-"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <div className="mt-3 flex justify-between text-xs font-semibold">
                      <span>Total Quantity: {printChallan.totalQuantity}</span>
                      {printChallan.totalAmount > 0 && <span>Total Amount: {formatINR(printChallan.totalAmount)}</span>}
                    </div>
                    {printChallan.remarks && <p className="mt-2 text-xs"><strong>Remarks:</strong> {printChallan.remarks}</p>}

                    <div className="mt-10 flex justify-between text-xs">
                      <div className="border-t border-gray-400 pt-1 px-4">Receiver Signature</div>
                      <div className="border-t border-gray-400 pt-1 px-4">Authorized Signatory</div>
                    </div>
                    {company?.printFooterNote && (
                      <p className="mt-4 border-t border-gray-200 pt-2 text-[10px] text-gray-500">
                        {company.printFooterNote}
                      </p>
                    )}
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
