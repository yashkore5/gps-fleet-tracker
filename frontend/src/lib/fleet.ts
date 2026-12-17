import type {
  DisplayVehicleStatus,
  FleetDailyReportResponse,
  Geofence,
  HistoryPoint,
  LiveVehicle,
  LocationUpdatePayload,
  MultiPeriodAnalyticsResponse,
  MultiPeriodVehicleReport,
  PeriodDailyRow,
  PeriodMonthlyRow,
  PeriodVehicleSummaryTotals,
  TimeFormat,
  VehicleHistoryResponse,
  VehicleStatus,
} from "../types/tracking";

const ONLINE_THRESHOLD_MS = 30_000;
const DELAYED_THRESHOLD_MS = 60_000;
const STATIONARY_SPEED_KMH = 2;
const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30
const EARTH_RADIUS_METERS = 6_371_000;
export const TIME_FORMAT_STORAGE_KEY = "gps-fleet-time-format";

export interface VehicleTrack {
  points: Array<[number, number]>;
  timestamps: number[];
  bearing: number;
}

const istDateTimeFormatters: Record<TimeFormat, Intl.DateTimeFormat> = {
  "12h": new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }),
  "24h": new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }),
};

const istTimeFormatters: Record<TimeFormat, Intl.DateTimeFormat> = {
  "12h": new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }),
  "24h": new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }),
};

export function loadTimeFormat(): TimeFormat {
  try {
    return window.localStorage.getItem(TIME_FORMAT_STORAGE_KEY) === "24h"
      ? "24h"
      : "12h";
  } catch {
    return "12h";
  }
}

export function saveTimeFormat(format: TimeFormat): void {
  try {
    window.localStorage.setItem(TIME_FORMAT_STORAGE_KEY, format);
  } catch {
    // Ignore storage quota/privacy mode failures.
  }
}

/** Compute online (<30s), delayed (30-60s), or offline (>60s) from receivedAt. */
export function computeVehicleStatus(
  receivedAt: string | null,
  nowMs: number = Date.now(),
): VehicleStatus {
  if (!receivedAt) {
    return "offline";
  }
  const ts = Date.parse(receivedAt);
  if (Number.isNaN(ts)) {
    return "offline";
  }
  const elapsedMs = nowMs - ts;
  if (elapsedMs < ONLINE_THRESHOLD_MS) {
    return "online";
  }
  if (elapsedMs <= DELAYED_THRESHOLD_MS) {
    return "delayed";
  }
  return "offline";
}

export function isValidCoordinate(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
): boolean {
  return (
    typeof latitude === "number" &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === "number" &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
}

export function hasValidCoordinates(
  vehicle: Pick<LiveVehicle, "latitude" | "longitude">,
): vehicle is { latitude: number; longitude: number } {
  return isValidCoordinate(vehicle.latitude, vehicle.longitude);
}

export function computeBearingDeg(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const lat1 = toRad(fromLat);
  const lat2 = toRad(toLat);
  const dLng = toRad(toLng - fromLng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

/** Compute moving/stopped/delayed/offline display status for UI badges. */
export function getDisplayVehicleStatus(
  vehicle: Pick<LiveVehicle, "status" | "speed">,
): DisplayVehicleStatus {
  if (vehicle.status !== "online") {
    return vehicle.status;
  }
  return vehicle.speed !== null && vehicle.speed > STATIONARY_SPEED_KMH
    ? "moving"
    : "stopped";
}

export function getVehicleDisplayLabel(vehicle: {
  deviceName?: string | null;
  vehicleName?: string | null;
  vehicleNumber: string;
}): { primary: string; secondary: string | null } {
  const customName =
    vehicle.deviceName?.trim() || vehicle.vehicleName?.trim() || "";
  const primary = customName || vehicle.vehicleNumber;
  const secondary =
    primary !== vehicle.vehicleNumber ? vehicle.vehicleNumber : null;
  return { primary, secondary };
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getLastDistinctBearing(
  points: ReadonlyArray<[number, number]>,
  fallbackBearing: number = 0,
): number {
  if (points.length < 2) {
    return fallbackBearing;
  }
  const last = points[points.length - 1];
  for (let i = points.length - 2; i >= 0; i--) {
    const prev = points[i];
    if (prev[0] !== last[0] || prev[1] !== last[1]) {
      return computeBearingDeg(prev[0], prev[1], last[0], last[1]);
    }
  }
  return fallbackBearing;
}

export function updateVehicleTracks(
  prev: Record<string, VehicleTrack>,
  vehicles: LiveVehicle[],
): Record<string, VehicleTrack> {
  let changed = false;
  const next: Record<string, VehicleTrack> = { ...prev };

  for (const vehicle of vehicles) {
    if (!hasValidCoordinates(vehicle)) {
      continue;
    }
    const coord: [number, number] = [vehicle.latitude, vehicle.longitude];
    const parsedTs = vehicle.deviceTimestamp
      ? Date.parse(vehicle.deviceTimestamp)
      : Number.NaN;
    const ts = Number.isNaN(parsedTs) ? Date.now() : parsedTs;
    const existing = prev[vehicle.vehicleId];

    if (!existing) {
      next[vehicle.vehicleId] = {
        points: [coord],
        timestamps: [ts],
        bearing: 0,
      };
      changed = true;
      continue;
    }

    const last = existing.points[existing.points.length - 1];
    const lastTs = existing.timestamps[existing.timestamps.length - 1] ?? 0;
    if (
      (last && last[0] === coord[0] && last[1] === coord[1]) ||
      ts < lastTs
    ) {
      continue;
    }

    const bearing = last
      ? computeBearingDeg(last[0], last[1], coord[0], coord[1])
      : existing.bearing;
    next[vehicle.vehicleId] = {
      points: [...existing.points, coord],
      timestamps: [...existing.timestamps, ts],
      bearing,
    };
    changed = true;
  }

  return changed ? next : prev;
}

export function seedVehicleTrackFromHistory(
  existing: VehicleTrack | undefined,
  historyPoints: HistoryPoint[],
  liveVehicle?: LiveVehicle,
): VehicleTrack {
  const points: Array<[number, number]> = [];
  const timestamps: number[] = [];

  for (const pt of historyPoints) {
    if (!isValidCoordinate(pt.latitude, pt.longitude)) {
      continue;
    }
    const ts = Date.parse(pt.deviceTimestamp);
    if (Number.isNaN(ts)) {
      continue;
    }
    const last = points[points.length - 1];
    if (last && last[0] === pt.latitude && last[1] === pt.longitude) {
      timestamps[timestamps.length - 1] = ts;
      continue;
    }
    points.push([pt.latitude, pt.longitude]);
    timestamps.push(ts);
  }

  let lastHistoryTs =
    timestamps.length > 0 ? timestamps[timestamps.length - 1] : 0;

  if (existing) {
    for (let i = 0; i < existing.points.length; i++) {
      const pt = existing.points[i];
      const ts = existing.timestamps[i] ?? 0;
      if (ts > lastHistoryTs) {
        const last = points[points.length - 1];
        if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
          points.push(pt);
          timestamps.push(ts);
        }
        lastHistoryTs = ts;
      }
    }
  }

  if (liveVehicle && hasValidCoordinates(liveVehicle)) {
    const liveTs = liveVehicle.deviceTimestamp
      ? Date.parse(liveVehicle.deviceTimestamp)
      : Number.NaN;
    const coord: [number, number] = [liveVehicle.latitude, liveVehicle.longitude];
    const last = points[points.length - 1];
    if (
      (Number.isNaN(liveTs) || liveTs >= lastHistoryTs) &&
      (!last || last[0] !== coord[0] || last[1] !== coord[1])
    ) {
      points.push(coord);
      timestamps.push(Number.isNaN(liveTs) ? Date.now() : liveTs);
    }
  }

  return {
    points,
    timestamps,
    bearing: getLastDistinctBearing(points, existing?.bearing ?? 0),
  };
}

function normalizeMeridiem(formatted: string): string {
  return formatted.replace(/\b(am|pm)\b/gi, (match) => match.toUpperCase());
}

export function formatIst(
  utcIso: string | null,
  timeFormat: TimeFormat = "12h",
): string {
  if (!utcIso) {
    return "Never";
  }
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) {
    return "Invalid time";
  }
  return normalizeMeridiem(istDateTimeFormatters[timeFormat].format(date));
}

export function formatIstTime(
  utcIso: string | null,
  timeFormat: TimeFormat = "12h",
): string {
  if (!utcIso) {
    return "--";
  }
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) {
    return "Invalid time";
  }
  return normalizeMeridiem(istTimeFormatters[timeFormat].format(date));
}

export function getIstDateString(
  offsetDays: number = 0,
  now: Date = new Date(),
): string {
  const istShifted = new Date(
    now.getTime() + IST_OFFSET_MS + offsetDays * 86_400_000,
  );
  const year = istShifted.getUTCFullYear();
  const month = String(istShifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(istShifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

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

export function formatIstReadableDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = match[3];
  const monthName = MONTH_SHORT[monthIdx];
  if (!monthName) return dateStr;
  return `${day} ${monthName} ${year}`;
}

export function formatIstReadableMonth(monthStr: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(monthStr.trim());
  if (!match) return monthStr;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const monthName = MONTH_SHORT[monthIdx];
  if (!monthName) return monthStr;
  return `${monthName} ${year}`;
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

export function getVehicleTotalCost(
  totals: Pick<PeriodVehicleSummaryTotals, "fuelCost" | "maintenanceCost" | "totalCost">,
): number {
  return totals.totalCost ?? Math.round((totals.fuelCost + totals.maintenanceCost) * 100) / 100;
}

export function getVehicleCostPerKm(
  totals: Pick<
    PeriodVehicleSummaryTotals,
    "distanceKm" | "fuelCost" | "maintenanceCost" | "totalCost" | "costPerKm"
  >,
): number | null {
  if (totals.costPerKm !== undefined) return totals.costPerKm;
  if (totals.distanceKm <= 0) return null;
  const total = getVehicleTotalCost(totals);
  return Math.round((total / totals.distanceKm) * 100) / 100;
}

export function istDateTimeToIso(
  dateStr: string,
  timeStr: string,
  seconds: "00" | "59" = "00",
): string {
  return `${dateStr}T${timeStr}:${seconds}+05:30`;
}

export function formatDuration(totalSeconds: number): string {
  const rounded = Math.max(0, Math.round(totalSeconds));
  if (rounded < 60) {
    return `${rounded}s`;
  }
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  if (hours === 0) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  const parts = [`${hours}h`];
  if (minutes > 0 || seconds > 0) {
    parts.push(`${minutes}m`);
  }
  if (seconds > 0) {
    parts.push(`${seconds}s`);
  }
  return parts.join(" ");
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function exportVehicleHistoryCsv(
  history: VehicleHistoryResponse,
  dateLabel: string,
  timeFormat: TimeFormat,
  geofences: ReadonlyArray<Geofence> = [],
): void {
  const validPoints = history.points.filter((p) =>
    isValidCoordinate(p.latitude, p.longitude),
  );
  if (validPoints.length === 0 && history.trips.length === 0 && history.stops.length === 0) {
    return;
  }

  const lines: string[] = [
    "Vehicle,Date (IST),Total Distance (km),Trips,Stops,Moving Time,Stopped Time,Max Speed (km/h),Avg Moving Speed (km/h)",
    [
      escapeCsvCell(history.vehicle.vehicleNumber),
      escapeCsvCell(dateLabel),
      history.summary.totalDistanceKm.toFixed(2),
      history.trips.length,
      history.stops.length,
      escapeCsvCell(formatDuration(history.summary.movingDurationSec)),
      escapeCsvCell(formatDuration(history.summary.stoppedDurationSec)),
      history.summary.maxSpeedKmh.toFixed(1),
      history.summary.avgMovingSpeedKmh.toFixed(1),
    ].join(","),
    "",
  ];

  if (history.trips.length > 0) {
    lines.push(
      "Trip #,Start (IST),End (IST),Distance (km),Avg Speed (km/h),Max Speed (km/h),Moving Time,Stopped Time,Stops",
      ...history.trips.map((trip) =>
        [
          trip.tripNumber,
          escapeCsvCell(formatIst(trip.startTime, timeFormat)),
          escapeCsvCell(formatIst(trip.endTime, timeFormat)),
          trip.distanceKm.toFixed(2),
          trip.avgSpeedKmh.toFixed(1),
          trip.maxSpeedKmh.toFixed(1),
          escapeCsvCell(formatDuration(trip.movingDurationSec)),
          escapeCsvCell(formatDuration(trip.stoppedDurationSec)),
          trip.stops.length,
        ].join(","),
      ),
      "",
    );
  }

  if (history.stops.length > 0) {
    lines.push(
      "Stop #,Arrival (IST),Departure (IST),Halt Duration,Zone,Latitude,Longitude",
      ...history.stops.map((stop, idx) => {
        const zone =
          stop.zoneName ??
          (geofences.length > 0
            ? findMatchingGeofenceName(stop.latitude, stop.longitude, geofences)
            : null) ??
          "--";
        return [
          `P${idx + 1}`,
          escapeCsvCell(formatIst(stop.startTime, timeFormat)),
          escapeCsvCell(formatIst(stop.endTime, timeFormat)),
          escapeCsvCell(formatDuration(stop.durationSec)),
          escapeCsvCell(zone),
          stop.latitude.toFixed(6),
          stop.longitude.toFixed(6),
        ].join(",");
      }),
      "",
    );
  }

  if (validPoints.length > 0) {
    lines.push(
      "Timestamp (IST),Latitude,Longitude,Speed (km/h)",
      ...validPoints.map((pt) =>
        [
          escapeCsvCell(formatIst(pt.deviceTimestamp, timeFormat)),
          pt.latitude.toFixed(6),
          pt.longitude.toFixed(6),
          pt.speed.toFixed(1),
        ].join(","),
      ),
    );
  }

  const safeVehicle = history.vehicle.vehicleNumber.replace(
    /[^a-zA-Z0-9_-]/g,
    "_",
  );
  downloadCsvLines(lines, `${safeVehicle}-${dateLabel}.csv`);
}

function downloadCsvLines(lines: string[], filename: string): void {
  const blob = new Blob([lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function exportMultiPeriodAnalyticsCsv(
  report: MultiPeriodAnalyticsResponse,
  timeFormat: TimeFormat,
  geofences: ReadonlyArray<Geofence> = [],
): void {
  const lines: string[] = [];

  if (report.mode === "daily") {
    lines.push(
      "Fleet Daily Report (IST),Date,Total Vehicles,Active Vehicles,Total Distance (km),Total Trips,Total Stops,Moving Time,Stopped Time,Fuel (L),Fuel Cost (INR),Maint Cost (INR)",
      [
        "Fleet Summary",
        escapeCsvCell(report.fromDate),
        report.fleetSummary.totalVehicles,
        report.fleetSummary.vehiclesWithActivity,
        report.fleetSummary.totalDistanceKm.toFixed(2),
        report.fleetSummary.totalTrips,
        report.fleetSummary.totalStops,
        escapeCsvCell(formatDuration(report.fleetSummary.totalMovingDurationSec)),
        escapeCsvCell(formatDuration(report.fleetSummary.totalStoppedDurationSec)),
        report.fleetSummary.totalFuelLiters.toFixed(2),
        report.fleetSummary.totalFuelCost.toFixed(2),
        report.fleetSummary.totalMaintenanceCost.toFixed(2),
      ].join(","),
      "",
      "Vehicle #,Vehicle Name,Controller,Status,Distance (km),Trips,Stops,Max Speed (km/h),Avg Speed (km/h),Moving Time,Stopped Time,First Point (IST),Last Point (IST)",
    );

    for (const v of report.vehicles) {
      lines.push(
        [
          escapeCsvCell(v.vehicleNumber),
          escapeCsvCell(v.vehicleName),
          escapeCsvCell(v.deviceName ?? v.deviceId ?? "Unassigned"),
          escapeCsvCell(v.status),
          v.totals.distanceKm.toFixed(2),
          v.totals.trips,
          v.totals.stops,
          v.totals.maxSpeedKmh.toFixed(1),
          v.totals.avgMovingSpeedKmh.toFixed(1),
          escapeCsvCell(formatDuration(v.totals.movingDurationSec)),
          escapeCsvCell(formatDuration(v.totals.stoppedDurationSec)),
          escapeCsvCell(formatIst(v.summary?.startTime ?? null, timeFormat)),
          escapeCsvCell(formatIst(v.summary?.endTime ?? null, timeFormat)),
        ].join(","),
      );
    }

    // Include trip and stop detail sections when inspecting 1 or a few vehicles
    if (report.vehicles.length === 1) {
      const v = report.vehicles[0];
      if (v.trips && v.trips.length > 0) {
        lines.push(
          "",
          "Trip #,Start (IST),End (IST),Distance (km),Avg Speed (km/h),Max Speed (km/h),Moving Time,Stopped Time,Stops",
          ...v.trips.map((t) =>
            [
              t.tripNumber,
              escapeCsvCell(formatIst(t.startTime, timeFormat)),
              escapeCsvCell(formatIst(t.endTime, timeFormat)),
              t.distanceKm.toFixed(2),
              t.avgSpeedKmh.toFixed(1),
              t.maxSpeedKmh.toFixed(1),
              escapeCsvCell(formatDuration(t.movingDurationSec)),
              escapeCsvCell(formatDuration(t.stoppedDurationSec)),
              t.stops.length,
            ].join(","),
          ),
        );
      }
      if (v.stops && v.stops.length > 0) {
        lines.push(
          "",
          "Stop #,Arrival (IST),Departure (IST),Halt Duration,Zone,Latitude,Longitude",
          ...v.stops.map((s, idx) => {
            const zone =
              s.zoneName ??
              (geofences.length > 0
                ? findMatchingGeofenceName(s.latitude, s.longitude, geofences)
                : null) ??
              "--";
            return [
              `P${idx + 1}`,
              escapeCsvCell(formatIst(s.startTime, timeFormat)),
              escapeCsvCell(formatIst(s.endTime, timeFormat)),
              escapeCsvCell(formatDuration(s.durationSec)),
              escapeCsvCell(zone),
              s.latitude.toFixed(6),
              s.longitude.toFixed(6),
            ].join(",");
          }),
        );
      }
    }

    downloadCsvLines(lines, `fleet-daily-report-${report.fromDate}.csv`);
    return;
  }

  if (report.mode === "range") {
    lines.push(
      "Vehicle #,Vehicle Name,Date (IST),Distance (km),Trips,Stops,Moving Time,Stopped Time,Avg Speed (km/h),Max Speed (km/h),Fuel (L),Fuel Cost (INR),Maint Cost (INR)",
    );
    for (const v of report.vehicles) {
      for (const d of v.dailyRows ?? []) {
        lines.push(
          [
            escapeCsvCell(v.vehicleNumber),
            escapeCsvCell(v.vehicleName),
            escapeCsvCell(d.date),
            d.distanceKm.toFixed(2),
            d.trips,
            d.stops,
            escapeCsvCell(formatDuration(d.movingDurationSec)),
            escapeCsvCell(formatDuration(d.stoppedDurationSec)),
            d.avgMovingSpeedKmh.toFixed(1),
            d.maxSpeedKmh.toFixed(1),
            d.fuelLiters.toFixed(2),
            d.fuelCost.toFixed(2),
            d.maintenanceCost.toFixed(2),
          ].join(","),
        );
      }
    }
    downloadCsvLines(
      lines,
      `fleet-range-report-${report.fromDate}-to-${report.toDate}.csv`,
    );
    return;
  }

  if (report.mode === "monthly") {
    lines.push(
      "Vehicle #,Vehicle Name,Month (IST),Distance (km),Active Days,Trips,Stops,Fuel (L),Fuel Cost (INR),Avg km/L,Maint Cost (INR),Service Count",
    );
    for (const v of report.vehicles) {
      for (const m of v.monthlyRows ?? []) {
        lines.push(
          [
            escapeCsvCell(v.vehicleNumber),
            escapeCsvCell(v.vehicleName),
            escapeCsvCell(m.month),
            m.distanceKm.toFixed(2),
            m.activeDays,
            m.trips,
            m.stops,
            m.fuelLiters.toFixed(2),
            m.fuelCost.toFixed(2),
            m.avgKmPerLiter !== null ? m.avgKmPerLiter.toFixed(2) : "--",
            m.maintenanceCost.toFixed(2),
            m.maintenanceCount,
          ].join(","),
        );
      }
    }
    downloadCsvLines(
      lines,
      `fleet-monthly-report-${report.fromDate.slice(0, 7)}-to-${report.toDate.slice(0, 7)}.csv`,
    );
    return;
  }

  // yearly
  lines.push(
    "Vehicle #,Vehicle Name,Year (IST),Distance (km),Active Days,Trips,Stops,Fuel (L),Fuel Cost (INR),Avg km/L,Maint Cost (INR),Service Count",
  );
  const yr = report.year ?? report.fromDate.slice(0, 4);
  for (const v of report.vehicles) {
    lines.push(
      [
        escapeCsvCell(v.vehicleNumber),
        escapeCsvCell(v.vehicleName),
        escapeCsvCell(yr),
        v.totals.distanceKm.toFixed(2),
        v.totals.activeDays,
        v.totals.trips,
        v.totals.stops,
        v.totals.fuelLiters.toFixed(2),
        v.totals.fuelCost.toFixed(2),
        v.totals.avgKmPerLiter !== null ? v.totals.avgKmPerLiter.toFixed(2) : "--",
        v.totals.maintenanceCost.toFixed(2),
        v.totals.maintenanceCount,
      ].join(","),
    );
  }
  downloadCsvLines(lines, `fleet-yearly-report-${yr}.csv`);
}

export function exportSingleVehicleAnalyticsCsv(
  vehicleReport: MultiPeriodVehicleReport,
  report: MultiPeriodAnalyticsResponse,
  timeFormat: TimeFormat,
  geofences: ReadonlyArray<Geofence> = [],
): void {
  exportMultiPeriodAnalyticsCsv(
    { ...report, vehicles: [vehicleReport] },
    timeFormat,
    geofences,
  );
}

export function findMatchingGeofenceName(
  latitude: number,
  longitude: number,
  geofences: ReadonlyArray<Geofence>,
): string | null {
  for (const fence of geofences) {
    if (
      haversineMeters(
        { latitude, longitude },
        { latitude: fence.latitude, longitude: fence.longitude },
      ) <= fence.radiusMeters
    ) {
      return fence.name;
    }
  }
  return null;
}

export function exportFleetDailyReportCsv(
  report: FleetDailyReportResponse,
  timeFormat: TimeFormat,
): void {
  const lines: string[] = [
    "Fleet Daily Report (IST),Date,Total Vehicles,Active Vehicles,Total Distance (km),Total Trips,Total Stops,Moving Time,Stopped Time",
    [
      "Fleet Summary",
      escapeCsvCell(report.date),
      report.fleetSummary.totalVehicles,
      report.fleetSummary.vehiclesWithActivity,
      report.fleetSummary.totalDistanceKm.toFixed(2),
      report.fleetSummary.totalTrips,
      report.fleetSummary.totalStops,
      escapeCsvCell(formatDuration(report.fleetSummary.totalMovingDurationSec)),
      escapeCsvCell(formatDuration(report.fleetSummary.totalStoppedDurationSec)),
    ].join(","),
    "",
    "Vehicle #,Vehicle Name,Controller,Status,Distance (km),Trips,Stops,Max Speed (km/h),Avg Speed (km/h),Moving Time,Stopped Time,First Point (IST),Last Point (IST)",
  ];

  for (const v of report.vehicles) {
    lines.push(
      [
        escapeCsvCell(v.vehicleNumber),
        escapeCsvCell(v.vehicleName),
        escapeCsvCell(v.deviceName ?? v.deviceId ?? "Unassigned"),
        escapeCsvCell(v.status),
        v.summary.totalDistanceKm.toFixed(2),
        v.trips.length,
        v.stops.length,
        v.summary.maxSpeedKmh.toFixed(1),
        v.summary.avgMovingSpeedKmh.toFixed(1),
        escapeCsvCell(formatDuration(v.summary.movingDurationSec)),
        escapeCsvCell(formatDuration(v.summary.stoppedDurationSec)),
        escapeCsvCell(formatIst(v.summary.startTime, timeFormat)),
        escapeCsvCell(formatIst(v.summary.endTime, timeFormat)),
      ].join(","),
    );
  }

  const blob = new Blob([lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `fleet-daily-report-${report.date}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function haversineMeters(
  a: Pick<HistoryPoint, "latitude" | "longitude">,
  b: Pick<HistoryPoint, "latitude" | "longitude">,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

export function computeCumulativeDistancesKm(
  points: ReadonlyArray<Pick<HistoryPoint, "latitude" | "longitude">>,
): number[] {
  if (points.length === 0) {
    return [];
  }
  const cumulative: number[] = [0];
  let totalMeters = 0;
  for (let i = 1; i < points.length; i++) {
    totalMeters += haversineMeters(points[i - 1], points[i]);
    cumulative.push(totalMeters / 1000);
  }
  return cumulative;
}

export function mergeLocationUpdate(
  vehicles: LiveVehicle[],
  update: LocationUpdatePayload,
  nowMs: number = Date.now(),
): LiveVehicle[] {
  const incomingTs = Date.parse(update.deviceTimestamp);
  const idx = vehicles.findIndex((v) => v.vehicleId === update.vehicleId);
  const computedStatus = computeVehicleStatus(update.receivedAt, nowMs);

  if (idx === -1) {
    return [
      ...vehicles,
      {
        vehicleId: update.vehicleId,
        vehicleNumber: update.vehicleNumber,
        vehicleName: update.vehicleName,
        vehicleType: "",
        deviceId: update.deviceId,
        deviceName: update.deviceName,
        latitude: update.latitude,
        longitude: update.longitude,
        speed: update.speed,
        deviceTimestamp: update.deviceTimestamp,
        receivedAt: update.receivedAt,
        status: computedStatus,
      },
    ];
  }

  const existing = vehicles[idx];
  const existingTs = existing.deviceTimestamp
    ? Date.parse(existing.deviceTimestamp)
    : Number.NaN;

  // Ignore delayed/out-of-order packets so newer positions are never overwritten.
  if (!Number.isNaN(existingTs) && !Number.isNaN(incomingTs) && incomingTs < existingTs) {
    return vehicles;
  }

  const next = vehicles.slice();
  next[idx] = {
    ...existing,
    vehicleNumber: update.vehicleNumber,
    vehicleName: update.vehicleName,
    deviceId: update.deviceId,
    deviceName: update.deviceName,
    latitude: update.latitude,
    longitude: update.longitude,
    speed: update.speed,
    deviceTimestamp: update.deviceTimestamp,
    receivedAt: update.receivedAt,
    status: computedStatus,
  };
  return next;
}
