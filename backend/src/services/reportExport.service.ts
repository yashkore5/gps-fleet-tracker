import ExcelJS from "exceljs";
import {
  IST_TIMEZONE,
  type HistoryStop,
  type HistoryTrip,
  type MultiPeriodAnalyticsResult,
  type MultiPeriodVehicleReport,
  type PeriodDailyRow,
  type PeriodMonthlyRow,
  type PeriodVehicleSummaryTotals,
} from "./history.service";

export type ExportFormat = "xlsx" | "csv";
export type ExportTimeFormat = "12h" | "24h";

export interface ReportExportOptions {
  format?: ExportFormat;
  timeFormat?: ExportTimeFormat;
  hideEmptyPeriods?: boolean;
  perVehicleSheets?: boolean;
  generatedAt?: Date;
}

export interface GeneratedReportExport {
  filename: string;
  contentType: string;
  buffer: Buffer;
}

const IST_OFFSET_MS = 330 * 60 * 1000;
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const MODE_LABELS: Record<MultiPeriodAnalyticsResult["mode"], string> = {
  daily: "Daily",
  range: "Range",
  monthly: "Monthly",
  yearly: "Yearly",
};

const CURRENCY_FMT = '"₹"#,##0.00';
const DECIMAL_FMT = "#,##0.00";
const INTEGER_FMT = "#,##0";

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function formatReadableIstDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = MONTH_SHORT[monthIdx];
  if (!monthName) return dateStr;
  return `${String(day).padStart(2, "0")} ${monthName} ${year}`;
}

export function formatReadableIstMonth(monthStr: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(monthStr.trim());
  if (!match) return monthStr;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const monthName = MONTH_SHORT[monthIdx];
  if (!monthName) return monthStr;
  return `${monthName} ${year}`;
}

export function formatIstTimestamp(
  value: Date | string | null | undefined,
  timeFormat: ExportTimeFormat = "12h",
): string {
  if (!value) return "--";
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return "--";

  const shifted = new Date(dt.getTime() + IST_OFFSET_MS);
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  const month = MONTH_SHORT[shifted.getUTCMonth()] ?? "Jan";
  const year = shifted.getUTCFullYear();
  const hours24 = shifted.getUTCHours();
  const minutes = String(shifted.getUTCMinutes()).padStart(2, "0");
  const seconds = String(shifted.getUTCSeconds()).padStart(2, "0");

  if (timeFormat === "24h") {
    return `${day} ${month} ${year}, ${String(hours24).padStart(2, "0")}:${minutes}:${seconds}`;
  }

  const meridiem = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${day} ${month} ${year}, ${String(hours12).padStart(2, "0")}:${minutes}:${seconds} ${meridiem}`;
}

export function formatDuration(totalSeconds: number): string {
  const rounded = Math.max(0, Math.round(totalSeconds));
  if (rounded < 60) return `${rounded}s`;
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  if (hours === 0) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  const parts = [`${hours}h`];
  if (minutes > 0 || seconds > 0) parts.push(`${minutes}m`);
  if (seconds > 0) parts.push(`${seconds}s`);
  return parts.join(" ");
}

export function isNonEmptyDailyRow(row: PeriodDailyRow): boolean {
  return (
    row.distanceKm > 0 ||
    row.trips > 0 ||
    row.stops > 0 ||
    row.movingDurationSec > 0 ||
    row.fuelLiters > 0 ||
    row.fuelCost > 0 ||
    row.maintenanceCost > 0 ||
    row.maintenanceCount > 0
  );
}

export function isNonEmptyMonthlyRow(row: PeriodMonthlyRow): boolean {
  return (
    row.distanceKm > 0 ||
    row.activeDays > 0 ||
    row.trips > 0 ||
    row.stops > 0 ||
    row.movingDurationSec > 0 ||
    row.fuelLiters > 0 ||
    row.fuelCost > 0 ||
    row.maintenanceCost > 0 ||
    row.maintenanceCount > 0
  );
}

function getVehicleCostMetrics(totals: PeriodVehicleSummaryTotals): {
  fuelLiters: number;
  fuelCostInr: number;
  maintenanceCostInr: number;
  totalCostInr: number;
  costPerKmInr: number | null;
} {
  const fuelLiters = roundTo(totals.fuelLiters, 2);
  const fuelCostInr = roundTo(totals.fuelCost, 2);
  const maintenanceCostInr = roundTo(totals.maintenanceCost, 2);
  const totalCostInr = roundTo(
    totals.totalCost ?? fuelCostInr + maintenanceCostInr,
    2,
  );
  const costPerKmInr =
    totals.costPerKm !== undefined
      ? totals.costPerKm
      : totals.distanceKm > 0
        ? roundTo(totalCostInr / totals.distanceKm, 2)
        : null;
  return {
    fuelLiters,
    fuelCostInr,
    maintenanceCostInr,
    totalCostInr,
    costPerKmInr,
  };
}

function getReadablePeriodLabel(report: MultiPeriodAnalyticsResult): string {
  if (report.mode === "daily") {
    return formatReadableIstDate(report.fromDate);
  }
  if (report.mode === "range") {
    return `${formatReadableIstDate(report.fromDate)} – ${formatReadableIstDate(report.toDate)}`;
  }
  if (report.mode === "monthly") {
    return `${formatReadableIstMonth(report.fromDate.slice(0, 7))} – ${formatReadableIstMonth(report.toDate.slice(0, 7))}`;
  }
  const yr = report.year ?? report.fromDate.slice(0, 4);
  return `Year ${yr} (Jan – Dec ${yr})`;
}

function buildExportFilename(
  report: MultiPeriodAnalyticsResult,
  format: ExportFormat,
): string {
  if (report.mode === "daily") {
    return `fleet-daily-report-${report.fromDate}.${format}`;
  }
  if (report.mode === "range") {
    return `fleet-range-report-${report.fromDate}-to-${report.toDate}.${format}`;
  }
  if (report.mode === "monthly") {
    return `fleet-monthly-report-${report.fromDate.slice(0, 7)}-to-${report.toDate.slice(0, 7)}.${format}`;
  }
  const yr = report.year ?? report.fromDate.slice(0, 4);
  return `fleet-yearly-report-${yr}.${format}`;
}

function formatVehicleBanner(v: MultiPeriodVehicleReport): string {
  const controller = v.deviceName ?? v.deviceId ?? "Unassigned";
  return `${v.vehicleNumber} — ${v.vehicleName} (${controller})`;
}

function formatStopLocationLabel(stop: HistoryStop): string {
  const coords = `${stop.latitude.toFixed(5)}, ${stop.longitude.toFixed(5)}`;
  return stop.zoneName ? `${stop.zoneName} (${coords})` : coords;
}

interface BreakdownRowData {
  vehicleNumber: string;
  vehicleName: string;
  periodLabel: string;
  distanceKm: number;
  activeDays: number;
  trips: number;
  stops: number;
  movingDurationSec: number;
  stoppedDurationSec: number;
  avgSpeedKmh: number | null;
  maxSpeedKmh: number | null;
  fuelLiters: number;
  fuelCostInr: number;
  avgKmPerLiter: number | null;
  maintenanceCostInr: number;
  totalCostInr: number;
  costPerKmInr: number | null;
}

function getVehicleBreakdownRows(
  report: MultiPeriodAnalyticsResult,
  v: MultiPeriodVehicleReport,
  hideEmptyPeriods: boolean,
): BreakdownRowData[] {
  if (report.mode === "daily") {
    const c = getVehicleCostMetrics(v.totals);
    return [
      {
        vehicleNumber: v.vehicleNumber,
        vehicleName: v.vehicleName,
        periodLabel: formatReadableIstDate(report.fromDate),
        distanceKm: roundTo(v.totals.distanceKm, 2),
        activeDays: v.totals.activeDays,
        trips: v.totals.trips,
        stops: v.totals.stops,
        movingDurationSec: v.totals.movingDurationSec,
        stoppedDurationSec: v.totals.stoppedDurationSec,
        avgSpeedKmh: roundTo(v.totals.avgMovingSpeedKmh, 2),
        maxSpeedKmh: roundTo(v.totals.maxSpeedKmh, 2),
        fuelLiters: c.fuelLiters,
        fuelCostInr: c.fuelCostInr,
        avgKmPerLiter: v.totals.avgKmPerLiter,
        maintenanceCostInr: c.maintenanceCostInr,
        totalCostInr: c.totalCostInr,
        costPerKmInr: c.costPerKmInr,
      },
    ];
  }

  if (report.mode === "range") {
    const rows = (v.dailyRows ?? []).filter(
      (r) => !hideEmptyPeriods || isNonEmptyDailyRow(r),
    );
    return rows.map((r) => {
      const totalCostInr = roundTo(r.fuelCost + r.maintenanceCost, 2);
      return {
        vehicleNumber: v.vehicleNumber,
        vehicleName: v.vehicleName,
        periodLabel: formatReadableIstDate(r.date),
        distanceKm: roundTo(r.distanceKm, 2),
        activeDays: r.distanceKm > 0 || r.trips > 0 ? 1 : 0,
        trips: r.trips,
        stops: r.stops,
        movingDurationSec: r.movingDurationSec,
        stoppedDurationSec: r.stoppedDurationSec,
        avgSpeedKmh: roundTo(r.avgMovingSpeedKmh, 2),
        maxSpeedKmh: roundTo(r.maxSpeedKmh, 2),
        fuelLiters: roundTo(r.fuelLiters, 2),
        fuelCostInr: roundTo(r.fuelCost, 2),
        avgKmPerLiter:
          r.fuelLiters > 0 && r.distanceKm > 0
            ? roundTo(r.distanceKm / r.fuelLiters, 2)
            : null,
        maintenanceCostInr: roundTo(r.maintenanceCost, 2),
        totalCostInr,
        costPerKmInr:
          r.distanceKm > 0 ? roundTo(totalCostInr / r.distanceKm, 2) : null,
      };
    });
  }

  if (report.mode === "monthly") {
    const rows = (v.monthlyRows ?? []).filter(
      (r) => !hideEmptyPeriods || isNonEmptyMonthlyRow(r),
    );
    return rows.map((r) => {
      const totalCostInr = roundTo(r.fuelCost + r.maintenanceCost, 2);
      return {
        vehicleNumber: v.vehicleNumber,
        vehicleName: v.vehicleName,
        periodLabel: formatReadableIstMonth(r.month),
        distanceKm: roundTo(r.distanceKm, 2),
        activeDays: r.activeDays,
        trips: r.trips,
        stops: r.stops,
        movingDurationSec: r.movingDurationSec,
        stoppedDurationSec: r.stoppedDurationSec,
        avgSpeedKmh: roundTo(r.avgMovingSpeedKmh, 2),
        maxSpeedKmh: roundTo(r.maxSpeedKmh, 2),
        fuelLiters: roundTo(r.fuelLiters, 2),
        fuelCostInr: roundTo(r.fuelCost, 2),
        avgKmPerLiter: r.avgKmPerLiter,
        maintenanceCostInr: roundTo(r.maintenanceCost, 2),
        totalCostInr,
        costPerKmInr:
          r.distanceKm > 0 ? roundTo(totalCostInr / r.distanceKm, 2) : null,
      };
    });
  }

  const c = getVehicleCostMetrics(v.totals);
  const yr = report.year ?? report.fromDate.slice(0, 4);
  return [
    {
      vehicleNumber: v.vehicleNumber,
      vehicleName: v.vehicleName,
      periodLabel: yr,
      distanceKm: roundTo(v.totals.distanceKm, 2),
      activeDays: v.totals.activeDays,
      trips: v.totals.trips,
      stops: v.totals.stops,
      movingDurationSec: v.totals.movingDurationSec,
      stoppedDurationSec: v.totals.stoppedDurationSec,
      avgSpeedKmh: roundTo(v.totals.avgMovingSpeedKmh, 2),
      maxSpeedKmh: roundTo(v.totals.maxSpeedKmh, 2),
      fuelLiters: c.fuelLiters,
      fuelCostInr: c.fuelCostInr,
      avgKmPerLiter: v.totals.avgKmPerLiter,
      maintenanceCostInr: c.maintenanceCostInr,
      totalCostInr: c.totalCostInr,
      costPerKmInr: c.costPerKmInr,
    },
  ];
}

function getVehicleSubtotalRow(
  v: MultiPeriodVehicleReport,
  isCsv = false,
): BreakdownRowData {
  const c = getVehicleCostMetrics(v.totals);
  return {
    vehicleNumber: isCsv
      ? `Subtotal - ${v.vehicleNumber}`
      : `Subtotal — ${v.vehicleNumber}`,
    vehicleName: v.vehicleName,
    periodLabel: "All Periods",
    distanceKm: roundTo(v.totals.distanceKm, 2),
    activeDays: v.totals.activeDays,
    trips: v.totals.trips,
    stops: v.totals.stops,
    movingDurationSec: v.totals.movingDurationSec,
    stoppedDurationSec: v.totals.stoppedDurationSec,
    avgSpeedKmh: roundTo(v.totals.avgMovingSpeedKmh, 2),
    maxSpeedKmh: roundTo(v.totals.maxSpeedKmh, 2),
    fuelLiters: c.fuelLiters,
    fuelCostInr: c.fuelCostInr,
    avgKmPerLiter: v.totals.avgKmPerLiter,
    maintenanceCostInr: c.maintenanceCostInr,
    totalCostInr: c.totalCostInr,
    costPerKmInr: c.costPerKmInr,
  };
}

function getFleetGrandTotalBreakdownRow(
  report: MultiPeriodAnalyticsResult,
  periodLabel: string,
): BreakdownRowData {
  const fs = report.fleetSummary;
  const fleetTotalSpend = roundTo(
    fs.totalCost ?? fs.totalFuelCost + fs.totalMaintenanceCost,
    2,
  );
  const fleetCostPerKm =
    fs.costPerKm !== undefined
      ? fs.costPerKm
      : fs.totalDistanceKm > 0
        ? roundTo(fleetTotalSpend / fs.totalDistanceKm, 2)
        : null;
  const totalActiveDays = report.vehicles.reduce(
    (sum, v) => sum + v.totals.activeDays,
    0,
  );
  const fleetMaxSpeed = report.vehicles.reduce(
    (max, v) => Math.max(max, v.totals.maxSpeedKmh),
    0,
  );

  return {
    vehicleNumber: "FLEET GRAND TOTAL",
    vehicleName: `${fs.totalVehicles} Vehicles (${fs.vehiclesWithActivity} Active)`,
    periodLabel,
    distanceKm: roundTo(fs.totalDistanceKm, 2),
    activeDays: totalActiveDays,
    trips: fs.totalTrips,
    stops: fs.totalStops,
    movingDurationSec: fs.totalMovingDurationSec,
    stoppedDurationSec: fs.totalStoppedDurationSec,
    avgSpeedKmh: null,
    maxSpeedKmh: roundTo(fleetMaxSpeed, 2),
    fuelLiters: roundTo(fs.totalFuelLiters, 2),
    fuelCostInr: roundTo(fs.totalFuelCost, 2),
    avgKmPerLiter: fs.avgKmPerLiter,
    maintenanceCostInr: roundTo(fs.totalMaintenanceCost, 2),
    totalCostInr: fleetTotalSpend,
    costPerKmInr: fleetCostPerKm,
  };
}

// ---------- Excel Workbook Builder ----------

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

const TOTAL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FF475569" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "double", color: { argb: "FF0F172A" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

function styleTitleBanner(
  ws: ExcelJS.Worksheet,
  rowNum: number,
  colCount: number,
  text: string,
): void {
  ws.mergeCells(rowNum, 1, rowNum, colCount);
  const row = ws.getRow(rowNum);
  row.height = 28;
  const cell = row.getCell(1);
  cell.value = text;
  cell.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  cell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0F172A" },
  };
  cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
}

function styleVehicleBannerRow(
  ws: ExcelJS.Worksheet,
  rowNum: number,
  colCount: number,
  text: string,
): void {
  ws.mergeCells(rowNum, 1, rowNum, colCount);
  const row = ws.getRow(rowNum);
  row.height = 22;
  const cell = row.getCell(1);
  cell.value = text;
  cell.font = { bold: true, size: 10.5, color: { argb: "FF1E3A8A" } };
  cell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFDBEAFE" },
  };
  cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  for (let c = 1; c <= colCount; c++) {
    row.getCell(c).border = THIN_BORDER;
  }
}

function styleHeaderRow(row: ExcelJS.Row, colCount: number): void {
  row.height = 21;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFE2E8F0" },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: c === 1 ? "left" : "right",
    };
    cell.border = THIN_BORDER;
  }
}

function styleSubSectionHeaderRow(
  ws: ExcelJS.Worksheet,
  rowNum: number,
  colCount: number,
  text: string,
): void {
  ws.mergeCells(rowNum, 1, rowNum, colCount);
  const row = ws.getRow(rowNum);
  row.height = 19;
  const cell = row.getCell(1);
  cell.value = text;
  cell.font = { bold: true, size: 10, color: { argb: "FF1E293B" } };
  cell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFF1F5F9" },
  };
  cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  for (let c = 1; c <= colCount; c++) {
    row.getCell(c).border = THIN_BORDER;
  }
}

const BREAKDOWN_HEADERS = [
  "Vehicle #",
  "Vehicle Name",
  "Period (IST)",
  "Distance (km)",
  "Active Days",
  "Trips",
  "Stops",
  "Drive Time",
  "Stop Time",
  "Avg Speed (km/h)",
  "Max Speed (km/h)",
  "Fuel (L)",
  "Fuel Cost (₹)",
  "Avg km/L",
  "Maint Cost (₹)",
  "Total Spend (₹)",
  "Cost/km (₹)",
] as const;

function styleBreakdownHeaderRow(row: ExcelJS.Row): void {
  styleHeaderRow(row, BREAKDOWN_HEADERS.length);
  for (const col of [1, 2, 3, 8, 9]) {
    row.getCell(col).alignment = { vertical: "middle", horizontal: "left" };
  }
}

function writeBreakdownDataRow(
  row: ExcelJS.Row,
  data: BreakdownRowData,
  options: { isSubtotal?: boolean; isGrandTotal?: boolean; zebra?: boolean } = {},
): void {
  row.values = [
    data.vehicleNumber,
    data.vehicleName,
    data.periodLabel,
    data.distanceKm,
    data.activeDays,
    data.trips,
    data.stops,
    formatDuration(data.movingDurationSec),
    formatDuration(data.stoppedDurationSec),
    data.avgSpeedKmh !== null ? data.avgSpeedKmh : "--",
    data.maxSpeedKmh !== null ? data.maxSpeedKmh : "--",
    data.fuelLiters,
    data.fuelCostInr,
    data.avgKmPerLiter !== null ? data.avgKmPerLiter : "--",
    data.maintenanceCostInr,
    data.totalCostInr,
    data.costPerKmInr !== null ? data.costPerKmInr : "--",
  ];
  row.height = options.isGrandTotal ? 21 : 19;

  const isTotal = Boolean(options.isSubtotal || options.isGrandTotal);
  const numFormats: Record<number, string> = {
    4: DECIMAL_FMT,
    5: INTEGER_FMT,
    6: INTEGER_FMT,
    7: INTEGER_FMT,
    12: DECIMAL_FMT,
    13: CURRENCY_FMT,
    15: CURRENCY_FMT,
    16: CURRENCY_FMT,
  };

  for (let c = 1; c <= BREAKDOWN_HEADERS.length; c++) {
    const cell = row.getCell(c);
    cell.border = isTotal ? TOTAL_BORDER : THIN_BORDER;
    cell.font = {
      bold: isTotal,
      size: 10,
      color: { argb: "FF0F172A" },
    };
    if (options.isGrandTotal) {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE0F2FE" },
      };
    } else if (options.isSubtotal) {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFF1F5F9" },
      };
    } else if (options.zebra) {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFF8FAFC" },
      };
    }
    if (numFormats[c]) {
      cell.numFmt = numFormats[c];
    }
    if (c === 10 && data.avgSpeedKmh !== null) cell.numFmt = DECIMAL_FMT;
    if (c === 11 && data.maxSpeedKmh !== null) cell.numFmt = DECIMAL_FMT;
    if (c === 14 && data.avgKmPerLiter !== null) cell.numFmt = DECIMAL_FMT;
    if (c === 17 && data.costPerKmInr !== null) cell.numFmt = CURRENCY_FMT;
    cell.alignment = {
      vertical: "middle",
      horizontal: c <= 3 || c === 8 || c === 9 ? "left" : "right",
    };
  }
}

function writeTripsAndStopsBlock(
  ws: ExcelJS.Worksheet,
  vehicle: MultiPeriodVehicleReport,
  trips: HistoryTrip[],
  stops: HistoryStop[],
  timeFormat: ExportTimeFormat,
): void {
  if (trips.length === 0 && stops.length === 0) {
    const noteRow = ws.addRow([
      vehicle.vehicleNumber,
      vehicle.vehicleName,
      "No trips or qualifying stops recorded",
    ]);
    ws.mergeCells(noteRow.number, 3, noteRow.number, 11);
    for (let c = 1; c <= 11; c++) {
      noteRow.getCell(c).border = THIN_BORDER;
      noteRow.getCell(c).font = {
        italic: c >= 3,
        size: 10,
        color: { argb: c >= 3 ? "FF64748B" : "FF0F172A" },
      };
    }
    return;
  }

  if (trips.length > 0) {
    const secRow = ws.addRow([]);
    styleSubSectionHeaderRow(
      ws,
      secRow.number,
      11,
      `Trips — ${vehicle.vehicleNumber} (${vehicle.vehicleName})`,
    );

    const th = ws.addRow([
      "Vehicle #",
      "Vehicle Name",
      "Trip #",
      "Start (IST)",
      "End (IST)",
      "Distance (km)",
      "Avg Speed (km/h)",
      "Max Speed (km/h)",
      "Moving Duration",
      "Stopped Duration",
      "In-Trip Stops",
    ]);
    styleHeaderRow(th, 11);
    for (const col of [1, 2, 3, 4, 5, 9, 10]) {
      th.getCell(col).alignment = { vertical: "middle", horizontal: "left" };
    }

    trips.forEach((t, idx) => {
      const r = ws.addRow([
        vehicle.vehicleNumber,
        vehicle.vehicleName,
        `Trip #${t.tripNumber}`,
        formatIstTimestamp(t.startTime, timeFormat),
        formatIstTimestamp(t.endTime, timeFormat),
        roundTo(t.distanceKm, 2),
        roundTo(t.avgSpeedKmh, 1),
        roundTo(t.maxSpeedKmh, 1),
        formatDuration(t.movingDurationSec),
        formatDuration(t.stoppedDurationSec),
        t.stops.length,
      ]);
      r.height = 19;
      for (let c = 1; c <= 11; c++) {
        const cell = r.getCell(c);
        cell.border = THIN_BORDER;
        cell.font = { size: 10 };
        if (idx % 2 === 1) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF8FAFC" },
          };
        }
        if (c === 6 || c === 7 || c === 8) cell.numFmt = DECIMAL_FMT;
        if (c === 11) cell.numFmt = INTEGER_FMT;
        cell.alignment = {
          vertical: "middle",
          horizontal: c <= 5 || c === 9 || c === 10 ? "left" : "right",
        };
      }
    });
  }

  if (stops.length > 0) {
    const secRow = ws.addRow([]);
    styleSubSectionHeaderRow(
      ws,
      secRow.number,
      9,
      `Stops — ${vehicle.vehicleNumber} (${vehicle.vehicleName})`,
    );

    const sh = ws.addRow([
      "Vehicle #",
      "Vehicle Name",
      "Stop #",
      "Geofence Zone / Location",
      "Arrival (IST)",
      "Departure (IST)",
      "Halt Duration",
      "Latitude",
      "Longitude",
    ]);
    styleHeaderRow(sh, 9);
    for (const col of [1, 2, 3, 4, 5, 6, 7]) {
      sh.getCell(col).alignment = { vertical: "middle", horizontal: "left" };
    }

    stops.forEach((s, idx) => {
      const r = ws.addRow([
        vehicle.vehicleNumber,
        vehicle.vehicleName,
        `P${idx + 1}`,
        formatStopLocationLabel(s),
        formatIstTimestamp(s.startTime, timeFormat),
        formatIstTimestamp(s.endTime, timeFormat),
        formatDuration(s.durationSec),
        roundTo(s.latitude, 5),
        roundTo(s.longitude, 5),
      ]);
      r.height = 19;
      for (let c = 1; c <= 9; c++) {
        const cell = r.getCell(c);
        cell.border = THIN_BORDER;
        cell.font = { size: 10 };
        if (idx % 2 === 1) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF8FAFC" },
          };
        }
        if (c === 8 || c === 9) cell.numFmt = "0.00000";
        cell.alignment = {
          vertical: "middle",
          horizontal: c <= 7 ? "left" : "right",
        };
      }
    });
  }
}

function autoFitColumns(ws: ExcelJS.Worksheet, maxCol: number): void {
  const widths: number[] = Array(maxCol).fill(10);
  ws.eachRow((row) => {
    for (let c = 1; c <= maxCol; c++) {
      const cell = row.getCell(c);
      if (cell.isMerged && cell.master !== cell) continue;
      if (cell.isMerged && cell.master === cell) {
        // Skip wide merged banners when calculating column width.
        continue;
      }
      const raw = cell.value;
      if (raw === null || raw === undefined) continue;
      const text =
        typeof raw === "number"
          ? raw.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + "₹ "
          : String(raw);
      widths[c - 1] = Math.max(widths[c - 1], text.length + 3);
    }
  });
  for (let c = 1; c <= maxCol; c++) {
    ws.getColumn(c).width = Math.min(Math.max(widths[c - 1], 11), 38);
  }
}

function makeUniqueSheetName(raw: string, used: Set<string>): string {
  const sanitized =
    raw.replace(/[*?:/\\[\]]/g, "_").trim().slice(0, 31) || "Vehicle";
  if (!used.has(sanitized)) {
    used.add(sanitized);
    return sanitized;
  }
  for (let i = 2; i < 1000; i++) {
    const suffix = `_${i}`;
    const candidate = `${sanitized.slice(0, 31 - suffix.length)}${suffix}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  return `Vehicle_${used.size + 1}`;
}

async function buildExcelWorkbookBuffer(
  report: MultiPeriodAnalyticsResult,
  options: Required<ReportExportOptions>,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "GPS Fleet Tracker";
  workbook.created = options.generatedAt;

  const modeLabel = MODE_LABELS[report.mode];
  const periodLabel = getReadablePeriodLabel(report);
  const generatedIst = formatIstTimestamp(options.generatedAt, options.timeFormat);
  const usedSheetNames = new Set<string>([
    "Executive Summary",
    "Vehicle Breakdown",
    ...(report.mode === "range" || report.mode === "monthly"
      ? ["Distance Comparison"]
      : []),
    ...(report.mode === "daily" ? ["Trips & Stops"] : []),
  ]);

  // -------- Sheet 1: Executive Summary --------
  const execSheet = workbook.addWorksheet("Executive Summary");
  const execColCount = 13;
  styleTitleBanner(
    execSheet,
    1,
    execColCount,
    `GPS Fleet Analytics Report — ${modeLabel}`,
  );

  const metaRows: Array<[string, string, string, string]> = [
    [
      "Report Period",
      periodLabel,
      "Timezone",
      `${IST_TIMEZONE} (IST)`,
    ],
    [
      "Generated On",
      generatedIst,
      "Vehicles Included",
      `${report.fleetSummary.totalVehicles} (${report.fleetSummary.vehiclesWithActivity} active)`,
    ],
    [
      "Empty Periods",
      options.hideEmptyPeriods ? "Hidden" : "Included",
      "Time Format",
      options.timeFormat.toUpperCase(),
    ],
  ];

  metaRows.forEach((m) => {
    const row = execSheet.addRow([m[0], m[1], m[2], m[3]]);
    row.height = 19;
    execSheet.mergeCells(row.number, 4, row.number, 5);
    for (const labelCol of [1, 3]) {
      const c = row.getCell(labelCol);
      c.font = { bold: true, size: 10, color: { argb: "FF334155" } };
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFF1F5F9" },
      };
      c.border = THIN_BORDER;
    }
    for (const valCol of [2, 4, 5]) {
      const c = row.getCell(valCol);
      c.font = { size: 10, color: { argb: "FF0F172A" } };
      c.border = THIN_BORDER;
    }
  });

  execSheet.addRow([]);

  // Fleet KPI Totals block
  const kpiBanner = execSheet.addRow(["Fleet KPI Totals"]);
  execSheet.mergeCells(kpiBanner.number, 1, kpiBanner.number, execColCount);
  kpiBanner.height = 20;
  kpiBanner.getCell(1).font = { bold: true, size: 10.5, color: { argb: "FFFFFFFF" } };
  kpiBanner.getCell(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E3A8A" },
  };
  kpiBanner.getCell(1).alignment = { vertical: "middle", indent: 1 };

  const fs = report.fleetSummary;
  const fleetTotalSpend = roundTo(
    fs.totalCost ?? fs.totalFuelCost + fs.totalMaintenanceCost,
    2,
  );
  const fleetCostPerKm =
    fs.costPerKm !== undefined
      ? fs.costPerKm
      : fs.totalDistanceKm > 0
        ? roundTo(fleetTotalSpend / fs.totalDistanceKm, 2)
        : null;

  const kpiHeaders = execSheet.addRow([
    "Total Distance (km)",
    "Total Trips",
    "Total Stops",
    "Drive Time",
    "Stop Time",
    "Active Vehicles",
    "Fuel Used (L)",
    "Fuel Spend (₹)",
    "Fleet Avg km/L",
    "Maint Spend (₹)",
    "Total Spend (₹)",
    "Fleet Cost/km (₹)",
  ]);
  styleHeaderRow(kpiHeaders, 12);

  const kpiVals = execSheet.addRow([
    roundTo(fs.totalDistanceKm, 2),
    fs.totalTrips,
    fs.totalStops,
    formatDuration(fs.totalMovingDurationSec),
    formatDuration(fs.totalStoppedDurationSec),
    `${fs.vehiclesWithActivity}/${fs.totalVehicles}`,
    roundTo(fs.totalFuelLiters, 2),
    roundTo(fs.totalFuelCost, 2),
    fs.avgKmPerLiter !== null ? fs.avgKmPerLiter : "--",
    roundTo(fs.totalMaintenanceCost, 2),
    fleetTotalSpend,
    fleetCostPerKm !== null ? fleetCostPerKm : "--",
  ]);
  kpiVals.height = 22;
  for (let c = 1; c <= 12; c++) {
    const cell = kpiVals.getCell(c);
    cell.font = { bold: true, size: 10.5, color: { argb: "FF0F172A" } };
    cell.border = THIN_BORDER;
    cell.alignment = {
      vertical: "middle",
      horizontal: c === 4 || c === 5 || c === 6 ? "center" : "right",
    };
  }
  kpiVals.getCell(1).numFmt = DECIMAL_FMT;
  kpiVals.getCell(2).numFmt = INTEGER_FMT;
  kpiVals.getCell(3).numFmt = INTEGER_FMT;
  kpiVals.getCell(7).numFmt = DECIMAL_FMT;
  kpiVals.getCell(8).numFmt = CURRENCY_FMT;
  if (fs.avgKmPerLiter !== null) kpiVals.getCell(9).numFmt = DECIMAL_FMT;
  kpiVals.getCell(10).numFmt = CURRENCY_FMT;
  kpiVals.getCell(11).numFmt = CURRENCY_FMT;
  if (fleetCostPerKm !== null) kpiVals.getCell(12).numFmt = CURRENCY_FMT;

  execSheet.addRow([]);

  const scorecardBanner = execSheet.addRow(["Vehicle Scorecard"]);
  execSheet.mergeCells(scorecardBanner.number, 1, scorecardBanner.number, execColCount);
  scorecardBanner.height = 20;
  scorecardBanner.getCell(1).font = { bold: true, size: 10.5, color: { argb: "FFFFFFFF" } };
  scorecardBanner.getCell(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E3A8A" },
  };
  scorecardBanner.getCell(1).alignment = { vertical: "middle", indent: 1 };

  const scorecardHeaderRow = execSheet.addRow([
    "Vehicle #",
    "Vehicle Name",
    "Controller",
    "Distance (km)",
    "Share of Fleet (%)",
    "Trips",
    "Stops",
    "Fuel (L)",
    "Fuel Cost (₹)",
    "Avg km/L",
    "Maint Cost (₹)",
    "Total Spend (₹)",
    "Cost/km (₹)",
  ]);
  styleHeaderRow(scorecardHeaderRow, execColCount);
  scorecardHeaderRow.getCell(2).alignment = { vertical: "middle", horizontal: "left" };
  scorecardHeaderRow.getCell(3).alignment = { vertical: "middle", horizontal: "left" };
  execSheet.views = [
    { state: "frozen", xSplit: 2, ySplit: scorecardHeaderRow.number },
  ];

  report.vehicles.forEach((v, idx) => {
    const c = getVehicleCostMetrics(v.totals);
    const sharePct =
      fs.totalDistanceKm > 0
        ? roundTo((v.totals.distanceKm / fs.totalDistanceKm) * 100, 2)
        : 0;
    const r = execSheet.addRow([
      v.vehicleNumber,
      v.vehicleName,
      v.deviceName ?? v.deviceId ?? "Unassigned",
      roundTo(v.totals.distanceKm, 2),
      sharePct,
      v.totals.trips,
      v.totals.stops,
      c.fuelLiters,
      c.fuelCostInr,
      v.totals.avgKmPerLiter !== null ? v.totals.avgKmPerLiter : "--",
      c.maintenanceCostInr,
      c.totalCostInr,
      c.costPerKmInr !== null ? c.costPerKmInr : "--",
    ]);
    r.height = 19;
    for (let col = 1; col <= execColCount; col++) {
      const cell = r.getCell(col);
      cell.border = THIN_BORDER;
      cell.font = { size: 10 };
      if (idx % 2 === 1) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF8FAFC" },
        };
      }
      cell.alignment = {
        vertical: "middle",
        horizontal: col <= 3 ? "left" : "right",
      };
    }
    r.getCell(4).numFmt = DECIMAL_FMT;
    r.getCell(5).numFmt = DECIMAL_FMT;
    r.getCell(6).numFmt = INTEGER_FMT;
    r.getCell(7).numFmt = INTEGER_FMT;
    r.getCell(8).numFmt = DECIMAL_FMT;
    r.getCell(9).numFmt = CURRENCY_FMT;
    if (v.totals.avgKmPerLiter !== null) r.getCell(10).numFmt = DECIMAL_FMT;
    r.getCell(11).numFmt = CURRENCY_FMT;
    r.getCell(12).numFmt = CURRENCY_FMT;
    if (c.costPerKmInr !== null) r.getCell(13).numFmt = CURRENCY_FMT;
  });

  const fleetFooter = execSheet.addRow([
    `FLEET TOTAL (${fs.totalVehicles} Vehicles)`,
    `${fs.vehiclesWithActivity} Active`,
    "",
    roundTo(fs.totalDistanceKm, 2),
    fs.totalDistanceKm > 0 ? 100 : 0,
    fs.totalTrips,
    fs.totalStops,
    roundTo(fs.totalFuelLiters, 2),
    roundTo(fs.totalFuelCost, 2),
    fs.avgKmPerLiter !== null ? fs.avgKmPerLiter : "--",
    roundTo(fs.totalMaintenanceCost, 2),
    fleetTotalSpend,
    fleetCostPerKm !== null ? fleetCostPerKm : "--",
  ]);
  fleetFooter.height = 21;
  for (let col = 1; col <= execColCount; col++) {
    const cell = fleetFooter.getCell(col);
    cell.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFE0F2FE" },
    };
    cell.border = TOTAL_BORDER;
    cell.alignment = {
      vertical: "middle",
      horizontal: col <= 3 ? "left" : "right",
    };
  }
  fleetFooter.getCell(4).numFmt = DECIMAL_FMT;
  fleetFooter.getCell(5).numFmt = DECIMAL_FMT;
  fleetFooter.getCell(6).numFmt = INTEGER_FMT;
  fleetFooter.getCell(7).numFmt = INTEGER_FMT;
  fleetFooter.getCell(8).numFmt = DECIMAL_FMT;
  fleetFooter.getCell(9).numFmt = CURRENCY_FMT;
  if (fs.avgKmPerLiter !== null) fleetFooter.getCell(10).numFmt = DECIMAL_FMT;
  fleetFooter.getCell(11).numFmt = CURRENCY_FMT;
  fleetFooter.getCell(12).numFmt = CURRENCY_FMT;
  if (fleetCostPerKm !== null) fleetFooter.getCell(13).numFmt = CURRENCY_FMT;

  autoFitColumns(execSheet, execColCount);

  // -------- Sheet 2: Vehicle Breakdown --------
  const breakdownSheet = workbook.addWorksheet("Vehicle Breakdown");
  const bdColCount = BREAKDOWN_HEADERS.length;
  const bdHeader = breakdownSheet.addRow([...BREAKDOWN_HEADERS]);
  styleBreakdownHeaderRow(bdHeader);
  breakdownSheet.views = [{ state: "frozen", xSplit: 2, ySplit: 1 }];

  for (const v of report.vehicles) {
    const bannerRow = breakdownSheet.addRow([formatVehicleBanner(v)]);
    styleVehicleBannerRow(breakdownSheet, bannerRow.number, bdColCount, formatVehicleBanner(v));

    const rows = getVehicleBreakdownRows(report, v, options.hideEmptyPeriods);
    if (rows.length === 0) {
      const emptyRow = breakdownSheet.addRow([
        v.vehicleNumber,
        v.vehicleName,
        "No activity, fuel, or maintenance recorded in selected period",
      ]);
      breakdownSheet.mergeCells(emptyRow.number, 3, emptyRow.number, bdColCount);
      for (let c = 1; c <= bdColCount; c++) {
        emptyRow.getCell(c).border = THIN_BORDER;
        emptyRow.getCell(c).font = {
          italic: c >= 3,
          size: 10,
          color: { argb: c >= 3 ? "FF64748B" : "FF0F172A" },
        };
      }
    } else {
      rows.forEach((rowData, idx) => {
        const r = breakdownSheet.addRow([]);
        writeBreakdownDataRow(r, rowData, { zebra: idx % 2 === 1 });
      });
    }

    const subtotalRow = breakdownSheet.addRow([]);
    writeBreakdownDataRow(subtotalRow, getVehicleSubtotalRow(v), {
      isSubtotal: true,
    });
    breakdownSheet.addRow([]);
  }

  const grandTotalRow = breakdownSheet.addRow([]);
  writeBreakdownDataRow(
    grandTotalRow,
    getFleetGrandTotalBreakdownRow(report, periodLabel),
    { isGrandTotal: true },
  );

  autoFitColumns(breakdownSheet, bdColCount);

  // -------- Sheet 3: Distance Comparison (Range / Monthly Modes) --------
  if (report.mode === "range" || report.mode === "monthly") {
    const dcSheet = workbook.addWorksheet("Distance Comparison");
    const dcColCount = report.vehicles.length + 2;
    const dcHeader = dcSheet.addRow([
      "Period (IST)",
      ...report.vehicles.map(
        (v) => `${v.vehicleName} (${v.vehicleNumber}) — km`,
      ),
      "Fleet Total (km)",
    ]);
    styleHeaderRow(dcHeader, dcColCount);
    dcSheet.views = [{ state: "frozen", xSplit: 1, ySplit: 1 }];

    const periodKeysSet = new Set<string>();
    const vehiclePeriodMap = new Map<
      string,
      Map<string, { distanceKm: number; nonEmpty: boolean }>
    >();

    for (const v of report.vehicles) {
      const pMap = new Map<string, { distanceKm: number; nonEmpty: boolean }>();
      if (report.mode === "range") {
        for (const r of v.dailyRows ?? []) {
          periodKeysSet.add(r.date);
          pMap.set(r.date, {
            distanceKm: r.distanceKm,
            nonEmpty: isNonEmptyDailyRow(r),
          });
        }
      } else {
        for (const r of v.monthlyRows ?? []) {
          periodKeysSet.add(r.month);
          pMap.set(r.month, {
            distanceKm: r.distanceKm,
            nonEmpty: isNonEmptyMonthlyRow(r),
          });
        }
      }
      vehiclePeriodMap.set(v.vehicleId, pMap);
    }

    const sortedPeriodKeys = Array.from(periodKeysSet).sort((a, b) =>
      a.localeCompare(b),
    );
    const visibleKeys = sortedPeriodKeys.filter((key) => {
      if (!options.hideEmptyPeriods) return true;
      return report.vehicles.some(
        (v) => vehiclePeriodMap.get(v.vehicleId)?.get(key)?.nonEmpty,
      );
    });

    if (visibleKeys.length === 0) {
      const emptyRow = dcSheet.addRow([
        "No activity, fuel, or maintenance recorded in selected period",
      ]);
      dcSheet.mergeCells(emptyRow.number, 1, emptyRow.number, dcColCount);
      emptyRow.getCell(1).font = {
        italic: true,
        size: 10,
        color: { argb: "FF64748B" },
      };
      emptyRow.getCell(1).border = THIN_BORDER;
    } else {
      visibleKeys.forEach((key, idx) => {
        const label =
          report.mode === "range"
            ? formatReadableIstDate(key)
            : formatReadableIstMonth(key);
        let rowRawTotal = 0;
        const perVehicleDistances = report.vehicles.map((v) => {
          const dist =
            vehiclePeriodMap.get(v.vehicleId)?.get(key)?.distanceKm ?? 0;
          rowRawTotal += dist;
          return roundTo(dist, 2);
        });
        const r = dcSheet.addRow([
          label,
          ...perVehicleDistances,
          roundTo(rowRawTotal, 2),
        ]);
        r.height = 19;
        for (let c = 1; c <= dcColCount; c++) {
          const cell = r.getCell(c);
          cell.border = THIN_BORDER;
          cell.font = {
            bold: c === dcColCount,
            size: 10,
            color: { argb: "FF0F172A" },
          };
          if (idx % 2 === 1) {
            cell.fill = {
              type: "pattern",
              pattern: "solid",
              fgColor: { argb: "FFF8FAFC" },
            };
          }
          if (c >= 2) cell.numFmt = DECIMAL_FMT;
          cell.alignment = {
            vertical: "middle",
            horizontal: c === 1 ? "left" : "right",
          };
        }
      });
    }

    const totalRow = dcSheet.addRow([
      "TOTAL DISTANCE (km)",
      ...report.vehicles.map((v) => roundTo(v.totals.distanceKm, 2)),
      roundTo(fs.totalDistanceKm, 2),
    ]);
    totalRow.height = 21;
    for (let c = 1; c <= dcColCount; c++) {
      const cell = totalRow.getCell(c);
      cell.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE0F2FE" },
      };
      cell.border = TOTAL_BORDER;
      if (c >= 2) cell.numFmt = DECIMAL_FMT;
      cell.alignment = {
        vertical: "middle",
        horizontal: c === 1 ? "left" : "right",
      };
    }

    autoFitColumns(dcSheet, dcColCount);
  }

  // -------- Sheet 3: Trips & Stops (Daily Mode) --------
  if (report.mode === "daily") {
    const tsSheet = workbook.addWorksheet("Trips & Stops");
    const tsColCount = 11;
    styleTitleBanner(
      tsSheet,
      1,
      tsColCount,
      `Trips & Stops Detail — ${periodLabel} (IST)`,
    );
    tsSheet.views = [{ state: "frozen", xSplit: 2, ySplit: 1 }];

    for (const v of report.vehicles) {
      const bannerRow = tsSheet.addRow([formatVehicleBanner(v)]);
      styleVehicleBannerRow(
        tsSheet,
        bannerRow.number,
        tsColCount,
        formatVehicleBanner(v),
      );
      writeTripsAndStopsBlock(
        tsSheet,
        v,
        v.trips ?? [],
        v.stops ?? [],
        options.timeFormat,
      );
      tsSheet.addRow([]);
    }

    autoFitColumns(tsSheet, tsColCount);
  }

  // -------- Optional Per-Vehicle Sheets --------
  if (options.perVehicleSheets) {
    for (const v of report.vehicles) {
      const sheetName = makeUniqueSheetName(v.vehicleNumber, usedSheetNames);
      const vs = workbook.addWorksheet(sheetName);
      styleTitleBanner(vs, 1, bdColCount, formatVehicleBanner(v));
      const meta = vs.addRow([
        "Report Period",
        periodLabel,
        "Status",
        v.status.toUpperCase(),
        "Generated On",
        generatedIst,
      ]);
      meta.height = 19;
      for (const lc of [1, 3, 5]) {
        meta.getCell(lc).font = { bold: true, size: 10, color: { argb: "FF334155" } };
        meta.getCell(lc).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF1F5F9" },
        };
        meta.getCell(lc).border = THIN_BORDER;
      }
      for (const vc of [2, 4, 6]) {
        meta.getCell(vc).border = THIN_BORDER;
        meta.getCell(vc).font = { size: 10 };
      }

      vs.addRow([]);
      const vh = vs.addRow([...BREAKDOWN_HEADERS]);
      styleBreakdownHeaderRow(vh);
      vs.views = [{ state: "frozen", xSplit: 2, ySplit: vh.number }];

      const rows = getVehicleBreakdownRows(report, v, options.hideEmptyPeriods);
      if (rows.length === 0) {
        const emptyRow = vs.addRow([
          v.vehicleNumber,
          v.vehicleName,
          "No activity, fuel, or maintenance recorded in selected period",
        ]);
        vs.mergeCells(emptyRow.number, 3, emptyRow.number, bdColCount);
        for (let c = 1; c <= bdColCount; c++) {
          emptyRow.getCell(c).border = THIN_BORDER;
          emptyRow.getCell(c).font = {
            italic: c >= 3,
            size: 10,
            color: { argb: c >= 3 ? "FF64748B" : "FF0F172A" },
          };
        }
      } else {
        rows.forEach((rowData, idx) => {
          const r = vs.addRow([]);
          writeBreakdownDataRow(r, rowData, { zebra: idx % 2 === 1 });
        });
      }
      const sub = vs.addRow([]);
      writeBreakdownDataRow(sub, getVehicleSubtotalRow(v), { isSubtotal: true });

      if (report.mode === "daily") {
        vs.addRow([]);
        writeTripsAndStopsBlock(
          vs,
          v,
          v.trips ?? [],
          v.stops ?? [],
          options.timeFormat,
        );
      }

      autoFitColumns(vs, bdColCount);
    }
  }

  const rawBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(rawBuffer);
}

// ---------- Structured CSV Builder ----------

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function csvRow(cells: ReadonlyArray<string | number>): string {
  return cells.map(escapeCsvCell).join(",");
}

function buildStructuredCsv(
  report: MultiPeriodAnalyticsResult,
  options: Required<ReportExportOptions>,
): Buffer {
  const lines: string[] = [];
  const modeLabel = MODE_LABELS[report.mode];
  const periodLabel = getReadablePeriodLabel(report);
  const generatedIst = formatIstTimestamp(options.generatedAt, options.timeFormat);
  const fs = report.fleetSummary;
  const fleetTotalSpend = roundTo(
    fs.totalCost ?? fs.totalFuelCost + fs.totalMaintenanceCost,
    2,
  );
  const fleetCostPerKm =
    fs.costPerKm !== undefined
      ? fs.costPerKm
      : fs.totalDistanceKm > 0
        ? roundTo(fleetTotalSpend / fs.totalDistanceKm, 2)
        : null;

  // Metadata Header
  lines.push(
    csvRow(["Report Title", `GPS Fleet Analytics Report — ${modeLabel}`]),
    csvRow(["Report Period", periodLabel]),
    csvRow(["Timezone", `${IST_TIMEZONE} (IST)`]),
    csvRow(["Generated On (IST)", generatedIst]),
    csvRow([
      "Vehicles Included",
      `${fs.totalVehicles} (${fs.vehiclesWithActivity} active)`,
    ]),
    csvRow([
      "Empty Periods",
      options.hideEmptyPeriods ? "Hidden" : "Included",
    ]),
    "",
  );

  // Fleet Summary
  lines.push(
    "FLEET SUMMARY",
    csvRow([
      "Total Vehicles",
      "Active Vehicles",
      "Total Distance (km)",
      "Total Trips",
      "Total Stops",
      "Drive Time",
      "Stop Time",
      "Fuel (L)",
      "Fuel Cost (INR)",
      "Fleet Avg km/L",
      "Maint Cost (INR)",
      "Maint Count",
      "Total Spend (INR)",
      "Cost/km (INR)",
    ]),
    csvRow([
      fs.totalVehicles,
      fs.vehiclesWithActivity,
      fs.totalDistanceKm.toFixed(2),
      fs.totalTrips,
      fs.totalStops,
      formatDuration(fs.totalMovingDurationSec),
      formatDuration(fs.totalStoppedDurationSec),
      fs.totalFuelLiters.toFixed(2),
      fs.totalFuelCost.toFixed(2),
      fs.avgKmPerLiter !== null ? fs.avgKmPerLiter.toFixed(2) : "--",
      fs.totalMaintenanceCost.toFixed(2),
      fs.totalMaintenanceCount,
      fleetTotalSpend.toFixed(2),
      fleetCostPerKm !== null ? fleetCostPerKm.toFixed(2) : "--",
    ]),
    "",
  );

  // Vehicle Scorecard
  lines.push(
    "VEHICLE SCORECARD",
    csvRow([
      "Vehicle #",
      "Vehicle Name",
      "Controller",
      "Status",
      "Distance (km)",
      "Trips",
      "Stops",
      "Fuel (L)",
      "Fuel Cost (INR)",
      "Avg km/L",
      "Maint Cost (INR)",
      "Total Spend (INR)",
      "Cost/km (INR)",
    ]),
  );

  for (const v of report.vehicles) {
    const c = getVehicleCostMetrics(v.totals);
    lines.push(
      csvRow([
        v.vehicleNumber,
        v.vehicleName,
        v.deviceName ?? v.deviceId ?? "Unassigned",
        v.status,
        v.totals.distanceKm.toFixed(2),
        v.totals.trips,
        v.totals.stops,
        c.fuelLiters.toFixed(2),
        c.fuelCostInr.toFixed(2),
        v.totals.avgKmPerLiter !== null ? v.totals.avgKmPerLiter.toFixed(2) : "--",
        c.maintenanceCostInr.toFixed(2),
        c.totalCostInr.toFixed(2),
        c.costPerKmInr !== null ? c.costPerKmInr.toFixed(2) : "--",
      ]),
    );
  }

  lines.push(
    csvRow([
      `FLEET TOTAL (${fs.totalVehicles} Vehicles)`,
      `${fs.vehiclesWithActivity} Active`,
      "",
      "",
      fs.totalDistanceKm.toFixed(2),
      fs.totalTrips,
      fs.totalStops,
      fs.totalFuelLiters.toFixed(2),
      fs.totalFuelCost.toFixed(2),
      fs.avgKmPerLiter !== null ? fs.avgKmPerLiter.toFixed(2) : "--",
      fs.totalMaintenanceCost.toFixed(2),
      fleetTotalSpend.toFixed(2),
      fleetCostPerKm !== null ? fleetCostPerKm.toFixed(2) : "--",
    ]),
    "",
  );

  // Per-Vehicle Bifurcated Sections
  const breakdownCsvHeaders = [
    "Vehicle #",
    "Vehicle Name",
    "Period (IST)",
    "Distance (km)",
    "Active Days",
    "Trips",
    "Stops",
    "Drive Time",
    "Stop Time",
    "Avg Speed (km/h)",
    "Max Speed (km/h)",
    "Fuel (L)",
    "Fuel Cost (INR)",
    "Avg km/L",
    "Maint Cost (INR)",
    "Total Spend (INR)",
    "Cost/km (INR)",
  ];

  const formatCsvBreakdownRow = (d: BreakdownRowData): string =>
    csvRow([
      d.vehicleNumber,
      d.vehicleName,
      d.periodLabel,
      d.distanceKm.toFixed(2),
      d.activeDays,
      d.trips,
      d.stops,
      formatDuration(d.movingDurationSec),
      formatDuration(d.stoppedDurationSec),
      d.avgSpeedKmh !== null ? d.avgSpeedKmh.toFixed(2) : "--",
      d.maxSpeedKmh !== null ? d.maxSpeedKmh.toFixed(2) : "--",
      d.fuelLiters.toFixed(2),
      d.fuelCostInr.toFixed(2),
      d.avgKmPerLiter !== null ? d.avgKmPerLiter.toFixed(2) : "--",
      d.maintenanceCostInr.toFixed(2),
      d.totalCostInr.toFixed(2),
      d.costPerKmInr !== null ? d.costPerKmInr.toFixed(2) : "--",
    ]);

  for (const v of report.vehicles) {
    lines.push(`--- ${v.vehicleNumber} | ${v.vehicleName} ---`);
    lines.push(csvRow(breakdownCsvHeaders));
    const rows = getVehicleBreakdownRows(report, v, options.hideEmptyPeriods);
    if (rows.length === 0) {
      lines.push(
        csvRow([
          v.vehicleNumber,
          v.vehicleName,
          "No activity, fuel, or maintenance recorded in selected period",
        ]),
      );
    } else {
      for (const r of rows) {
        lines.push(formatCsvBreakdownRow(r));
      }
    }
    lines.push(formatCsvBreakdownRow(getVehicleSubtotalRow(v, true)));

    if (report.mode === "daily") {
      const trips = v.trips ?? [];
      const stops = v.stops ?? [];
      if (trips.length > 0) {
        lines.push(
          csvRow([`Trips — ${v.vehicleNumber} (${v.vehicleName})`]),
          csvRow([
            "Vehicle #",
            "Vehicle Name",
            "Trip #",
            "Start (IST)",
            "End (IST)",
            "Distance (km)",
            "Avg Speed (km/h)",
            "Max Speed (km/h)",
            "Moving Duration",
            "Stopped Duration",
            "In-Trip Stops",
          ]),
        );
        for (const t of trips) {
          lines.push(
            csvRow([
              v.vehicleNumber,
              v.vehicleName,
              `Trip #${t.tripNumber}`,
              formatIstTimestamp(t.startTime, options.timeFormat),
              formatIstTimestamp(t.endTime, options.timeFormat),
              t.distanceKm.toFixed(2),
              t.avgSpeedKmh.toFixed(1),
              t.maxSpeedKmh.toFixed(1),
              formatDuration(t.movingDurationSec),
              formatDuration(t.stoppedDurationSec),
              t.stops.length,
            ]),
          );
        }
      }
      if (stops.length > 0) {
        lines.push(
          csvRow([`Stops — ${v.vehicleNumber} (${v.vehicleName})`]),
          csvRow([
            "Vehicle #",
            "Vehicle Name",
            "Stop #",
            "Geofence Zone / Location",
            "Arrival (IST)",
            "Departure (IST)",
            "Halt Duration",
            "Latitude",
            "Longitude",
          ]),
        );
        stops.forEach((s, idx) => {
          lines.push(
            csvRow([
              v.vehicleNumber,
              v.vehicleName,
              `P${idx + 1}`,
              formatStopLocationLabel(s),
              formatIstTimestamp(s.startTime, options.timeFormat),
              formatIstTimestamp(s.endTime, options.timeFormat),
              formatDuration(s.durationSec),
              s.latitude.toFixed(5),
              s.longitude.toFixed(5),
            ]),
          );
        });
      }
    }

    lines.push("");
  }

  lines.push(
    formatCsvBreakdownRow(getFleetGrandTotalBreakdownRow(report, periodLabel)),
  );

  return Buffer.from(`\uFEFF${lines.join("\r\n")}`, "utf8");
}

export async function generateFleetReportExport(
  report: MultiPeriodAnalyticsResult,
  rawOptions: ReportExportOptions = {},
): Promise<GeneratedReportExport> {
  const options: Required<ReportExportOptions> = {
    format: rawOptions.format ?? "xlsx",
    timeFormat: rawOptions.timeFormat ?? "12h",
    hideEmptyPeriods: rawOptions.hideEmptyPeriods ?? true,
    perVehicleSheets: rawOptions.perVehicleSheets ?? false,
    generatedAt: rawOptions.generatedAt ?? new Date(),
  };

  const filename = buildExportFilename(report, options.format);
  if (options.format === "csv") {
    return {
      filename,
      contentType: "text/csv; charset=utf-8",
      buffer: buildStructuredCsv(report, options),
    };
  }

  const buffer = await buildExcelWorkbookBuffer(report, options);
  return {
    filename,
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer,
  };
}
