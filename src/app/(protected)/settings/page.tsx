"use client";

import React, { useCallback, useEffect, useState } from "react";
import { DatabaseBackup, Download, KeyRound, Save, Shield, Upload } from "lucide-react";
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
import { formatDateTimeIST } from "@/lib/date";
import { compressImageIfNeeded } from "@/lib/image-compress";
import { ALL_PERMISSION_KEYS, PermissionKey } from "@/lib/permissions";

export default function SettingsPage() {
  const { user, can, refreshSession } = useApp();
  const [tab, setTab] = useState<"company" | "masters" | "users" | "backups" | "audit">("company");
  const [settings, setSettings] = useState<any>(null);
  const [productCats, setProductCats] = useState<any[]>([]);
  const [materialCats, setMaterialCats] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [backups, setBackups] = useState<any[]>([]);
  const [usage, setUsage] = useState<any | null>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Master additions
  const [newProdCat, setNewProdCat] = useState("");
  const [newMatCat, setNewMatCat] = useState("");
  const [newMatFabric, setNewMatFabric] = useState(false);
  const [newUnitCode, setNewUnitCode] = useState("");
  const [newUnitName, setNewUnitName] = useState("");

  // Password reset modal for second user
  const [resetTarget, setResetTarget] = useState<any | null>(null);
  const [resetPw, setResetPw] = useState("");

  const loadAll = useCallback(async () => {
    const sRes = await fetch("/api/settings");
    if (sRes.ok) {
      const d = await sRes.json();
      setSettings(d.settings);
      setProductCats(d.productCategories ?? []);
      setMaterialCats(d.materialCategories ?? []);
      setUnits(d.units ?? []);
      setAuditLogs(d.auditLogs ?? []);
    }
    if (can("manageUsers")) {
      const uRes = await fetch("/api/users");
      if (uRes.ok) {
        const d = await uRes.json();
        setUsers(d.users ?? []);
      }
    }
    if (can("manageBackups")) {
      const [bRes, uRes] = await Promise.all([
        fetch("/api/backups"),
        fetch("/api/system/usage"),
      ]);
      if (bRes.ok) {
        const d = await bRes.json();
        setBackups(d.backups ?? []);
      }
      if (uRes.ok) {
        setUsage(await uRes.json());
      }
    }
  }, [can]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to save settings");
      return;
    }
    setSuccess("Company settings updated.");
    refreshSession();
    loadAll();
  }

  async function handleLogoUpload(file: File) {
    const compressed = await compressImageIfNeeded(file, 800, 0.85);
    const fd = new FormData();
    fd.append("file", compressed);
    fd.append("category", "LOGO");
    const res = await fetch("/api/files/upload", { method: "POST", body: fd });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Logo upload failed");
      return;
    }
    setSettings((s: any) => ({ ...s, logoFileId: d.file.id }));
    setSuccess("Logo uploaded. Click Save Settings to apply.");
  }

  async function handleAddMaster(action: string, payload: Record<string, unknown>) {
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to add item");
      return;
    }
    setSuccess("Master entry added.");
    setNewProdCat("");
    setNewMatCat("");
    setNewUnitCode("");
    setNewUnitName("");
    loadAll();
  }

  async function togglePermission(targetUser: any, key: PermissionKey) {
    const nextPerms = { ...targetUser.permissions, [key]: !targetUser.permissions[key] };
    const res = await fetch("/api/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetUserId: targetUser.id, permissions: nextPerms }),
    });
    if (res.ok) {
      setSuccess(`Updated permissions for ${targetUser.userId}.`);
      loadAll();
    } else {
      const d = await res.json();
      setError(d.error || "Failed to update permissions");
    }
  }

  async function handleResetUserPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    const res = await fetch("/api/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetUserId: resetTarget.id, resetPassword: resetPw }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Failed to reset password");
      return;
    }
    setSuccess(`Password securely reset for '${resetTarget.userId}'.`);
    setResetTarget(null);
    setResetPw("");
  }

  async function handleCreateBackup() {
    setError(null);
    const res = await fetch("/api/backups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: "Manual backup from Settings" }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Backup failed");
      return;
    }
    setSuccess(`Backup ${d.backup.fileName} created.`);
    loadAll();
  }

  async function handleRestoreBackupFile(file: File) {
    if (!window.confirm("Restoring a backup replaces current business data with the backup snapshot. Continue?")) {
      return;
    }
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/backups", { method: "POST", body: fd });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Restore failed");
      return;
    }
    setSuccess("Database restored successfully.");
    loadAll();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Company Settings &amp; Administration</h1>
        <p className="text-sm text-[#5a6069] dark:text-[#9ca3af]">
          Company profile, numbering, print layouts, user permissions, backups &amp; audit logs
        </p>
      </div>

      <StatusAlert type="error" message={error} onClose={() => setError(null)} />
      <StatusAlert type="success" message={success} onClose={() => setSuccess(null)} />

      <div className="flex flex-wrap gap-2 border-b border-[#e2e5e9] pb-3 dark:border-[#272b33]">
        {[
          { key: "company", label: "Company & Print" },
          { key: "masters", label: "Categories & Units" },
          ...(can("manageUsers") ? [{ key: "users", label: "Users & Permissions" }] : []),
          ...(can("manageBackups") ? [{ key: "backups", label: "Database Backups" }] : []),
          { key: "audit", label: "Activity & Audit Log" },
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

      {/* Company Settings */}
      {tab === "company" && settings && (
        <Card className="p-6">
          <form onSubmit={handleSaveSettings} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label required>Company Name</Label>
              <Input value={settings.companyName} onChange={(e) => setSettings({ ...settings, companyName: e.target.value })} required />
            </div>
            <div>
              <Label required>Contact Mobile</Label>
              <Input value={settings.mobile} onChange={(e) => setSettings({ ...settings, mobile: e.target.value })} required />
            </div>
            <div className="sm:col-span-2">
              <Label required>Address</Label>
              <Input value={settings.address} onChange={(e) => setSettings({ ...settings, address: e.target.value })} required />
            </div>
            <div>
              <Label>GSTIN</Label>
              <Input value={settings.gstin || ""} onChange={(e) => setSettings({ ...settings, gstin: e.target.value })} />
            </div>
            <div>
              <Label>Active Financial Year (April–March)</Label>
              <Input value={settings.activeFinancialYear} onChange={(e) => setSettings({ ...settings, activeFinancialYear: e.target.value })} />
            </div>
            <div>
              <Label>Challan Prefix</Label>
              <Input value={settings.challanPrefix} onChange={(e) => setSettings({ ...settings, challanPrefix: e.target.value })} />
            </div>
            <div>
              <Label>Invoice / Bill / Batch Prefixes</Label>
              <div className="grid grid-cols-3 gap-2">
                <Input value={settings.invoicePrefix} onChange={(e) => setSettings({ ...settings, invoicePrefix: e.target.value })} placeholder="INV" />
                <Input value={settings.billPrefix} onChange={(e) => setSettings({ ...settings, billPrefix: e.target.value })} placeholder="PUR" />
                <Input value={settings.batchPrefix} onChange={(e) => setSettings({ ...settings, batchPrefix: e.target.value })} placeholder="BATCH" />
              </div>
            </div>
            <div>
              <Label>Default Print Paper Size</Label>
              <Select value={settings.printPaperSize} onChange={(e) => setSettings({ ...settings, printPaperSize: e.target.value })}>
                <option value="A4">A4</option>
                <option value="A5">A5</option>
              </Select>
            </div>
            <div>
              <Label>Company Logo</Label>
              <div className="flex items-center gap-3">
                {settings.logoFileId && (
                  <img src={`/api/files/${settings.logoFileId}`} alt="Logo" className="h-10 w-10 rounded border object-contain" />
                )}
                <input type="file" accept=".png,.jpg,.jpeg,.webp" onChange={(e) => e.target.files?.[0] && handleLogoUpload(e.target.files[0])} className="text-xs" />
              </div>
            </div>
            <div className="sm:col-span-2">
              <Label>Print Footer Note</Label>
              <Input value={settings.printFooterNote} onChange={(e) => setSettings({ ...settings, printFooterNote: e.target.value })} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={settings.allowNegativeStock} onChange={(e) => setSettings({ ...settings, allowNegativeStock: e.target.checked })} />
              Allow Negative Stock Globally (Not Recommended)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={settings.autoBackupEnabled} onChange={(e) => setSettings({ ...settings, autoBackupEnabled: e.target.checked })} />
              Enable Automatic Daily Database Backups
            </label>
            <div className="flex justify-end sm:col-span-2">
              <Button type="submit">
                <Save className="h-4 w-4" /> Save Settings
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Masters Tab */}
      {tab === "masters" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="p-5 space-y-3">
            <h3 className="font-semibold">Product Categories</h3>
            <div className="flex flex-wrap gap-1.5">
              {productCats.map((c) => <Badge key={c.id}>{c.name}</Badge>)}
            </div>
            <div className="flex gap-2">
              <Input placeholder="New category (e.g. Dupatta)" value={newProdCat} onChange={(e) => setNewProdCat(e.target.value)} />
              <Button size="sm" onClick={() => handleAddMaster("ADD_PRODUCT_CATEGORY", { name: newProdCat })}>Add</Button>
            </div>
          </Card>

          <Card className="p-5 space-y-3">
            <h3 className="font-semibold">Material Categories</h3>
            <div className="flex flex-wrap gap-1.5">
              {materialCats.map((c) => <Badge key={c.id}>{c.name}</Badge>)}
            </div>
            <div className="space-y-2">
              <Input placeholder="New material category" value={newMatCat} onChange={(e) => setNewMatCat(e.target.value)} />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={newMatFabric} onChange={(e) => setNewMatFabric(e.target.checked)} />
                  Is Fabric Type
                </label>
                <Button size="sm" onClick={() => handleAddMaster("ADD_MATERIAL_CATEGORY", { name: newMatCat, isFabric: newMatFabric })}>Add</Button>
              </div>
            </div>
          </Card>

          <Card className="p-5 space-y-3">
            <h3 className="font-semibold">Measurement Units</h3>
            <div className="flex flex-wrap gap-1.5">
              {units.map((u) => <Badge key={u.id}>{u.name} ({u.code})</Badge>)}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="Code (e.g. BOX)" value={newUnitCode} onChange={(e) => setNewUnitCode(e.target.value)} />
              <Input placeholder="Name (e.g. Box)" value={newUnitName} onChange={(e) => setNewUnitName(e.target.value)} />
            </div>
            <Button size="sm" onClick={() => handleAddMaster("ADD_UNIT", { code: newUnitCode, name: newUnitName })}>Add Unit</Button>
          </Card>
        </div>
      )}

      {/* Users & Permissions Tab */}
      {tab === "users" && (
        <div className="space-y-4">
          {users.map((u) => (
            <Card key={u.id} className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3 dark:border-[#272b33]">
                <div>
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4" />
                    <span className="font-semibold">{u.name}</span>
                    <Badge variant={u.role === "ADMIN" ? "info" : "neutral"}>{u.role}</Badge>
                    <Badge variant={u.isActive ? "success" : "danger"}>{u.isActive ? "Active" : "Disabled"}</Badge>
                  </div>
                  <p className="text-xs text-[#5a6069]">User ID: <strong>{u.userId}</strong> • Last login: {formatDateTimeIST(u.lastLoginAt)}</p>
                </div>
                {user?.role === "ADMIN" && u.id !== user.id && (
                  <Button size="sm" variant="outline" onClick={() => setResetTarget(u)}>
                    <KeyRound className="h-3.5 w-3.5" /> Reset User Password
                  </Button>
                )}
              </div>

              {u.role === "STAFF" && (
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {ALL_PERMISSION_KEYS.map((perm) => (
                    <label key={perm.key} className="flex items-center gap-2 rounded border p-2 text-xs dark:border-[#272b33]">
                      <input
                        type="checkbox"
                        checked={Boolean(u.permissions?.[perm.key])}
                        onChange={() => togglePermission(u, perm.key)}
                      />
                      <span>{perm.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* Backups Tab */}
      {tab === "backups" && (
        <div className="space-y-4">
          {usage && (
            <Card className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Free-Tier Database &amp; Storage Usage</h3>
                <span className="text-xs text-[#5a6069]">Supabase Free Limits: 500 MB DB • 1 GB Storage</span>
              </div>
              {usage.warnings?.map((w: string, i: number) => (
                <StatusAlert key={i} type="warning" message={w} />
              ))}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                <div>
                  <div className="mb-1 flex justify-between">
                    <span>PostgreSQL Database</span>
                    <span className="font-semibold">
                      {(usage.dbUsedBytes / (1024 * 1024)).toFixed(2)} MB / 500 MB ({usage.dbPercent}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#eef0f2] dark:bg-[#23262d]">
                    <div
                      className={`h-full ${usage.dbPercent >= 80 ? "bg-[#dc2626]" : "bg-[#141517] dark:bg-[#f4f5f6]"}`}
                      style={{ width: `${usage.dbPercent}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between">
                    <span>File &amp; Backup Storage ({usage.fileCount} files, {usage.backupCount} backups)</span>
                    <span className="font-semibold">
                      {(usage.storageUsedBytes / (1024 * 1024)).toFixed(2)} MB / 1024 MB ({usage.storagePercent}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#eef0f2] dark:bg-[#23262d]">
                    <div
                      className={`h-full ${usage.storagePercent >= 80 ? "bg-[#dc2626]" : "bg-[#16a34a]"}`}
                      style={{ width: `${usage.storagePercent}%` }}
                    />
                  </div>
                </div>
              </div>
            </Card>
          )}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold">PostgreSQL Snapshot Backups &amp; Recovery</h3>
                <p className="text-xs text-[#5a6069]">Automatic daily backups are stored securely in private storage.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href="/api/backups?downloadDirect=1"
                  className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium hover:bg-[#f5f6f7] dark:border-[#272b33]"
                >
                  <Download className="h-4 w-4" /> Instant JSON Export
                </a>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium hover:bg-[#f5f6f7] dark:border-[#272b33]">
                  <Upload className="h-4 w-4" /> Restore from JSON File
                  <input
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleRestoreBackupFile(e.target.files[0])}
                  />
                </label>
                <Button onClick={handleCreateBackup}>
                  <DatabaseBackup className="h-4 w-4" /> Create Manual Backup
                </Button>
              </div>
            </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-[#f8f9fa] uppercase dark:bg-[#1f2228]">
                <tr>
                  <th className="px-3 py-2">Created At</th>
                  <th className="px-3 py-2">File Name</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2 text-right">Size</th>
                  <th className="px-3 py-2 text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {backups.map((b) => (
                  <tr key={b.id}>
                    <td className="px-3 py-2">{formatDateTimeIST(b.createdAt)}</td>
                    <td className="px-3 py-2 font-mono">{b.fileName}</td>
                    <td className="px-3 py-2"><Badge>{b.type}</Badge></td>
                    <td className="px-3 py-2 text-right">{(b.sizeBytes / 1024).toFixed(1)} KB</td>
                    <td className="px-3 py-2 text-right">
                      <a
                        href={`/api/backups?downloadId=${b.id}`}
                        className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:bg-[#f5f6f7]"
                      >
                        <Download className="h-3 w-3" /> Download
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        </div>
      )}

      {/* Audit Log Tab */}
      {tab === "audit" && (
        <Card>
          <CardHeader title="Login &amp; Financial Activity History" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-[#f8f9fa] uppercase dark:bg-[#1f2228]">
                <tr>
                  <th className="px-3 py-2">Timestamp (IST)</th>
                  <th className="px-3 py-2">User</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Entity</th>
                  <th className="px-3 py-2">Summary</th>
                  <th className="px-3 py-2">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#272b33]">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-3 py-2 whitespace-nowrap">{formatDateTimeIST(log.createdAt)}</td>
                    <td className="px-3 py-2 font-medium">{log.user?.userId || "System"}</td>
                    <td className="px-3 py-2"><Badge>{log.action}</Badge></td>
                    <td className="px-3 py-2">{log.entityType}</td>
                    <td className="px-3 py-2">{log.summary}</td>
                    <td className="px-3 py-2 font-mono">{log.ipAddress || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Reset Second User Password Modal */}
      <Modal open={!!resetTarget} onClose={() => setResetTarget(null)} title={`Reset Password: ${resetTarget?.userId}`} maxWidth="max-w-md">
        <form onSubmit={handleResetUserPassword} className="space-y-4">
          <p className="text-xs text-[#5a6069]">
            Setting a new password will immediately sign out active sessions for <strong>{resetTarget?.name}</strong>.
          </p>
          <div>
            <Label required>New Password (min 8 characters)</Label>
            <Input type="password" minLength={8} value={resetPw} onChange={(e) => setResetPw(e.target.value)} required />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setResetTarget(null)}>Cancel</Button>
            <Button type="submit">Reset Password</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
