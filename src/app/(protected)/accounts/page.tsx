"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BookOpen, Plus, RotateCcw, Scale } from "lucide-react";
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

export default function AccountsPage() {
  const { can } = useApp();
  const [tab, setTab] = useState<"coa" | "journals" | "ledger" | "trial" | "pnl" | "balance" | "cashflow">("coa");
  const [data, setData] = useState<any | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // New Account Modal
  const [accOpen, setAccOpen] = useState(false);
  const [accForm, setAccForm] = useState({
    code: "",
    name: "",
    type: "ASSET",
    subType: "BANK",
    openingBalance: "0",
    openingBalanceType: "DEBIT",
    bankName: "",
    bankAccountNumber: "",
    bankIfsc: "",
  });

  // New Journal Entry Modal
  const [jvOpen, setJvOpen] = useState(false);
  const [jvForm, setJvForm] = useState({
    voucherType: "JOURNAL",
    entryDate: getISTDateString(),
    description: "",
    referenceNumber: "",
  });
  const [jvLines, setJvLines] = useState([
    { accountId: "", debit: "0", credit: "0", narration: "" },
    { accountId: "", debit: "0", credit: "0", narration: "" },
  ]);

  const loadData = useCallback(async () => {
    const params = new URLSearchParams({ preset: "yearly" });
    if (selectedAccountId) params.set("accountId", selectedAccountId);
    const res = await fetch(`/api/accounts?${params.toString()}`);
    if (res.ok) {
      const d = await res.json();
      setData(d);
      if (d.accounts?.length && !selectedAccountId) {
        setSelectedAccountId(d.accounts[0].id);
      }
      if (d.accounts?.length && !jvLines[0].accountId) {
        setJvLines([
          { accountId: d.accounts[0].id, debit: "0", credit: "0", narration: "" },
          { accountId: d.accounts[1]?.id || d.accounts[0].id, debit: "0", credit: "0", narration: "" },
        ]);
      }
    }
  }, [selectedAccountId, jvLines]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "CREATE_ACCOUNT", ...accForm }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to create account");
      return;
    }
    setSuccess(`Account ${d.account.code} - ${d.account.name} created.`);
    setAccOpen(false);
    loadData();
  }

  async function handlePostJournal(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "CREATE_JOURNAL",
        ...jvForm,
        lines: jvLines.map((l) => ({
          accountId: l.accountId,
          debit: Number(l.debit || 0),
          credit: Number(l.credit || 0),
          narration: l.narration,
        })),
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to post journal entry");
      return;
    }
    setSuccess(`Journal Voucher ${d.journalEntry.voucherNumber} posted!`);
    setJvOpen(false);
    loadData();
  }

  async function handleReverseJournal(journalEntryId: string) {
    const reason = window.prompt("Enter reversal reason:");
    if (!reason || reason.trim().length < 3) return;
    const res = await fetch("/api/accounts/reverse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ journalEntryId, reason }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Reversal failed");
      return;
    }
    setSuccess(`Reversed with voucher ${d.reversal.voucherNumber}.`);
    loadData();
  }

  const accounts = data?.accounts ?? [];
  const totalDr = jvLines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const totalCr = jvLines.reduce((s, l) => s + Number(l.credit || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Accounts &amp; Double-Entry Finance</h1>
          <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
            Chart of Accounts, Cash &amp; Bank Books, General Ledger, Trial Balance, P&amp;L &amp; Balance Sheet
          </p>
        </div>
        {can("manageJournalEntries") && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setAccOpen(true)}>
              <Plus className="h-4 w-4" /> Add Account
            </Button>
            <Button onClick={() => setJvOpen(true)}>
              <BookOpen className="h-4 w-4" /> Post Journal / Capital / Loan
            </Button>
          </div>
        )}
      </div>

      {/* Liquid Balances */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-[#5a6069]">Cash in Hand</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{formatINR(data?.liquid?.cashBalance ?? 0)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#5a6069]">Bank Balance</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{formatINR(data?.liquid?.bankBalance ?? 0)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#5a6069]">Trial Balance Status</p>
          <p className="mt-1 flex items-center gap-2 text-lg font-bold">
            <Scale className="h-5 w-5 text-emerald-600" />
            {data?.trialBalance?.isBalanced ? (
              <span className="text-[#16a34a]">Balanced ({formatINR(data?.trialBalance?.totalDebit ?? 0)})</span>
            ) : (
              <span className="text-[#dc2626]">Out of Balance</span>
            )}
          </p>
        </Card>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#e2e5e9] pb-3 dark:border-[#272b33]">
        {[
          { key: "coa", label: "Chart of Accounts" },
          { key: "journals", label: "Journal Entries" },
          { key: "ledger", label: "Account / Cash / Bank Ledger" },
          { key: "trial", label: "Trial Balance" },
          { key: "pnl", label: "Profit & Loss" },
          { key: "balance", label: "Balance Sheet" },
          { key: "cashflow", label: "Cash Flow" },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key as any)}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium ${
              tab === item.key
                ? "bg-[#141517] text-white dark:bg-[#f4f5f6] dark:text-[#141517]"
                : "bg-white text-[#4b5563] dark:bg-[#16181c] dark:text-[#d1d5db]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Chart of Accounts */}
      {tab === "coa" && (
        <Card>
          <CardHeader title="Chart of Accounts" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Account Name</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Net Balance</th>
                  <th className="px-4 py-3 text-right">Ledger</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {accounts.map((a: any) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-mono text-xs">{a.code}</td>
                    <td className="px-4 py-3 font-medium">{a.name}</td>
                    <td className="px-4 py-3"><Badge>{a.type}</Badge></td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatINR(a.netBalance)} ({a.balanceSide === "DEBIT" ? "Dr" : "Cr"})
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelectedAccountId(a.id);
                          setTab("ledger");
                        }}
                      >
                        Open Ledger
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Journal Entries */}
      {tab === "journals" && (
        <Card>
          <CardHeader title="Double-Entry Journal Vouchers" />
          <div className="divide-y dark:divide-[#272b33]">
            {(data?.journalEntries ?? []).map((je: any) => (
              <div key={je.id} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold">{je.voucherNumber}</span>
                    <Badge variant={je.isReversed ? "danger" : "neutral"}>{je.voucherType}</Badge>
                    <span className="text-xs text-[#5a6069]">{formatDateDDMMYYYY(je.entryDate)}</span>
                    <span className="text-sm font-medium">{je.description}</span>
                  </div>
                  {!je.isReversed && je.voucherType !== "REVERSAL" && can("reverseTransactions") && (
                    <Button size="sm" variant="outline" onClick={() => handleReverseJournal(je.id)}>
                      <RotateCcw className="h-3.5 w-3.5" /> Reverse
                    </Button>
                  )}
                </div>
                <table className="mt-2 w-full text-xs">
                  <tbody>
                    {je.lines.map((l: any) => (
                      <tr key={l.id} className="border-t border-dashed border-[#e2e5e9] dark:border-[#272b33]">
                        <td className="py-1 font-medium">{l.account.code} - {l.account.name}</td>
                        <td className="py-1 text-[#5a6069]">{l.party?.name || l.narration || ""}</td>
                        <td className="py-1 text-right tabular-nums w-32">{l.debit > 0 ? formatINR(l.debit) : ""}</td>
                        <td className="py-1 text-right tabular-nums w-32">{l.credit > 0 ? formatINR(l.credit) : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Account / Cash / Bank Ledger */}
      {tab === "ledger" && (
        <Card>
          <CardHeader
            title="General Ledger / Cash & Bank Book"
            action={
              <Select className="h-9 w-72" value={selectedAccountId} onChange={(e) => setSelectedAccountId(e.target.value)}>
                {accounts.map((a: any) => (
                  <option key={a.id} value={a.id}>{a.code} - {a.name}</option>
                ))}
              </Select>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Voucher</th>
                  <th className="px-4 py-3">Particulars</th>
                  <th className="px-4 py-3 text-right">Debit (₹)</th>
                  <th className="px-4 py-3 text-right">Credit (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {(data?.ledgerLines ?? []).length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-xs text-[#5a6069]">No ledger entries in this period.</td></tr>
                ) : (
                  data.ledgerLines.map((l: any) => (
                    <tr key={l.id}>
                      <td className="px-4 py-3">{formatDateDDMMYYYY(l.date)}</td>
                      <td className="px-4 py-3 font-mono text-xs">{l.voucherNumber}</td>
                      <td className="px-4 py-3">{l.description} {l.partyName ? `(${l.partyName})` : ""}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{l.debit > 0 ? formatINR(l.debit) : "-"}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{l.credit > 0 ? formatINR(l.credit) : "-"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Trial Balance */}
      {tab === "trial" && data?.trialBalance && (
        <Card>
          <CardHeader title="Trial Balance" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-[#f8f9fa] text-xs uppercase text-[#5a6069] dark:border-[#272b33] dark:bg-[#1f2228]">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Account</th>
                  <th className="px-4 py-3 text-right">Debit (₹)</th>
                  <th className="px-4 py-3 text-right">Credit (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {data.trialBalance.rows.filter((r: any) => r.netBalance > 0).map((r: any) => (
                  <tr key={r.accountId}>
                    <td className="px-4 py-2.5 font-mono text-xs">{r.code}</td>
                    <td className="px-4 py-2.5">{r.name}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.side === "DEBIT" ? formatINR(r.netBalance) : "-"}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.side === "CREDIT" ? formatINR(r.netBalance) : "-"}</td>
                  </tr>
                ))}
                <tr className="bg-[#f8f9fa] font-bold dark:bg-[#1f2228]">
                  <td colSpan={2} className="px-4 py-3">Total</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(data.trialBalance.totalDebit)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(data.trialBalance.totalCredit)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Profit & Loss */}
      {tab === "pnl" && data?.pnl && (
        <Card className="p-6">
          <h3 className="text-lg font-bold">Profit &amp; Loss Statement (Accrual)</h3>
          <p className="mb-4 text-xs text-[#5a6069]">Capital, loans, fixed assets &amp; owner drawings are excluded from P&amp;L.</p>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              <h4 className="mb-2 text-sm font-semibold text-[#16a34a]">Operating Income</h4>
              {data.pnl.incomeAccounts.map((a: any) => (
                <div key={a.code} className="flex justify-between border-b py-1.5 text-sm">
                  <span>{a.name}</span>
                  <span className="tabular-nums">{formatINR(a.amount)}</span>
                </div>
              ))}
              <div className="mt-2 flex justify-between font-bold text-[#16a34a]">
                <span>Total Income</span>
                <span>{formatINR(data.pnl.totalIncome)}</span>
              </div>
            </div>
            <div>
              <h4 className="mb-2 text-sm font-semibold text-[#dc2626]">COGS &amp; Operating Expenses</h4>
              {[...data.pnl.cogsAccounts, ...data.pnl.directExpenseAccounts, ...data.pnl.operatingExpenseAccounts].map((a: any) => (
                <div key={a.code} className="flex justify-between border-b py-1.5 text-sm">
                  <span>{a.name}</span>
                  <span className="tabular-nums">{formatINR(a.amount)}</span>
                </div>
              ))}
              <div className="mt-2 flex justify-between font-bold text-[#dc2626]">
                <span>Total Expenses</span>
                <span>{formatINR(data.pnl.totalExpenses)}</span>
              </div>
            </div>
          </div>
          <div className="mt-6 flex items-center justify-between rounded-xl bg-[#f5f6f7] p-4 text-lg font-bold dark:bg-[#1f2228]">
            <span>Net Profit / (Loss)</span>
            <span className={data.pnl.netProfit >= 0 ? "text-[#16a34a]" : "text-[#dc2626]"}>
              {formatINR(data.pnl.netProfit)}
            </span>
          </div>
        </Card>
      )}

      {/* Balance Sheet */}
      {tab === "balance" && data?.balanceSheet && (
        <Card className="p-6">
          <h3 className="mb-4 text-lg font-bold">Balance Sheet</h3>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              <h4 className="mb-2 text-sm font-semibold">Assets</h4>
              {data.balanceSheet.assets.filter((a: any) => a.balance !== 0).map((a: any) => (
                <div key={a.code} className="flex justify-between border-b py-1.5 text-sm">
                  <span>{a.name}</span>
                  <span className="tabular-nums">{formatINR(a.balance)}</span>
                </div>
              ))}
              <div className="mt-2 flex justify-between font-bold">
                <span>Total Assets</span>
                <span>{formatINR(data.balanceSheet.totalAssets)}</span>
              </div>
            </div>
            <div>
              <h4 className="mb-2 text-sm font-semibold">Liabilities &amp; Equity</h4>
              {data.balanceSheet.liabilities.filter((a: any) => a.balance !== 0).map((a: any) => (
                <div key={a.code} className="flex justify-between border-b py-1.5 text-sm">
                  <span>{a.name}</span>
                  <span className="tabular-nums">{formatINR(a.balance)}</span>
                </div>
              ))}
              {data.balanceSheet.equity.filter((a: any) => a.balance !== 0).map((a: any) => (
                <div key={a.code} className="flex justify-between border-b py-1.5 text-sm">
                  <span>{a.name}</span>
                  <span className="tabular-nums">{formatINR(a.balance)}</span>
                </div>
              ))}
              <div className="flex justify-between border-b py-1.5 text-sm font-medium">
                <span>Current Net Profit / (Loss)</span>
                <span className="tabular-nums">{formatINR(data.balanceSheet.retainedEarnings)}</span>
              </div>
              <div className="mt-2 flex justify-between font-bold">
                <span>Total Liabilities &amp; Equity</span>
                <span>{formatINR(data.balanceSheet.totalLiabilitiesAndEquity)}</span>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Cash Flow */}
      {tab === "cashflow" && data?.cashFlow && (
        <Card className="p-6">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 mb-4">
            <div className="rounded-lg bg-[#f5f6f7] p-3 dark:bg-[#1f2228]">
              <p className="text-xs text-[#5a6069]">Opening Cash/Bank</p>
              <p className="font-bold tabular-nums">{formatINR(data.cashFlow.openingCashBank)}</p>
            </div>
            <div className="rounded-lg bg-[#f5f6f7] p-3 dark:bg-[#1f2228]">
              <p className="text-xs text-[#5a6069]">Total Inflows</p>
              <p className="font-bold text-[#16a34a] tabular-nums">{formatINR(data.cashFlow.totalInflows)}</p>
            </div>
            <div className="rounded-lg bg-[#f5f6f7] p-3 dark:bg-[#1f2228]">
              <p className="text-xs text-[#5a6069]">Total Outflows</p>
              <p className="font-bold text-[#dc2626] tabular-nums">{formatINR(data.cashFlow.totalOutflows)}</p>
            </div>
            <div className="rounded-lg bg-[#f5f6f7] p-3 dark:bg-[#1f2228]">
              <p className="text-xs text-[#5a6069]">Closing Cash/Bank</p>
              <p className="font-bold tabular-nums">{formatINR(data.cashFlow.closingCashBank)}</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-[#f8f9fa] uppercase dark:bg-[#1f2228]">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Voucher</th>
                  <th className="px-3 py-2">Account</th>
                  <th className="px-3 py-2">Description</th>
                  <th className="px-3 py-2 text-right">Inflow</th>
                  <th className="px-3 py-2 text-right">Outflow</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {data.cashFlow.items.map((i: any, idx: number) => (
                  <tr key={idx}>
                    <td className="px-3 py-2">{formatDateDDMMYYYY(i.date)}</td>
                    <td className="px-3 py-2 font-mono">{i.voucherNumber}</td>
                    <td className="px-3 py-2">{i.accountName}</td>
                    <td className="px-3 py-2">{i.description}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-[#16a34a]">{i.inflow > 0 ? formatINR(i.inflow) : "-"}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-[#dc2626]">{i.outflow > 0 ? formatINR(i.outflow) : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create Ledger Account Modal */}
      <Modal open={accOpen} onClose={() => setAccOpen(false)} title="Add Ledger Account">
        <form onSubmit={handleCreateAccount} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label required>Account Code</Label>
            <Input value={accForm.code} onChange={(e) => setAccForm({ ...accForm, code: e.target.value })} required placeholder="e.g. 1003" />
          </div>
          <div>
            <Label required>Account Name</Label>
            <Input value={accForm.name} onChange={(e) => setAccForm({ ...accForm, name: e.target.value })} required placeholder="e.g. SBI Current Account" />
          </div>
          <div>
            <Label required>Account Type</Label>
            <Select value={accForm.type} onChange={(e) => setAccForm({ ...accForm, type: e.target.value })}>
              <option value="ASSET">Asset</option>
              <option value="LIABILITY">Liability</option>
              <option value="EQUITY">Equity / Capital</option>
              <option value="INCOME">Income</option>
              <option value="EXPENSE">Expense</option>
            </Select>
          </div>
          <div>
            <Label required>Sub-Type</Label>
            <Select value={accForm.subType} onChange={(e) => setAccForm({ ...accForm, subType: e.target.value })}>
              <option value="BANK">Bank Account</option>
              <option value="CASH">Cash Account</option>
              <option value="FIXED_ASSET">Fixed Asset</option>
              <option value="LOAN">Loan</option>
              <option value="CAPITAL">Owner Capital</option>
              <option value="DRAWINGS">Owner Drawings</option>
              <option value="OPERATING_EXPENSE">Operating Expense</option>
              <option value="OTHER_INCOME">Other Income</option>
            </Select>
          </div>
          <div>
            <Label>Opening Balance (₹)</Label>
            <Input type="number" step="0.01" min="0" value={accForm.openingBalance} onChange={(e) => setAccForm({ ...accForm, openingBalance: e.target.value })} />
          </div>
          <div>
            <Label>Normal Balance</Label>
            <Select value={accForm.openingBalanceType} onChange={(e) => setAccForm({ ...accForm, openingBalanceType: e.target.value })}>
              <option value="DEBIT">Debit</option>
              <option value="CREDIT">Credit</option>
            </Select>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setAccOpen(false)}>Cancel</Button>
            <Button type="submit">Create Account</Button>
          </div>
        </form>
      </Modal>

      {/* Post Manual Journal / Capital / Loan Modal */}
      <Modal open={jvOpen} onClose={() => setJvOpen(false)} title="Post Balanced Journal Entry" maxWidth="max-w-3xl">
        <form onSubmit={handlePostJournal} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <Label required>Voucher Type</Label>
              <Select value={jvForm.voucherType} onChange={(e) => setJvForm({ ...jvForm, voucherType: e.target.value })}>
                <option value="JOURNAL">Journal Entry</option>
                <option value="CONTRA">Contra (Cash/Bank)</option>
                <option value="RECEIPT">Capital / Loan Receipt</option>
                <option value="PAYMENT">Drawings / Asset Payment</option>
              </Select>
            </div>
            <div>
              <Label required>Entry Date</Label>
              <Input type="date" value={jvForm.entryDate} onChange={(e) => setJvForm({ ...jvForm, entryDate: e.target.value })} required />
            </div>
            <div>
              <Label>Reference #</Label>
              <Input value={jvForm.referenceNumber} onChange={(e) => setJvForm({ ...jvForm, referenceNumber: e.target.value })} />
            </div>
            <div className="sm:col-span-3">
              <Label required>Description</Label>
              <Input value={jvForm.description} onChange={(e) => setJvForm({ ...jvForm, description: e.target.value })} required placeholder="e.g. Owner capital introduced or sewing machine purchased" />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border p-3 dark:border-[#272b33]">
            <div className="flex justify-between items-center">
              <span className="text-xs font-semibold">Journal Lines (Debits must equal Credits)</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setJvLines((l) => [...l, { accountId: accounts[0]?.id || "", debit: "0", credit: "0", narration: "" }])}>
                + Add Line
              </Button>
            </div>
            {jvLines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                <Select className="sm:col-span-2" value={line.accountId} onChange={(e) => setJvLines((p) => p.map((r, i) => (i === idx ? { ...r, accountId: e.target.value } : r)))}>
                  {accounts.map((a: any) => <option key={a.id} value={a.id}>{a.code} - {a.name}</option>)}
                </Select>
                <Input type="number" step="0.01" min="0" placeholder="Debit ₹" value={line.debit} onChange={(e) => setJvLines((p) => p.map((r, i) => (i === idx ? { ...r, debit: e.target.value } : r)))} />
                <Input type="number" step="0.01" min="0" placeholder="Credit ₹" value={line.credit} onChange={(e) => setJvLines((p) => p.map((r, i) => (i === idx ? { ...r, credit: e.target.value } : r)))} />
                <Input placeholder="Narration" value={line.narration} onChange={(e) => setJvLines((p) => p.map((r, i) => (i === idx ? { ...r, narration: e.target.value } : r)))} />
              </div>
            ))}
            <div className="flex justify-end gap-6 pt-2 text-xs font-semibold">
              <span>Total Dr: {formatINR(totalDr)}</span>
              <span>Total Cr: {formatINR(totalCr)}</span>
              <span className={Math.abs(totalDr - totalCr) < 0.01 && totalDr > 0 ? "text-[#16a34a]" : "text-[#dc2626]"}>
                {Math.abs(totalDr - totalCr) < 0.01 && totalDr > 0 ? "Balanced" : "Not Balanced"}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setJvOpen(false)}>Cancel</Button>
            <Button type="submit">Post Entry</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
