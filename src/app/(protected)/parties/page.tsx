"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Building2, Plus, Printer, Search } from "lucide-react";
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
import { formatDateDDMMYYYY } from "@/lib/date";
import { formatINR } from "@/lib/decimal";

export default function PartiesPage() {
  const { company } = useApp();
  const [parties, setParties] = useState<any[]>([]);
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    partyType: "CUSTOMER",
    contactPerson: "",
    mobile: "",
    address: "",
    gstin: "",
    openingBalance: "0",
    openingBalanceType: "RECEIVABLE",
    creditTermsDays: "30",
    notes: "",
  });

  const [statementData, setStatementData] = useState<any | null>(null);

  const loadData = useCallback(async () => {
    const res = await fetch(`/api/parties${typeFilter ? `?type=${typeFilter}` : ""}`);
    if (res.ok) {
      const d = await res.json();
      setParties(d.parties ?? []);
    }
  }, [typeFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/parties", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to create party");
      return;
    }
    setSuccess(`Party ${d.party.name} (${d.party.code}) added.`);
    setAddOpen(false);
    setForm({
      name: "",
      partyType: "CUSTOMER",
      contactPerson: "",
      mobile: "",
      address: "",
      gstin: "",
      openingBalance: "0",
      openingBalanceType: "RECEIVABLE",
      creditTermsDays: "30",
      notes: "",
    });
    loadData();
  }

  async function openStatement(id: string) {
    const res = await fetch(`/api/parties/${id}`);
    if (res.ok) {
      setStatementData(await res.json());
    }
  }

  const filtered = parties.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.code.toLowerCase().includes(search.toLowerCase()) ||
      (p.mobile || "").includes(search)
  );

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Party Management</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            Customers, Suppliers, Job Workers, Transport Providers &amp; Printable Account Statements
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)}>
          <Plus className="h-4 w-4" /> Add Party
        </Button>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      <Card className="no-print">
        <CardHeader
          title={`All Parties (${filtered.length})`}
          action={
            <div className="flex flex-wrap gap-2">
              <Select className="h-9 w-44" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                <option value="">All Types</option>
                <option value="CUSTOMER">Customers</option>
                <option value="SUPPLIER">Suppliers</option>
                <option value="JOB_WORKER">Job Workers</option>
                <option value="TRANSPORT_PROVIDER">Transport Providers</option>
                <option value="OTHER">Other</option>
              </Select>
              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9ca3af]" />
                <Input className="h-9 pl-9" placeholder="Search name, code, mobile..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Party Name &amp; Contact</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">GSTIN</th>
                <th className="px-4 py-3 text-right">Total Txns</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-right">Outstanding</th>
                <th className="px-4 py-3 text-right">Statement</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#272b33]">
              {filtered.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-mono text-xs">{p.code}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium">{p.name}</p>
                    <p className="text-xs text-[#5a6069]">{p.contactPerson ? `${p.contactPerson} • ` : ""}{p.mobile || "-"}</p>
                  </td>
                  <td className="px-4 py-3"><Badge>{p.partyType.replace(/_/g, " ")}</Badge></td>
                  <td className="px-4 py-3 font-mono text-xs">{p.gstin || "-"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(p.totalTransactions)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(p.paidAmount)}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    <span className={p.balanceSide === "RECEIVABLE" ? "text-[#16a34a]" : "text-[#dc2626]"}>
                      {formatINR(p.outstandingBalance)} ({p.balanceSide === "RECEIVABLE" ? "Dr" : "Cr"})
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="outline" onClick={() => openStatement(p.id)}>
                      Statement
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add Party Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add New Party">
        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label required>Party Name</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </div>
          <div>
            <Label required>Party Type</Label>
            <Select value={form.partyType} onChange={(e) => setForm({ ...form, partyType: e.target.value })}>
              <option value="CUSTOMER">Customer</option>
              <option value="SUPPLIER">Supplier</option>
              <option value="JOB_WORKER">Job Worker</option>
              <option value="TRANSPORT_PROVIDER">Transport Provider</option>
              <option value="OTHER">Other</option>
            </Select>
          </div>
          <div>
            <Label>Contact Person</Label>
            <Input value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} />
          </div>
          <div>
            <Label>Mobile Number</Label>
            <Input value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
          </div>
          <div>
            <Label>GSTIN</Label>
            <Input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} />
          </div>
          <div>
            <Label>Credit Terms (Days)</Label>
            <Input type="number" min="0" value={form.creditTermsDays} onChange={(e) => setForm({ ...form, creditTermsDays: e.target.value })} />
          </div>
          <div>
            <Label>Opening Balance (₹)</Label>
            <Input type="number" step="0.01" min="0" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} />
          </div>
          <div>
            <Label>Opening Balance Type</Label>
            <Select value={form.openingBalanceType} onChange={(e) => setForm({ ...form, openingBalanceType: e.target.value })}>
              <option value="RECEIVABLE">Receivable (Dr)</option>
              <option value="PAYABLE">Payable (Cr)</option>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Label>Address</Label>
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit">
              <Building2 className="h-4 w-4" /> Save Party
            </Button>
          </div>
        </form>
      </Modal>

      {/* Printable Party Statement */}
      {statementData && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 p-4 print:static print:bg-white print:p-0">
          <div className="print-only-container mx-auto max-w-3xl rounded-xl bg-white p-6 text-[#141517] shadow-xl print:shadow-none">
            <div className="no-print mb-4 flex justify-end gap-2">
              <Button size="sm" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print Statement
              </Button>
              <Button size="sm" variant="outline" onClick={() => setStatementData(null)}>Close</Button>
            </div>
            <div className="border-b border-gray-300 pb-3">
              <h2 className="text-lg font-bold">{company?.companyName}</h2>
              <p className="text-xs text-gray-600">PARTY ACCOUNT STATEMENT</p>
              <div className="mt-2 flex justify-between text-xs">
                <div>
                  <p className="font-bold text-sm">{statementData.party.name} ({statementData.party.code})</p>
                  <p>{statementData.party.address}</p>
                  <p>Mobile: {statementData.party.mobile || "-"} | GSTIN: {statementData.party.gstin || "-"}</p>
                </div>
                <div className="text-right">
                  <p>Type: {statementData.party.partyType}</p>
                  <p>Opening: {formatINR(statementData.party.openingBalance)} ({statementData.party.openingBalanceType})</p>
                </div>
              </div>
            </div>
            <table className="mt-4 w-full border-collapse border border-gray-300 text-xs">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-gray-300 px-2 py-1.5 text-left">Date</th>
                  <th className="border border-gray-300 px-2 py-1.5 text-left">Voucher</th>
                  <th className="border border-gray-300 px-2 py-1.5 text-left">Particulars</th>
                  <th className="border border-gray-300 px-2 py-1.5 text-right">Debit (₹)</th>
                  <th className="border border-gray-300 px-2 py-1.5 text-right">Credit (₹)</th>
                </tr>
              </thead>
              <tbody>
                {(statementData.ledger ?? []).length === 0 ? (
                  <tr><td colSpan={5} className="border border-gray-300 px-3 py-6 text-center text-gray-500">No ledger postings yet.</td></tr>
                ) : (
                  statementData.ledger.map((row: any, i: number) => (
                    <tr key={i}>
                      <td className="border border-gray-300 px-2 py-1">{formatDateDDMMYYYY(row.date)}</td>
                      <td className="border border-gray-300 px-2 py-1 font-mono">{row.voucherNumber}</td>
                      <td className="border border-gray-300 px-2 py-1">{row.description}</td>
                      <td className="border border-gray-300 px-2 py-1 text-right tabular-nums">{row.debit > 0 ? formatINR(row.debit) : "-"}</td>
                      <td className="border border-gray-300 px-2 py-1 text-right tabular-nums">{row.credit > 0 ? formatINR(row.credit) : "-"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
