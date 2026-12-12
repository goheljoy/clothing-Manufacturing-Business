export type PermissionKey =
  | "viewDashboard"
  | "manageEmployees"
  | "manageAttendance"
  | "managePayroll"
  | "manageInventory"
  | "allowNegativeStock"
  | "manageProduction"
  | "manageJobWork"
  | "manageExpenses"
  | "manageTransport"
  | "manageMachines"
  | "manageChallans"
  | "manageParties"
  | "manageSalesPurchases"
  | "viewAccounts"
  | "manageJournalEntries"
  | "reverseTransactions"
  | "viewReports"
  | "manageSettings"
  | "manageUsers"
  | "manageBackups";

export type UserPermissions = Record<PermissionKey, boolean>;

export const ALL_PERMISSION_KEYS: { key: PermissionKey; label: string; group: string }[] = [
  { key: "viewDashboard", label: "View Dashboard & KPIs", group: "General" },
  { key: "manageEmployees", label: "Add/Edit Employees", group: "HR & Payroll" },
  { key: "manageAttendance", label: "Mark Daily Attendance", group: "HR & Payroll" },
  { key: "managePayroll", label: "Calculate & Pay Salaries", group: "HR & Payroll" },
  { key: "manageInventory", label: "Manage Raw Materials & Stock", group: "Inventory & Production" },
  { key: "allowNegativeStock", label: "Allow Negative Stock Override", group: "Inventory & Production" },
  { key: "manageProduction", label: "Manage Production Batches & Costing", group: "Inventory & Production" },
  { key: "manageJobWork", label: "Manage Job Work & Contractors", group: "Inventory & Production" },
  { key: "manageExpenses", label: "Record Daily Expenses", group: "Operations" },
  { key: "manageTransport", label: "Manage Porter & Transportation", group: "Operations" },
  { key: "manageMachines", label: "Manage Machines & Maintenance", group: "Operations" },
  { key: "manageChallans", label: "Create, Finalize & Cancel Challans", group: "Operations" },
  { key: "manageParties", label: "Manage Customers, Suppliers & Parties", group: "Commercial" },
  { key: "manageSalesPurchases", label: "Manage Sales, Purchases & Payments", group: "Commercial" },
  { key: "viewAccounts", label: "View Ledgers, P&L & Balance Sheet", group: "Accounting" },
  { key: "manageJournalEntries", label: "Post Manual Journal / Contra Entries", group: "Accounting" },
  { key: "reverseTransactions", label: "Reverse Finalized Financial Entries", group: "Accounting" },
  { key: "viewReports", label: "View & Export Reports", group: "Reports" },
  { key: "manageSettings", label: "Configure Company Settings", group: "Administration" },
  { key: "manageUsers", label: "Manage Users, Permissions & Reset Passwords", group: "Administration" },
  { key: "manageBackups", label: "Create, Download & Restore DB Backups", group: "Administration" },
];

export const ADMIN_DEFAULT_PERMISSIONS: UserPermissions = ALL_PERMISSION_KEYS.reduce(
  (acc, item) => ({ ...acc, [item.key]: true }),
  {} as UserPermissions
);

export const STAFF_DEFAULT_PERMISSIONS: UserPermissions = {
  viewDashboard: true,
  manageEmployees: true,
  manageAttendance: true,
  managePayroll: false,
  manageInventory: true,
  allowNegativeStock: false,
  manageProduction: true,
  manageJobWork: true,
  manageExpenses: true,
  manageTransport: true,
  manageMachines: true,
  manageChallans: true,
  manageParties: true,
  manageSalesPurchases: true,
  viewAccounts: true,
  manageJournalEntries: false,
  reverseTransactions: false,
  viewReports: true,
  manageSettings: false,
  manageUsers: false,
  manageBackups: false,
};

export function normalizePermissions(
  role: "ADMIN" | "STAFF",
  raw?: unknown
): UserPermissions {
  if (role === "ADMIN") {
    return { ...ADMIN_DEFAULT_PERMISSIONS };
  }
  const base = { ...STAFF_DEFAULT_PERMISSIONS };
  if (raw && typeof raw === "object") {
    for (const { key } of ALL_PERMISSION_KEYS) {
      if (typeof (raw as Record<string, unknown>)[key] === "boolean") {
        base[key] = Boolean((raw as Record<string, unknown>)[key]);
      }
    }
  }
  return base;
}

export function hasPermission(
  user: { role: string; permissions: unknown },
  permission: PermissionKey
): boolean {
  if (user.role === "ADMIN") return true;
  const normalized = normalizePermissions("STAFF", user.permissions);
  return Boolean(normalized[permission]);
}
