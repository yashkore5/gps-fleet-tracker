import * as XLSX from "xlsx";

/**
 * Parses an Excel serial date/time or string date into a `YYYY-MM-DD` string and optional `HH:MM:SS` time.
 */
export function parseExcelOrStringDate(raw: unknown): {
  dateStr: string | null;
  timeStr: string | null;
  isoDate: Date | null;
} {
  if (raw === null || raw === undefined || raw === "") {
    return { dateStr: null, timeStr: null, isoDate: null };
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const istMs = raw.getTime() + 330 * 60 * 1000;
    const ist = new Date(istMs);
    const dateStr = ist.toISOString().slice(0, 10);
    const timeStr = ist.toISOString().slice(11, 19);
    return { dateStr, timeStr, isoDate: raw };
  }

  if (typeof raw === "number" && Number.isFinite(raw)) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (!parsed || !parsed.y || !parsed.m || !parsed.d) {
      return { dateStr: null, timeStr: null, isoDate: null };
    }
    const y = String(parsed.y).padStart(4, "0");
    const m = String(parsed.m).padStart(2, "0");
    const d = String(parsed.d).padStart(2, "0");
    const dateStr = `${y}-${m}-${d}`;
    const hasTime = parsed.H !== 0 || parsed.M !== 0 || parsed.S !== 0;
    const timeStr = hasTime
      ? `${String(parsed.H).padStart(2, "0")}:${String(parsed.M).padStart(2, "0")}:${String(Math.floor(parsed.S)).padStart(2, "0")}`
      : null;
    return { dateStr, timeStr, isoDate: null };
  }

  const str = String(raw).trim();
  if (!str) {
    return { dateStr: null, timeStr: null, isoDate: null };
  }

  // Pure numeric string from CSV or edited cell (only treat >= 10000 as Excel serial)
  if (/^\d+(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (num >= 10000) {
      return parseExcelOrStringDate(num);
    }
  }

  const ymdMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(str);
  if (ymdMatch) {
    const y = Number(ymdMatch[1]);
    const m = Number(ymdMatch[2]);
    const d = Number(ymdMatch[3]);
    const check = new Date(Date.UTC(y, m - 1, d));
    if (
      check.getUTCFullYear() === y &&
      check.getUTCMonth() === m - 1 &&
      check.getUTCDate() === d
    ) {
      return {
        dateStr: `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        timeStr: null,
        isoDate: null,
      };
    }
    return { dateStr: null, timeStr: null, isoDate: null };
  }

  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(str);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    const check = new Date(Date.UTC(y, m - 1, d));
    if (
      check.getUTCFullYear() === y &&
      check.getUTCMonth() === m - 1 &&
      check.getUTCDate() === d
    ) {
      return {
        dateStr: `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        timeStr: null,
        isoDate: null,
      };
    }
    return { dateStr: null, timeStr: null, isoDate: null };
  }

  const dt = new Date(str);
  if (!Number.isNaN(dt.getTime())) {
    return { dateStr: null, timeStr: null, isoDate: dt };
  }

  return { dateStr: null, timeStr: null, isoDate: null };
}

/**
 * Parses an Excel fractional time (`0.5` -> `12:00:00`) or `HH:MM[:SS]` string (supports 12h AM/PM too).
 */
export function parseExcelOrStringTime(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") {
    return null;
  }

  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw < 1) {
    const totalSeconds = Math.round(raw * 86_400);
    const h = Math.floor(totalSeconds / 3600) % 24;
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  const str = String(raw).trim();
  if (!str) return null;

  const match24 = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(str);
  if (match24) {
    const h = match24[1].padStart(2, "0");
    const m = match24[2].padStart(2, "0");
    const s = (match24[3] ?? "00").padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

  const match12 = /^(1[0-2]|0?[1-9]):([0-5]\d)(?::([0-5]\d))?\s*(AM|PM)$/i.exec(str);
  if (match12) {
    let h = Number(match12[1]);
    const meridiem = match12[4].toUpperCase();
    if (meridiem === "AM" && h === 12) h = 0;
    if (meridiem === "PM" && h < 12) h += 12;
    return `${String(h).padStart(2, "0")}:${match12[2].padStart(2, "0")}:${(match12[3] ?? "00").padStart(2, "0")}`;
  }

  return null;
}

/**
 * Resolves a date + optional time input into a UTC Date interpreted in IST (`+05:30`).
 */
export function resolveIstDateTime(
  rawDate: unknown,
  rawTime?: unknown,
  defaultTime: string = "12:00:00",
): Date | null {
  const parsedDate = parseExcelOrStringDate(rawDate);
  if (parsedDate.isoDate) {
    return parsedDate.isoDate;
  }
  if (!parsedDate.dateStr) {
    return null;
  }

  let timeStr = parsedDate.timeStr ?? defaultTime;
  if (rawTime !== undefined && rawTime !== null && String(rawTime).trim() !== "") {
    const parsedTime = parseExcelOrStringTime(rawTime);
    if (!parsedTime) {
      return null;
    }
    timeStr = parsedTime;
  }

  const dt = new Date(`${parsedDate.dateStr}T${timeStr}+05:30`);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function parseSpreadsheetBuffer(
  fileBase64: string,
): Array<Record<string, unknown>> {
  const cleanBase64 = fileBase64.includes(",")
    ? fileBase64.slice(fileBase64.indexOf(",") + 1)
    : fileBase64;
  const buffer = Buffer.from(cleanBase64, "base64");
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return [];
  }
  const sheet = workbook.Sheets[firstSheetName];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
    raw: true,
  });
}

export function buildSpreadsheetBuffer(
  rows: Array<Record<string, string | number>>,
  format: "xlsx" | "csv",
  sheetName: string,
): Buffer {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  return XLSX.write(workbook, {
    type: "buffer",
    bookType: format,
  }) as Buffer;
}

export function normalizeRowKeys(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const normalized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const cleanKey = key.trim().toLowerCase().replace(/[\s_-]+/g, "");
    normalized[cleanKey] = value;
  }
  return normalized;
}

export function pickOptionalNumber(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === "") return undefined;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : Number.NaN;
  }
  const cleaned = String(raw).trim().replace(/,/g, "");
  if (!cleaned) return undefined;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : Number.NaN;
}

export function pickString(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw).trim();
}
