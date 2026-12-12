"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  Cog,
  Factory,
  FileText,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptIndianRupee,
  Search,
  Settings,
  ShoppingBag,
  Sun,
  Truck,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { useApp } from "@/components/providers/AppContext";
import { Button, Input, Modal, StatusAlert, cn } from "@/components/ui/primitives";
import { SupportedLanguage } from "@/lib/i18n";
import { PermissionKey } from "@/lib/permissions";

interface NavItem {
  href: string;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: PermissionKey;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard, permission: "viewDashboard" },
  { href: "/employees", labelKey: "employees", icon: Users, permission: "manageEmployees" },
  { href: "/inventory", labelKey: "inventory", icon: Boxes, permission: "manageInventory" },
  { href: "/production", labelKey: "production", icon: Factory, permission: "manageProduction" },
  { href: "/job-work", labelKey: "jobWork", icon: PackageCheck, permission: "manageJobWork" },
  { href: "/expenses", labelKey: "expenses", icon: ReceiptIndianRupee, permission: "manageExpenses" },
  { href: "/transport", labelKey: "transport", icon: Truck, permission: "manageTransport" },
  { href: "/machines", labelKey: "machines", icon: Cog, permission: "manageMachines" },
  { href: "/challans", labelKey: "challans", icon: FileText, permission: "manageChallans" },
  { href: "/parties", labelKey: "parties", icon: Building2, permission: "manageParties" },
  { href: "/sales-purchases", labelKey: "salesPurchases", icon: ShoppingBag, permission: "manageSalesPurchases" },
  { href: "/accounts", labelKey: "accounts", icon: BookOpen, permission: "viewAccounts" },
  { href: "/reports", labelKey: "reports", icon: BarChart3, permission: "viewReports" },
  { href: "/settings", labelKey: "settings", icon: Settings, permission: "manageSettings" },
];

interface SearchResult {
  type: string;
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

interface NotificationItem {
  id: string;
  severity: "warning" | "danger" | "info";
  title: string;
  description: string;
  href: string;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, company, language, theme, t, can, setLanguage, toggleTheme } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Global search
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Notifications
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // Password Change Modal
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [pwLoading, setPwLoading] = useState(false);

  // Keyboard shortcut Ctrl+K for global search
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // Load notifications periodically (visibility-aware to minimize free-tier API invocations)
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/notifications", { cache: "no-store" });
        if (res.ok && active) {
          const data = await res.json();
          setNotifications(data.items ?? []);
        }
      } catch {
        // ignore
      }
    };
    load();
    const timer = setInterval(load, 5 * 60 * 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // Global search debounced query
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        if (res.ok) {
          const data = await res.json();
          setSearchResults(data.results ?? []);
          setSearchOpen(true);
        }
      } catch {
        // ignore
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    if (newPassword.length < 8) {
      setPwError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("New passwords do not match.");
      return;
    }
    setPwLoading(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPwError(data.error || "Failed to update password.");
      } else {
        setPwSuccess("Password updated successfully.");
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      }
    } finally {
      setPwLoading(false);
    }
  }

  const visibleNavItems = NAV_ITEMS.filter((item) => {
    if (item.href === "/settings") {
      return can("manageSettings") || can("manageUsers") || can("manageBackups");
    }
    return !item.permission || can(item.permission);
  });

  const logoSrc = company?.logoFileId ? `/api/files/${company.logoFileId}` : null;

  return (
    <div className="flex min-h-screen bg-[#f5f6f7] text-[#141517] dark:bg-[#0d0e10] dark:text-[#f4f5f6]">
      {/* Mobile Sidebar Backdrop */}
      {mobileOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "no-print fixed inset-y-0 left-0 z-50 flex flex-col border-r border-[#e2e5e9] bg-white transition-all duration-200 dark:border-[#272b33] dark:bg-[#141517] lg:sticky lg:top-0 lg:h-screen",
          collapsed ? "lg:w-[72px]" : "lg:w-64",
          mobileOpen ? "w-64 translate-x-0" : "-translate-x-full lg:translate-x-0"
        )}
      >
        {/* Brand Header */}
        <div
          className={cn(
            "flex h-16 items-center border-b border-[#e2e5e9] dark:border-[#272b33]",
            collapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link
            href="/dashboard"
            className={cn(
              "flex items-center overflow-hidden",
              collapsed ? "justify-center" : "gap-2.5"
            )}
          >
            {logoSrc ? (
              <img
                src={logoSrc}
                alt="Logo"
                className="h-9 w-9 shrink-0 rounded-lg object-contain border border-[#e2e5e9] bg-white p-0.5"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#141517] text-xs font-bold text-white dark:bg-[#f4f5f6] dark:text-[#141517]">
                SV
              </div>
            )}
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold leading-tight">
                  {company?.companyName || t("appName")}
                </p>
                <p className="truncate text-[11px] text-[#5a6069] dark:text-[#9ca3af]">
                  FY {company?.activeFinancialYear || "2026-27"}
                </p>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1 text-[#5a6069] lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className={cn("flex-1 space-y-1 overflow-y-auto py-3", collapsed ? "px-2" : "px-2.5")}>
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                title={collapsed ? t(item.labelKey) : undefined}
                className={cn(
                  "flex items-center rounded-lg text-sm font-medium transition-colors",
                  collapsed
                    ? "mx-auto h-10 w-10 justify-center px-0"
                    : "gap-3 px-3 py-2.5",
                  active
                    ? "bg-[#141517] text-white dark:bg-[#f4f5f6] dark:text-[#141517]"
                    : "text-[#4b5563] hover:bg-[#eef0f2] hover:text-[#141517] dark:text-[#9ca3af] dark:hover:bg-[#23262d] dark:hover:text-white"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">{t(item.labelKey)}</span>}
              </Link>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className={cn("border-t border-[#e2e5e9] dark:border-[#272b33]", collapsed ? "p-2" : "p-3")}>
          {!collapsed && user && (
            <div className="mb-2 rounded-lg bg-[#f5f6f7] px-3 py-2 dark:bg-[#1f2228]">
              <p className="truncate text-xs font-semibold">{user.name}</p>
              <p className="text-[11px] text-[#5a6069] dark:text-[#9ca3af]">
                ID: {user.userId} ({user.role})
              </p>
            </div>
          )}
          <div className={cn("flex gap-1.5", collapsed ? "flex-col items-center" : "items-center")}>
            <button
              type="button"
              onClick={() => {
                setPwError(null);
                setPwSuccess(null);
                setPwModalOpen(true);
              }}
              title={t("changePassword")}
              className={cn(
                "flex items-center justify-center rounded-lg border border-[#e2e5e9] text-xs font-medium text-[#4b5563] hover:bg-[#eef0f2] dark:border-[#272b33] dark:text-[#d1d5db] dark:hover:bg-[#23262d]",
                collapsed ? "h-9 w-9 p-0" : "flex-1 gap-1.5 px-2.5 py-2"
              )}
            >
              <KeyRound className="h-3.5 w-3.5" />
              {!collapsed && <span>Password</span>}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title={t("logout")}
              className={cn(
                "flex items-center justify-center rounded-lg border border-red-200 text-xs font-medium text-[#dc2626] hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/40",
                collapsed ? "h-9 w-9 p-0" : "gap-1.5 px-2.5 py-2"
              )}
            >
              <LogOut className="h-3.5 w-3.5" />
              {!collapsed && <span>{t("logout")}</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-x-hidden">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#e2e5e9] bg-white/95 px-4 backdrop-blur-xs dark:border-[#272b33] dark:bg-[#141517]/95 lg:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-[#5a6069] hover:bg-[#eef0f2] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#e2e5e9] bg-white text-[#4b5563] hover:bg-[#f5f6f7] dark:border-[#272b33] dark:bg-[#1f2228] dark:text-[#e5e7eb] lg:flex"
              title={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>

            {/* Global Search */}
            <div className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9ca3af]" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => searchResults.length > 0 && setSearchOpen(true)}
                placeholder={`${t("searchPlaceholder")} (Ctrl+K)`}
                className="h-9 w-full rounded-lg border border-[#e2e5e9] bg-[#f5f6f7] pl-9 pr-8 text-sm text-[#141517] placeholder:text-[#9ca3af] focus:border-[#141517] focus:bg-white focus:outline-none dark:border-[#272b33] dark:bg-[#1f2228] dark:text-[#f4f5f6]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setSearchOpen(false);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9ca3af] hover:text-[#141517]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}

              {searchOpen && searchQuery.trim().length >= 2 && (
                <div className="absolute left-0 right-0 top-11 z-50 max-h-96 overflow-y-auto rounded-xl border border-[#e2e5e9] bg-white p-2 shadow-xl dark:border-[#272b33] dark:bg-[#16181c]">
                  {searchResults.length === 0 ? (
                    <p className="px-3 py-4 text-center text-xs text-[#5a6069]">
                      {t("noData")}
                    </p>
                  ) : (
                    searchResults.map((res) => (
                      <button
                        key={`${res.type}-${res.id}`}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          setSearchQuery("");
                          router.push(res.href);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-[#f5f6f7] dark:hover:bg-[#1f2228]"
                      >
                        <div>
                          <p className="text-sm font-medium">{res.title}</p>
                          <p className="text-xs text-[#5a6069] dark:text-[#9ca3af]">
                            {res.subtitle}
                          </p>
                        </div>
                        <span className="rounded bg-[#eef0f2] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#4b5563] dark:bg-[#23262d] dark:text-[#d1d5db]">
                          {res.type}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Language Switcher */}
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
              aria-label={t("language")}
              className="h-9 rounded-lg border border-[#e2e5e9] bg-white px-2.5 text-xs font-medium text-[#141517] dark:border-[#272b33] dark:bg-[#1f2228] dark:text-[#f4f5f6]"
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
              <option value="gu">ગુજરાતી</option>
            </select>

            {/* Light / Dark Mode */}
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === "light" ? t("darkMode") : t("lightMode")}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e2e5e9] bg-white text-[#4b5563] hover:bg-[#f5f6f7] dark:border-[#272b33] dark:bg-[#1f2228] dark:text-[#e5e7eb]"
            >
              {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#e2e5e9] bg-white text-[#4b5563] hover:bg-[#f5f6f7] dark:border-[#272b33] dark:bg-[#1f2228] dark:text-[#e5e7eb]"
                title={t("notifications")}
              >
                <Bell className="h-4 w-4" />
                {notifications.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#dc2626] px-1 text-[10px] font-bold text-white">
                    {notifications.length > 9 ? "9+" : notifications.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-11 z-50 w-80 sm:w-96 rounded-xl border border-[#e2e5e9] bg-white shadow-xl dark:border-[#272b33] dark:bg-[#16181c]">
                  <div className="flex items-center justify-between border-b border-[#e2e5e9] px-4 py-3 dark:border-[#272b33]">
                    <span className="text-sm font-semibold">{t("notifications")}</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-[#5a6069] hover:text-[#141517]"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-96 overflow-y-auto p-2">
                    {notifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#5a6069]">
                        All caught up! No pending alerts.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            router.push(n.href);
                          }}
                          className="flex w-full items-start gap-2.5 rounded-lg p-2.5 text-left hover:bg-[#f5f6f7] dark:hover:bg-[#1f2228]"
                        >
                          {n.severity === "danger" ? (
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#dc2626]" />
                          ) : (
                            <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-semibold">{n.title}</p>
                            <p className="text-xs text-[#5a6069] dark:text-[#9ca3af]">
                              {n.description}
                            </p>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>

      {/* Change Own Password Modal */}
      <Modal
        open={pwModalOpen}
        onClose={() => setPwModalOpen(false)}
        title={t("changePassword")}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleChangePassword} className="space-y-4">
          <StatusAlert type="error" message={pwError} onClose={() => setPwError(null)} />
          <StatusAlert type="success" message={pwSuccess} onClose={() => setPwSuccess(null)} />
          <div>
            <label className="mb-1 block text-sm font-medium">Current Password</label>
            <Input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">New Password (min 8 chars)</label>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Confirm New Password</label>
            <Input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              minLength={8}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPwModalOpen(false)}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={pwLoading}>
              Update Password
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
