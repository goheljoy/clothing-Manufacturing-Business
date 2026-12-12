"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowDownUp, Boxes, Plus, Search } from "lucide-react";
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
import { formatINR, formatQty } from "@/lib/decimal";

export default function InventoryPage() {
  const { can } = useApp();
  const [tab, setTab] = useState<"stock" | "movements">("stock");
  const [materials, setMaterials] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [totalValuation, setTotalValuation] = useState(0);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [matForm, setMatForm] = useState({
    name: "",
    categoryId: "",
    fabricType: "",
    color: "",
    unitCode: "METER",
    openingStock: "0",
    reorderLevel: "10",
    averageCost: "0",
    storageLocation: "",
    notes: "",
  });

  const [movOpen, setMovOpen] = useState(false);
  const [movForm, setMovForm] = useState({
    materialId: "",
    movementType: "OUTGOING",
    quantity: "",
    unitRate: "",
    movementDate: getISTDateString(),
    reason: "",
    allowNegativeOverride: false,
  });

  const loadData = useCallback(async () => {
    const [mRes, mvRes] = await Promise.all([
      fetch("/api/materials"),
      fetch("/api/materials/movements"),
    ]);
    if (mRes.ok) {
      const d = await mRes.json();
      setMaterials(d.materials ?? []);
      setCategories(d.categories ?? []);
      setUnits(d.units ?? []);
      setTotalValuation(d.totalValuation ?? 0);
      if (d.categories?.length && !matForm.categoryId) {
        setMatForm((f) => ({ ...f, categoryId: d.categories[0].id }));
      }
      if (d.materials?.length && !movForm.materialId) {
        setMovForm((f) => ({ ...f, materialId: d.materials[0].id }));
      }
    }
    if (mvRes.ok) {
      const d = await mvRes.json();
      setMovements(d.movements ?? []);
    }
  }, [matForm.categoryId, movForm.materialId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("new") === "1") setAddOpen(true);
  }, []);

  async function handleAddMaterial(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/materials", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(matForm),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to add material");
      return;
    }
    setSuccess(`Material ${d.material.name} (${d.material.code}) added.`);
    setAddOpen(false);
    setMatForm((f) => ({
      ...f,
      name: "",
      fabricType: "",
      color: "",
      openingStock: "0",
      averageCost: "0",
      storageLocation: "",
      notes: "",
    }));
    loadData();
  }

  async function handleRecordMovement(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/materials/movements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...movForm,
        unitRate: movForm.unitRate === "" ? undefined : Number(movForm.unitRate),
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to record stock movement");
      return;
    }
    setSuccess("Stock movement recorded and inventory updated.");
    setMovOpen(false);
    setMovForm((f) => ({ ...f, quantity: "", unitRate: "", reason: "", allowNegativeOverride: false }));
    loadData();
  }

  const filtered = materials.filter((m) => {
    const matchText =
      m.name.toLowerCase().includes(search.toLowerCase()) ||
      m.code.toLowerCase().includes(search.toLowerCase()) ||
      (m.color || "").toLowerCase().includes(search.toLowerCase());
    const matchCat = !categoryFilter || m.categoryId === categoryFilter;
    return matchText && matchCat;
  });

  const lowStockCount = materials.filter((m) => m.isLowStock).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Raw Materials &amp; Inventory</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            Fabric, threads, buttons, lace, zippers, packaging &amp; stock movement valuation
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setMovOpen(true)}>
            <ArrowDownUp className="h-4 w-4" />
            Stock Movement / Adjust
          </Button>
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Material
          </Button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-[#5a6069]">Total Inventory Valuation</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{formatINR(totalValuation)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#5a6069]">Active Raw Materials</p>
          <p className="mt-1 text-xl font-bold">{materials.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#5a6069]">Low-Stock Alerts</p>
          <p className={`mt-1 text-xl font-bold ${lowStockCount > 0 ? "text-[#dc2626]" : "text-[#16a34a]"}`}>
            {lowStockCount}
          </p>
        </Card>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      {/* Tabs */}
      <div className="flex gap-2 border-b border-[#e2e5e9] pb-3 dark:border-[#272b33]">
        <button
          type="button"
          onClick={() => setTab("stock")}
          className={`rounded-lg px-4 py-2 text-sm font-medium ${
            tab === "stock"
              ? "bg-[#141517] text-white dark:bg-[#f4f5f6] dark:text-[#141517]"
              : "bg-white text-[#4b5563] dark:bg-[#16181c] dark:text-[#d1d5db]"
          }`}
        >
          Current Stock &amp; Valuation
        </button>
        <button
          type="button"
          onClick={() => setTab("movements")}
          className={`rounded-lg px-4 py-2 text-sm font-medium ${
            tab === "movements"
              ? "bg-[#141517] text-white dark:bg-[#f4f5f6] dark:text-[#141517]"
              : "bg-white text-[#4b5563] dark:bg-[#16181c] dark:text-[#d1d5db]"
          }`}
        >
          Stock Movement History
        </button>
      </div>

      {tab === "stock" && (
        <Card>
          <CardHeader
            title={`Materials (${filtered.length})`}
            action={
              <div className="flex flex-wrap gap-2">
                <Select
                  className="h-9 w-44"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </Select>
                <div className="relative w-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9ca3af]" />
                  <Input
                    className="h-9 pl-9"
                    placeholder="Search material, color..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </div>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Material &amp; Color</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3 text-right">Available Stock</th>
                  <th className="px-4 py-3 text-right">Avg Rate</th>
                  <th className="px-4 py-3 text-right">Stock Value</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {filtered.map((m) => (
                  <tr key={m.id} className="hover:bg-[#f8f9fa] dark:hover:bg-[#1f2228]">
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{m.code}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{m.name}</p>
                      <p className="text-xs text-[#5a6069]">
                        {m.fabricType ? `${m.fabricType} • ` : ""}{m.color || "Standard"}
                      </p>
                    </td>
                    <td className="px-4 py-3"><Badge>{m.category.name}</Badge></td>
                    <td className="px-4 py-3 text-xs">{m.storageLocation || "-"}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatQty(m.currentStock)} {m.unitCode}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(m.averageCost)}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(m.stockValue)}</td>
                    <td className="px-4 py-3">
                      {m.isLowStock ? (
                        <Badge variant="danger">
                          <AlertTriangle className="mr-1 h-3 w-3" /> Low Stock
                        </Badge>
                      ) : (
                        <Badge variant="success">In Stock</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "movements" && (
        <Card>
          <CardHeader title="Stock Movement Ledger" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Material</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3 text-right">Value</th>
                  <th className="px-4 py-3 text-right">Balance After</th>
                  <th className="px-4 py-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {movements.map((mv) => (
                  <tr key={mv.id}>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDateDDMMYYYY(mv.movementDate)}</td>
                    <td className="px-4 py-3">{mv.material.name} ({mv.material.code})</td>
                    <td className="px-4 py-3"><Badge>{mv.movementType.replace(/_/g, " ")}</Badge></td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatQty(mv.quantity)} {mv.material.unitCode}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(mv.totalValue)}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatQty(mv.balanceAfter)} {mv.material.unitCode}
                    </td>
                    <td className="px-4 py-3 text-xs">{mv.reason || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Add Material Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Raw Material">
        <form onSubmit={handleAddMaterial} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label required>Material Name</Label>
            <Input value={matForm.name} onChange={(e) => setMatForm({ ...matForm, name: e.target.value })} required />
          </div>
          <div>
            <Label required>Category</Label>
            <Select value={matForm.categoryId} onChange={(e) => setMatForm({ ...matForm, categoryId: e.target.value })} required>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
          <div>
            <Label required>Measurement Unit</Label>
            <Select value={matForm.unitCode} onChange={(e) => setMatForm({ ...matForm, unitCode: e.target.value })} required>
              {units.map((u) => <option key={u.id} value={u.code}>{u.name} ({u.code})</option>)}
            </Select>
          </div>
          <div>
            <Label>Fabric Type (if applicable)</Label>
            <Input value={matForm.fabricType} onChange={(e) => setMatForm({ ...matForm, fabricType: e.target.value })} />
          </div>
          <div>
            <Label>Color</Label>
            <Input value={matForm.color} onChange={(e) => setMatForm({ ...matForm, color: e.target.value })} />
          </div>
          <div>
            <Label>Opening Stock</Label>
            <Input type="number" step="0.001" min="0" value={matForm.openingStock} onChange={(e) => setMatForm({ ...matForm, openingStock: e.target.value })} />
          </div>
          <div>
            <Label>Average Cost / Rate (₹)</Label>
            <Input type="number" step="0.01" min="0" value={matForm.averageCost} onChange={(e) => setMatForm({ ...matForm, averageCost: e.target.value })} />
          </div>
          <div>
            <Label>Low-Stock Alert Level</Label>
            <Input type="number" step="0.001" min="0" value={matForm.reorderLevel} onChange={(e) => setMatForm({ ...matForm, reorderLevel: e.target.value })} />
          </div>
          <div>
            <Label>Storage Location</Label>
            <Input value={matForm.storageLocation} onChange={(e) => setMatForm({ ...matForm, storageLocation: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit">
              <Boxes className="h-4 w-4" /> Save Material
            </Button>
          </div>
        </form>
      </Modal>

      {/* Stock Movement Modal */}
      <Modal open={movOpen} onClose={() => setMovOpen(false)} title="Record Stock Movement / Adjustment" maxWidth="max-w-lg">
        <form onSubmit={handleRecordMovement} className="space-y-4">
          <div>
            <Label required>Material</Label>
            <Select value={movForm.materialId} onChange={(e) => setMovForm({ ...movForm, materialId: e.target.value })} required>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.code}) — Avail: {formatQty(m.currentStock)} {m.unitCode}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label required>Movement Type</Label>
              <Select value={movForm.movementType} onChange={(e) => setMovForm({ ...movForm, movementType: e.target.value })}>
                <option value="OUTGOING">Outgoing / Issue</option>
                <option value="RETURN_IN">Material Return (In)</option>
                <option value="RETURN_OUT">Material Return (To Supplier)</option>
                <option value="DAMAGED">Damaged Material</option>
                <option value="WASTAGE">Wastage / Scrap</option>
                <option value="ADJUSTMENT_ADD">Stock Adjustment (+)</option>
                <option value="ADJUSTMENT_SUB">Stock Adjustment (-)</option>
              </Select>
            </div>
            <div>
              <Label required>Date</Label>
              <Input type="date" value={movForm.movementDate} onChange={(e) => setMovForm({ ...movForm, movementDate: e.target.value })} required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label required>Quantity</Label>
              <Input type="number" step="0.001" min="0.001" value={movForm.quantity} onChange={(e) => setMovForm({ ...movForm, quantity: e.target.value })} required />
            </div>
            <div>
              <Label>Rate Override (₹, optional)</Label>
              <Input type="number" step="0.01" min="0" value={movForm.unitRate} onChange={(e) => setMovForm({ ...movForm, unitRate: e.target.value })} />
            </div>
          </div>
          <div>
            <Label required>Reason / Reference</Label>
            <Input value={movForm.reason} onChange={(e) => setMovForm({ ...movForm, reason: e.target.value })} required placeholder="e.g. Fabric cutting wastage or physical verification" />
          </div>
          {can("allowNegativeStock") && (
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={movForm.allowNegativeOverride}
                onChange={(e) => setMovForm({ ...movForm, allowNegativeOverride: e.target.checked })}
              />
              Administrator Override: Allow negative stock if insufficient
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setMovOpen(false)}>Cancel</Button>
            <Button type="submit">Update Stock</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
