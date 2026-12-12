"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Calculator, Factory, Layers, Plus, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Modal,
  Select,
  StatusAlert,
} from "@/components/ui/primitives";
import { formatDateDDMMYYYY, getISTDateString } from "@/lib/date";
import { formatINR } from "@/lib/decimal";

const STAGE_OPTIONS = [
  "FABRIC_RECEIVED",
  "CUTTING",
  "STITCHING",
  "EMBROIDERY",
  "FINISHING",
  "QUALITY_CHECKING",
  "IRONING",
  "PACKING",
  "READY_STOCK",
  "DISPATCH",
];

export default function ProductionPage() {
  const [batches, setBatches] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [materials, setMaterials] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Create Batch Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    designNumber: "",
    categoryId: "",
    productName: "",
    color: "",
    size: "S, M, L, XL",
    plannedQty: "100",
    startDate: getISTDateString(),
    expectedCompletionDate: "",
    notes: "",
  });
  const [consumptions, setConsumptions] = useState<{ materialId: string; quantity: string }[]>([]);

  // Manage Stages & Costing Modal
  const [selectedBatch, setSelectedBatch] = useState<any | null>(null);
  const [stageEdits, setStageEdits] = useState<any[]>([]);
  const [currentStageEdit, setCurrentStageEdit] = useState("FABRIC_RECEIVED");
  const [costEdits, setCostEdits] = useState({
    cuttingCost: "0",
    stitchingCost: "0",
    embroideryCost: "0",
    finishingCost: "0",
    allocatedLaborCost: "0",
    allocatedMachinePowerCost: "0",
    packagingCost: "0",
    transportCost: "0",
    otherOverheadCost: "0",
  });
  const [extraMatId, setExtraMatId] = useState("");
  const [extraMatQty, setExtraMatQty] = useState("");

  const loadData = useCallback(async () => {
    const res = await fetch("/api/production");
    if (res.ok) {
      const d = await res.json();
      setBatches(d.batches ?? []);
      setCategories(d.categories ?? []);
      setMaterials(d.materials ?? []);
      if (d.categories?.length && !form.categoryId) {
        setForm((f) => ({ ...f, categoryId: d.categories[0].id }));
      }
      if (d.materials?.length && !extraMatId) {
        setExtraMatId(d.materials[0].id);
      }
    }
  }, [form.categoryId, extraMatId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function openBatchDetail(batch: any) {
    setSelectedBatch(batch);
    setCurrentStageEdit(batch.currentStage);
    setStageEdits(batch.stages.map((s: any) => ({ ...s })));
    setCostEdits({
      cuttingCost: String(batch.cuttingCost),
      stitchingCost: String(batch.stitchingCost),
      embroideryCost: String(batch.embroideryCost),
      finishingCost: String(batch.finishingCost),
      allocatedLaborCost: String(batch.allocatedLaborCost),
      allocatedMachinePowerCost: String(batch.allocatedMachinePowerCost),
      packagingCost: String(batch.packagingCost),
      transportCost: String(batch.transportCost),
      otherOverheadCost: String(batch.otherOverheadCost),
    });
  }

  async function handleCreateBatch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/production", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        plannedQty: Number(form.plannedQty),
        consumptions: consumptions
          .filter((c) => c.materialId && Number(c.quantity) > 0)
          .map((c) => ({ materialId: c.materialId, quantity: Number(c.quantity) })),
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to create production batch");
      return;
    }
    setSuccess(`Batch ${d.batch.batchNumber} created!`);
    setCreateOpen(false);
    setConsumptions([]);
    loadData();
  }

  async function handleSaveBatchDetails() {
    if (!selectedBatch) return;
    setError(null);
    const payload: any = {
      currentStage: currentStageEdit,
      stages: stageEdits.map((s) => ({
        stage: s.stage,
        receivedQty: Number(s.receivedQty),
        completedQty: Number(s.completedQty),
        rejectedQty: Number(s.rejectedQty),
        notes: s.notes,
      })),
      costs: {
        cuttingCost: Number(costEdits.cuttingCost || 0),
        stitchingCost: Number(costEdits.stitchingCost || 0),
        embroideryCost: Number(costEdits.embroideryCost || 0),
        finishingCost: Number(costEdits.finishingCost || 0),
        allocatedLaborCost: Number(costEdits.allocatedLaborCost || 0),
        allocatedMachinePowerCost: Number(costEdits.allocatedMachinePowerCost || 0),
        packagingCost: Number(costEdits.packagingCost || 0),
        transportCost: Number(costEdits.transportCost || 0),
        otherOverheadCost: Number(costEdits.otherOverheadCost || 0),
      },
    };
    if (extraMatId && Number(extraMatQty) > 0) {
      payload.addConsumption = { materialId: extraMatId, quantity: Number(extraMatQty) };
    }

    const res = await fetch(`/api/production/${selectedBatch.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to update batch");
      return;
    }
    setSuccess(`Batch ${selectedBatch.batchNumber} updated (Cost/pc: ${formatINR(d.batch.costPerPiece)}).`);
    setExtraMatQty("");
    setSelectedBatch(null);
    loadData();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Manufacturing &amp; Production</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            Blouse, Kurti &amp; Co-ord Set batches, 10-stage progress, material consumption &amp; unit costing
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New Production Batch
        </Button>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      {/* Batches Grid/Table */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {batches.map((b) => {
          const pct = b.plannedQty > 0 ? Math.min(100, Math.round((b.completedQty / b.plannedQty) * 100)) : 0;
          return (
            <Card key={b.id} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold">{b.batchNumber}</span>
                    <Badge variant="info">{b.category.name}</Badge>
                    <Badge variant={b.status === "COMPLETED" ? "success" : "warning"}>{b.status}</Badge>
                  </div>
                  <h3 className="mt-1 text-base font-semibold">
                    {b.productName} — Design {b.designNumber}
                  </h3>
                  <p className="text-xs text-[#5a6069]">
                    Color: {b.color} • Size: {b.size} • Start: {formatDateDDMMYYYY(b.startDate)}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => openBatchDetail(b)}>
                  <Layers className="h-3.5 w-3.5" /> Stages &amp; Cost
                </Button>
              </div>

              {/* Progress */}
              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs">
                  <span>Current Stage: <strong>{b.currentStage.replace(/_/g, " ")}</strong></span>
                  <span>{b.completedQty} / {b.plannedQty} pcs ({pct}%)</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#eef0f2] dark:bg-[#23262d]">
                  <div className="h-full bg-[#141517] dark:bg-[#f4f5f6]" style={{ width: `${pct}%` }} />
                </div>
              </div>

              {/* Costing Summary */}
              <div className="mt-4 grid grid-cols-4 gap-2 rounded-lg bg-[#f5f6f7] p-3 text-xs dark:bg-[#1f2228]">
                <div>
                  <p className="text-[#5a6069]">Fabric</p>
                  <p className="font-semibold tabular-nums">{formatINR(b.fabricCost)}</p>
                </div>
                <div>
                  <p className="text-[#5a6069]">Accessories</p>
                  <p className="font-semibold tabular-nums">{formatINR(b.accessoriesCost)}</p>
                </div>
                <div>
                  <p className="text-[#5a6069]">Total Cost</p>
                  <p className="font-semibold tabular-nums">{formatINR(b.totalCost)}</p>
                </div>
                <div>
                  <p className="text-[#5a6069]">Cost / Piece</p>
                  <p className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatINR(b.costPerPiece)}
                  </p>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Create Batch Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Production Batch" maxWidth="max-w-3xl">
        <form onSubmit={handleCreateBatch} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <Label required>Design Number</Label>
              <Input value={form.designNumber} onChange={(e) => setForm({ ...form, designNumber: e.target.value })} required placeholder="e.g. D-2045" />
            </div>
            <div>
              <Label required>Category</Label>
              <Select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} required>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </div>
            <div>
              <Label required>Planned Qty (Pieces)</Label>
              <Input type="number" min="1" value={form.plannedQty} onChange={(e) => setForm({ ...form, plannedQty: e.target.value })} required />
            </div>
            <div className="sm:col-span-2">
              <Label required>Product Name</Label>
              <Input value={form.productName} onChange={(e) => setForm({ ...form, productName: e.target.value })} required placeholder="e.g. Embroidered Velvet Blouse" />
            </div>
            <div>
              <Label required>Color</Label>
              <Input value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} required />
            </div>
            <div>
              <Label required>Size(s)</Label>
              <Input value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} required />
            </div>
            <div>
              <Label required>Start Date</Label>
              <Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} required />
            </div>
            <div>
              <Label>Expected Completion</Label>
              <Input type="date" value={form.expectedCompletionDate} onChange={(e) => setForm({ ...form, expectedCompletionDate: e.target.value })} />
            </div>
          </div>

          {/* Initial Material Consumption */}
          <div className="rounded-lg border border-[#e2e5e9] p-4 dark:border-[#272b33]">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold">Raw Material Consumption (Auto-deducts inventory)</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setConsumptions((c) => [
                    ...c,
                    { materialId: materials[0]?.id || "", quantity: "" },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Material
              </Button>
            </div>
            {consumptions.map((row, idx) => (
              <div key={idx} className="mb-2 flex items-center gap-2">
                <Select
                  value={row.materialId}
                  onChange={(e) =>
                    setConsumptions((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, materialId: e.target.value } : item))
                    )
                  }
                >
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.code}) — Stock: {m.currentStock} {m.unitCode}
                    </option>
                  ))}
                </Select>
                <Input
                  type="number"
                  step="0.001"
                  min="0.001"
                  className="w-32"
                  placeholder="Qty"
                  value={row.quantity}
                  onChange={(e) =>
                    setConsumptions((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, quantity: e.target.value } : item))
                    )
                  }
                />
                <button
                  type="button"
                  onClick={() => setConsumptions((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-2 text-[#dc2626]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">
              <Factory className="h-4 w-4" /> Start Batch
            </Button>
          </div>
        </form>
      </Modal>

      {/* Manage Stages & Batch Costing Modal */}
      <Modal
        open={!!selectedBatch}
        onClose={() => setSelectedBatch(null)}
        title={`Batch ${selectedBatch?.batchNumber} — Stages & Manufacturing Cost`}
        maxWidth="max-w-4xl"
      >
        {selectedBatch && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label>Current Production Stage</Label>
                <Select value={currentStageEdit} onChange={(e) => setCurrentStageEdit(e.target.value)}>
                  {STAGE_OPTIONS.map((st) => (
                    <option key={st} value={st}>{st.replace(/_/g, " ")}</option>
                  ))}
                </Select>
              </div>
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200">
                <strong>Cost Accounting Notice:</strong> Labor, electricity, and overhead allocations below calculate accurate per-piece manufacturing cost without creating duplicate expense entries in your financial ledger.
              </div>
            </div>

            {/* 10 Stages Table */}
            <div className="overflow-x-auto rounded-lg border border-[#e2e5e9] dark:border-[#272b33]">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-[#f8f9fa] uppercase dark:bg-[#1f2228]">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Stage</th>
                    <th className="px-3 py-2">Received Qty</th>
                    <th className="px-3 py-2">Completed Qty</th>
                    <th className="px-3 py-2">Rejected Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y dark:divide-[#272b33]">
                  {stageEdits.map((st, idx) => (
                    <tr key={st.stage}>
                      <td className="px-3 py-2">{st.sequenceOrder}</td>
                      <td className="px-3 py-2 font-medium">{st.stage.replace(/_/g, " ")}</td>
                      <td className="px-3 py-2">
                        <Input
                          type="number"
                          min="0"
                          className="h-8 w-24 text-xs"
                          value={st.receivedQty}
                          onChange={(e) =>
                            setStageEdits((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, receivedQty: e.target.value } : item))
                            )
                          }
                        />
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          type="number"
                          min="0"
                          className="h-8 w-24 text-xs"
                          value={st.completedQty}
                          onChange={(e) =>
                            setStageEdits((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, completedQty: e.target.value } : item))
                            )
                          }
                        />
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          type="number"
                          min="0"
                          className="h-8 w-24 text-xs"
                          value={st.rejectedQty}
                          onChange={(e) =>
                            setStageEdits((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, rejectedQty: e.target.value } : item))
                            )
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Extra Material Consumption */}
            <div className="rounded-lg border border-[#e2e5e9] p-3 dark:border-[#272b33]">
              <p className="mb-2 text-xs font-semibold">Consume Additional Raw Material (Optional)</p>
              <div className="flex flex-wrap gap-2">
                <Select className="h-9 flex-1" value={extraMatId} onChange={(e) => setExtraMatId(e.target.value)}>
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.code}) — Avail: {m.currentStock} {m.unitCode}
                    </option>
                  ))}
                </Select>
                <Input
                  type="number"
                  step="0.001"
                  min="0"
                  placeholder="Qty"
                  className="h-9 w-32"
                  value={extraMatQty}
                  onChange={(e) => setExtraMatQty(e.target.value)}
                />
              </div>
            </div>

            {/* Batch Manufacturing Costs */}
            <div>
              <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <Calculator className="h-4 w-4" /> Batch Costing Breakdown (₹)
              </h4>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  { key: "cuttingCost", label: "Cutting Cost" },
                  { key: "stitchingCost", label: "Stitching Cost" },
                  { key: "embroideryCost", label: "Embroidery Cost" },
                  { key: "finishingCost", label: "Finishing Cost" },
                  { key: "allocatedLaborCost", label: "Allocated Labor Cost" },
                  { key: "allocatedMachinePowerCost", label: "Machine & Electricity" },
                  { key: "packagingCost", label: "Packaging Cost" },
                  { key: "transportCost", label: "Transport Cost" },
                  { key: "otherOverheadCost", label: "Other Overheads" },
                ].map((field) => (
                  <div key={field.key}>
                    <Label>{field.label}</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={(costEdits as any)[field.key]}
                      onChange={(e) =>
                        setCostEdits((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setSelectedBatch(null)}>Cancel</Button>
              <Button onClick={handleSaveBatchDetails}>Save Progress &amp; Recalculate Cost</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
