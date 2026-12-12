export const APP_TIMEZONE = "Asia/Kolkata";

/**
 * Returns YYYY-MM-DD in Asia/Kolkata timezone
 */
export function getISTDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/**
 * Converts a date input (YYYY-MM-DD or Date) to a UTC midnight Date object
 * suitable for @db.Date columns without timezone drift.
 */
export function toDbDate(input?: string | Date | null): Date {
  if (!input) {
    return new Date(`${getISTDateString()}T00:00:00.000Z`);
  }
  if (input instanceof Date) {
    const ist = getISTDateString(input);
    return new Date(`${ist}T00:00:00.000Z`);
  }
  const clean = input.trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return new Date(`${clean}T00:00:00.000Z`);
  }
  // Handle DD/MM/YYYY if passed
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(clean)) {
    const [dd, mm, yyyy] = clean.split("/");
    return new Date(`${yyyy}-${mm}-${dd}T00:00:00.000Z`);
  }
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) {
    return new Date(`${getISTDateString()}T00:00:00.000Z`);
  }
  return new Date(`${getISTDateString(parsed)}T00:00:00.000Z`);
}

export function getISTDayBounds(dateInput?: string | Date): { start: Date; end: Date } {
  const dateStr = dateInput ? getISTDateString(toDbDate(dateInput)) : getISTDateString();
  // IST is UTC+05:30
  const start = new Date(`${dateStr}T00:00:00.000+05:30`);
  const end = new Date(`${dateStr}T23:59:59.999+05:30`);
  return { start, end };
}

export function formatDateDDMMYYYY(input?: string | Date | null): string {
  if (!input) return "-";
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: APP_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

export function formatDateTimeIST(input?: string | Date | null): string {
  if (!input) return "-";
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: APP_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export function getISTYearMonth(date: Date = new Date()): { year: number; month: number } {
  const ist = getISTDateString(date);
  const [y, m] = ist.split("-").map(Number);
  return { year: y, month: m };
}

/**
 * Indian Financial Year: April (4) to March (3)
 */
export function getIndianFinancialYear(date: Date = new Date()): {
  label: string;
  shortLabel: string;
  startDate: Date;
  endDate: Date;
} {
  const { year, month } = getISTYearMonth(date);
  const fyStartYear = month >= 4 ? year : year - 1;
  const fyEndYear = fyStartYear + 1;
  return {
    label: `${fyStartYear}-${String(fyEndYear).slice(-2)}`,
    shortLabel: `${String(fyStartYear).slice(-2)}${String(fyEndYear).slice(-2)}`,
    startDate: new Date(`${fyStartYear}-04-01T00:00:00.000Z`),
    endDate: new Date(`${fyEndYear}-03-31T23:59:59.999Z`),
  };
}

export function getDateRangePreset(
  preset: "daily" | "weekly" | "monthly" | "yearly" | "custom",
  customStart?: string | null,
  customEnd?: string | null
): { startDate: Date; endDate: Date } {
  const todayStr = getISTDateString();
  const today = new Date(`${todayStr}T00:00:00.000Z`);

  if (preset === "custom" && customStart && customEnd) {
    return {
      startDate: toDbDate(customStart),
      endDate: new Date(`${getISTDateString(toDbDate(customEnd))}T23:59:59.999Z`),
    };
  }

  if (preset === "daily") {
    return {
      startDate: today,
      endDate: new Date(`${todayStr}T23:59:59.999Z`),
    };
  }

  if (preset === "weekly") {
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - 6);
    return {
      startDate: start,
      endDate: new Date(`${todayStr}T23:59:59.999Z`),
    };
  }

  if (preset === "yearly") {
    const fy = getIndianFinancialYear();
    return {
      startDate: fy.startDate,
      endDate: fy.endDate,
    };
  }

  // monthly (default)
  const [y, m] = todayStr.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0));
  const end = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
  return { startDate: start, endDate: end };
}
