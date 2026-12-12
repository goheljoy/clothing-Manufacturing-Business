"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, Printer, Search } from "lucide-react";
import { useApp } from "@/components/providers/AppContext";
import { Button, Card, CardHeader, Input, Select, StatusAlert } from "@/components/ui/primitives";
import { exportToCsv, exportToExcel, exportToPdf, ExportColumn } from "@/lib/export";

const REPORT_TYPES = [
  { key: "daily", label: "Daily Business Report", defaultPreset: "daily" },
  { key: "monthly", label: "Monthly Business Report", defaultPreset: "monthly" },
  { key: "yearly", label: "Yearly Business Report (FY)", defaultPreset: "yearly" },
  { key: "pnl", label: "Profit & Loss Report", defaultPreset: "yearly" },
  { key: "cashflow", label: "Cash Flow Report", defaultPreset: "monthly" },
  { key: "expense-category", label: "Expense Category Report", defaultPreset: "monthly" },
  { key: "salary", label: "Employee Salary Report", defaultPreset: "monthly" },
  { key: "attendance", label: "Attendance Report", defaultPreset: "monthly" },
  { key: "stock", label: "Raw Material Stock Report", defaultPreset: "yearly" },
  { key: "consumption", label: "Material Consumption Report", defaultPreset: "monthly" },
  { key: "production", label: "Production Report", defaultPreset: "monthly" },
  { key: "batch-cost", label: "Batch-Wise Manufacturing Cost", defaultPreset: "yearly" },
  { key: "profitability", label: "Product-Wise Profitability", defaultPreset: "yearly" },
  { key: "job-worker", label: "Job Worker Report", defaultPreset: "yearly" },
  { key: "machine-maintenance", label: "Machine Maintenance Report", defaultPreset: "yearly" },
  { key: "transport", label: "Transport Expense Report", defaultPreset: "monthly" },
  { key: "party-outstanding", label: "Party Outstanding Report", defaultPreset: "yearly" },
  { key: "sales-purchase", label: "Sales & Purchase Report", defaultPreset: "monthly" },
  { key: "gst-summary", label: "GST Summary Report", defaultPreset: "monthly" },
] as const;

export default function ReportsPage() {
  const { company } = useApp();
  const [reportType, setReportType] = useState<string>("daily");
  const [preset, setPreset] = useState<"daily" | "weekly" | "monthly" | "yearly" | "custom">("monthly");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    if (preset === "custom" && (!customStart || !customEnd)) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ type: reportType, preset });
      if (preset === "custom") {
        params.set("start", customStart);
        params.set("end", customEnd);
      }
      const res = await fetch(`/api/reports?${params.toString()}`);
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || "Failed to generate report");
      }
      const d = await res.json();
      setTitle(d.title || reportType);
      setRows(d.rows ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error loading report");
    } finally {
      setLoading(false);
    }
  }, [reportType, preset, customStart, customEnd]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      Object.values(r).some((v) => String(v ?? "").toLowerCase().includes(q))
    );
  }, [rows, search]);

  const columns: ExportColumn[] = useMemo(() => {
    if (rows.length === 0) return [];
    return Object.keys(rows[0]).map((key) => ({
      header: key.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase()),
      key,
      width: 20,
    }));
  }, [rows]);

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Reports &amp; Analytics</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            19 real-time business, manufacturing, inventory, payroll, GST &amp; accounting reports
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={filteredRows.length === 0}
            onClick={() => exportToPdf(reportType, title, `Period: ${preset}`, columns, filteredRows, company?.companyName)}
          >
            <Download className="h-4 w-4" /> PDF
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={filteredRows.length === 0}
            onClick={() => exportToExcel(reportType, title, columns, filteredRows)}
          >
            <FileSpreadsheet className="h-4 w-4" /> Excel
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={filteredRows.length === 0}
            onClick={() => exportToCsv(reportType, columns, filteredRows)}
          >
            CSV
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="no-print p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <Select
            value={reportType}
            onChange={(e) => {
              const val = e.target.value;
              setReportType(val);
              const def = REPORT_TYPES.find((r) => r.key === val);
              if (def) setPreset(def.defaultPreset);
            }}
          >
            {REPORT_TYPES.map((r) => (
              <option key={r.key} value={r.key}>{r.label}</option>
            ))}
          </Select>

          <Select value={preset} onChange={(e) => setPreset(e.target.value as any)}>
            <option value="daily">Daily (Today)</option>
            <option value="weekly">Weekly (7 Days)</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly (Financial Year)</option>
            <option value="custom">Custom Date Range</option>
          </Select>

          {preset === "custom" && (
            <div className="flex items-center gap-2">
              <Input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
              <Input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9ca3af]" />
            <Input
              className="pl-9"
              placeholder="Filter report rows..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </Card>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />

      {/* Printable Report Table */}
      <Card className="print-only-container">
        <CardHeader
          title={title || "Report"}
          subtitle={`${company?.companyName} • ${filteredRows.length} record(s)`}
        />
        <div className="overflow-x-auto">
          {loading ? (
            <p className="p-8 text-center text-sm text-[#5a6069]">Generating report...</p>
          ) : filteredRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#5a6069]">No records found for this report and date filter.</p>
          ) : (
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  {columns.map((c) => (
                    <th key={c.key} className="px-4 py-3 whitespace-nowrap">{c.header}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {filteredRows.map((row, idx) => (
                  <tr key={idx}>
                    {columns.map((c) => (
                      <td key={c.key} className="px-4 py-2.5 tabular-nums whitespace-nowrap">
                        {String(row[c.key] ?? "-")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}
