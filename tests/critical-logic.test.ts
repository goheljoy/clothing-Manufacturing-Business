import { describe, expect, it } from "vitest";
import { computeAccountBalance } from "../src/lib/accounting";
import { hashPassword, verifyPassword } from "../src/lib/auth";
import { formatDateDDMMYYYY, getIndianFinancialYear, toDbDate } from "../src/lib/date";
import { add, div, formatINR, isBalanced, mul, round2, sub } from "../src/lib/decimal";
import { hasPermission, normalizePermissions } from "../src/lib/permissions";

describe("Decimal Monetary Arithmetic & Indian Formatting", () => {
  it("avoids floating point drift on 0.1 + 0.2 and GST math", () => {
    expect(add("0.1", "0.2").toFixed(2)).toBe("0.30");
    const qty = 15;
    const rate = 245.35;
    const taxable = round2(mul(qty, rate));
    const gst = round2(mul(taxable, div(5, 100)));
    const total = round2(add(taxable, gst));
    expect(taxable.toFixed(2)).toBe("3680.25");
    expect(gst.toFixed(2)).toBe("184.01");
    expect(total.toFixed(2)).toBe("3864.26");
  });

  it("formats Indian currency with lakhs and crores", () => {
    expect(formatINR(125450.5)).toBe("₹1,25,450.50");
    expect(formatINR(0)).toBe("₹0.00");
  });

  it("validates balanced double-entry debits and credits", () => {
    expect(isBalanced([1000.5, 250.25], [1250.75])).toBe(true);
    expect(isBalanced([1000], [999.99])).toBe(false);
    expect(isBalanced([0], [0])).toBe(false);
  });
});

describe("Double-Entry Account Balance Computation", () => {
  it("computes DEBIT-normal asset account correctly", () => {
    const res = computeAccountBalance(
      { type: "ASSET", openingBalance: 100000, openingBalanceType: "DEBIT" },
      25000,
      15000,
      true
    );
    expect(res.side).toBe("DEBIT");
    expect(res.netBalance.toFixed(2)).toBe("110000.00");
  });

  it("computes CREDIT-normal liability/income account correctly", () => {
    const res = computeAccountBalance(
      { type: "LIABILITY", openingBalance: 50000, openingBalanceType: "CREDIT" },
      12000,
      30000,
      true
    );
    expect(res.side).toBe("CREDIT");
    expect(res.netBalance.toFixed(2)).toBe("68000.00");
  });
});

describe("Authentication & Role Permissions", () => {
  it("hashes and verifies passwords with scrypt timingSafeEqual", () => {
    const hash = hashPassword("Vastra@2026!");
    expect(hash.startsWith("scrypt:")).toBe(true);
    expect(verifyPassword("Vastra@2026!", hash)).toBe(true);
    expect(verifyPassword("WrongPassword", hash)).toBe(false);
  });

  it("grants all permissions to ADMIN and respects STAFF permissions", () => {
    const admin = { role: "ADMIN" as const, permissions: {} };
    expect(hasPermission(admin, "manageBackups")).toBe(true);
    expect(hasPermission(admin, "manageUsers")).toBe(true);
    expect(hasPermission(admin, "allowNegativeStock")).toBe(true);

    const staffPerms = normalizePermissions("STAFF", {
      managePayroll: false,
      manageExpenses: true,
    });
    const staff = { role: "STAFF" as const, permissions: staffPerms };
    expect(hasPermission(staff, "manageExpenses")).toBe(true);
    expect(hasPermission(staff, "managePayroll")).toBe(false);
    expect(hasPermission(staff, "manageBackups")).toBe(false);
  });
});

describe("Indian Financial Year & IST Date Formatting", () => {
  it("formats dates in DD/MM/YYYY", () => {
    const d = toDbDate("2026-12-11");
    expect(formatDateDDMMYYYY(d)).toBe("11/12/2026");
  });

  it("computes April-to-March Indian financial year accurately", () => {
    const dec2026 = getIndianFinancialYear(new Date("2026-12-11T10:00:00Z"));
    expect(dec2026.label).toBe("2026-27");
    expect(dec2026.shortLabel).toBe("2627");

    const feb2027 = getIndianFinancialYear(new Date("2027-02-15T10:00:00Z"));
    expect(feb2027.label).toBe("2026-27");
  });
});
