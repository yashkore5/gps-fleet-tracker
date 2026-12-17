import axios from "axios";
import {
  AlertCircle,
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronRight,
  Crosshair,
  ExternalLink,
  FileBarChart2,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  MapPin,
  Printer,
  RefreshCw,
  Route,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  downloadFleetReportExport,
  fetchMultiPeriodAnalytics,
} from "../api/tracking";
import {
  findMatchingGeofenceName,
  formatDuration,
  formatIst,
  formatIstReadableDate,
  formatIstReadableMonth,
  formatIstTime,
  getIstDateString,
  getVehicleCostPerKm,
  getVehicleDisplayLabel,
  getVehicleTotalCost,
  isNonEmptyDailyRow,
  isNonEmptyMonthlyRow,
} from "../lib/fleet";
import type {
  Geofence,
  LiveVehicle,
  MultiPeriodAnalyticsResponse,
  ReportPeriodMode,
  TimeFormat,
  VehicleStatus,
} from "../types/tracking";
import { ReportCharts } from "./ReportCharts";

interface ReportsPanelProps {
  vehicles: LiveVehicle[];
  date: string;
  onDateChange: (date: string) => void;
  minStopSec: number;
  minTripBreakSec: number;
  timeFormat: TimeFormat;
  isLight: boolean;
  geofences: Geofence[];
  onViewVehicleRoute: (vehicleId: string, date: string) => void;
  onLocateStop: (vehicleId: string, date: string, stopIndex: number) => void;
}

const STATUS_BADGE: Record<
  VehicleStatus,
  { label: string; darkClass: string; lightClass: string }
> = {
  online: {
    label: "Online",
    darkClass: "bg-emerald-950/80 text-emerald-300 ring-1 ring-emerald-700/70",
    lightClass: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300",
  },
  delayed: {
    label: "Delayed",
    darkClass: "bg-amber-950/80 text-amber-300 ring-1 ring-amber-700/70",
    lightClass: "bg-amber-100 text-amber-800 ring-1 ring-amber-300",
  },
  offline: {
    label: "Offline",
    darkClass: "bg-rose-950/80 text-rose-300 ring-1 ring-rose-700/70",
    lightClass: "bg-rose-100 text-rose-800 ring-1 ring-rose-300",
  },
};

function getPrevMonthYm(todayIst: string): string {
  const [y, m] = todayIst.slice(0, 7).split("-").map(Number);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, "0")}`;
}

function getReadablePeriodTitle(report: MultiPeriodAnalyticsResponse): string {
  if (report.mode === "daily") {
    return formatIstReadableDate(report.fromDate);
  }
  if (report.mode === "range") {
    return `${formatIstReadableDate(report.fromDate)} – ${formatIstReadableDate(report.toDate)}`;
  }
  if (report.mode === "monthly") {
    return `${formatIstReadableMonth(report.fromDate.slice(0, 7))} – ${formatIstReadableMonth(report.toDate.slice(0, 7))}`;
  }
  const yr = report.year ?? report.fromDate.slice(0, 4);
  return `Year ${yr} (Jan – Dec ${yr})`;
}

const MODE_DISPLAY_TITLE: Record<ReportPeriodMode, string> = {
  daily: "Daily",
  range: "Range",
  monthly: "Monthly",
  yearly: "Yearly",
};

export function ReportsPanel({
  vehicles,
  date,
  onDateChange,
  minStopSec,
  minTripBreakSec,
  timeFormat,
  isLight,
  geofences,
  onViewVehicleRoute,
  onLocateStop,
}: ReportsPanelProps) {
  const todayIst = getIstDateString(0);
  const yesterdayIst = getIstDateString(-1);
  const sevenDaysAgoIst = getIstDateString(-6);
  const thisMonthYm = todayIst.slice(0, 7);
  const lastMonthYm = getPrevMonthYm(todayIst);
  const thisYear = todayIst.slice(0, 4);

  const [mode, setMode] = useState<ReportPeriodMode>("daily");
  const [rangeFrom, setRangeFrom] = useState<string>(sevenDaysAgoIst);
  const [rangeTo, setRangeTo] = useState<string>(todayIst);
  const [monthFrom, setMonthFrom] = useState<string>(`${thisYear}-01`);
  const [monthTo, setMonthTo] = useState<string>(thisMonthYm);
  const [year, setYear] = useState<string>(thisYear);

  const [selectedVehicleIds, setSelectedVehicleIds] = useState<string[]>([]);
  const [showVehicleFilter, setShowVehicleFilter] = useState(false);

  const [hideEmptyPeriods, setHideEmptyPeriods] = useState(true);
  const [showCharts, setShowCharts] = useState(false);
  const [perVehicleSheets, setPerVehicleSheets] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<"xlsx" | "csv" | null>(
    null,
  );

  const [report, setReport] = useState<MultiPeriodAnalyticsResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyWithActivity, setOnlyWithActivity] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const periodQueryParams = useMemo(
    () => ({
      mode,
      ...(mode === "daily" ? { date } : {}),
      ...(mode === "range" ? { from: rangeFrom, to: rangeTo } : {}),
      ...(mode === "monthly" ? { from: monthFrom, to: monthTo } : {}),
      ...(mode === "yearly" ? { year } : {}),
      ...(selectedVehicleIds.length > 0
        ? { vehicleIds: selectedVehicleIds }
        : {}),
      minStopSec,
      minTripBreakSec,
    }),
    [
      mode,
      date,
      rangeFrom,
      rangeTo,
      monthFrom,
      monthTo,
      year,
      selectedVehicleIds,
      minStopSec,
      minTripBreakSec,
    ],
  );

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchMultiPeriodAnalytics(periodQueryParams);
      setReport(data);
    } catch (err) {
      const msg = axios.isAxiosError(err)
        ? ((err.response?.data as { error?: string } | undefined)?.error ??
          err.message)
        : err instanceof Error
          ? err.message
          : "Failed to load fleet analytics report";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [periodQueryParams]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const filteredVehicles = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    return report.vehicles.filter((v) => {
      if (
        onlyWithActivity &&
        v.totals.trips === 0 &&
        v.totals.distanceKm === 0 &&
        v.totals.fuelLiters === 0 &&
        v.totals.maintenanceCost === 0
      ) {
        return false;
      }
      if (!q) return true;
      return (
        v.vehicleNumber.toLowerCase().includes(q) ||
        v.vehicleName.toLowerCase().includes(q) ||
        (v.deviceName ?? "").toLowerCase().includes(q) ||
        (v.deviceId ?? "").toLowerCase().includes(q)
      );
    });
  }, [report, searchQuery, onlyWithActivity]);

  const handleExport = async (format: "xlsx" | "csv") => {
    setExportingFormat(format);
    try {
      const exportVehicleIds =
        selectedVehicleIds.length > 0
          ? selectedVehicleIds
          : searchQuery.trim() || onlyWithActivity
            ? filteredVehicles.map((v) => v.vehicleId)
            : undefined;

      const filename = await downloadFleetReportExport({
        ...periodQueryParams,
        ...(exportVehicleIds ? { vehicleIds: exportVehicleIds } : {}),
        format,
        timeFormat,
        hideEmptyPeriods,
        perVehicleSheets: format === "xlsx" ? perVehicleSheets : false,
      });
      toast.success(`Downloaded ${filename}`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : `Failed to export ${format}`;
      toast.error(msg);
    } finally {
      setExportingFormat(null);
    }
  };

  const toggleExpand = (vehicleId: string) => {
    setExpandedIds((prev) => ({ ...prev, [vehicleId]: !prev[vehicleId] }));
  };

  const toggleVehicleId = (vehicleId: string) => {
    setSelectedVehicleIds((prev) =>
      prev.includes(vehicleId)
        ? prev.filter((id) => id !== vehicleId)
        : [...prev, vehicleId],
    );
  };

  const applyPreset = (
    preset:
      | "today"
      | "yesterday"
      | "last7"
      | "thisMonth"
      | "lastMonth"
      | "thisYear",
  ) => {
    if (preset === "today") {
      setMode("daily");
      onDateChange(todayIst);
    } else if (preset === "yesterday") {
      setMode("daily");
      onDateChange(yesterdayIst);
    } else if (preset === "last7") {
      setMode("range");
      setRangeFrom(sevenDaysAgoIst);
      setRangeTo(todayIst);
    } else if (preset === "thisMonth") {
      setMode("monthly");
      setMonthFrom(thisMonthYm);
      setMonthTo(thisMonthYm);
    } else if (preset === "lastMonth") {
      setMode("monthly");
      setMonthFrom(lastMonthYm);
      setMonthTo(lastMonthYm);
    } else {
      setMode("yearly");
      setYear(thisYear);
    }
  };

  const fleetTotalSpend = report
    ? (report.fleetSummary.totalCost ??
      report.fleetSummary.totalFuelCost +
        report.fleetSummary.totalMaintenanceCost)
    : 0;
  const fleetCostPerKm = report
    ? (report.fleetSummary.costPerKm ??
      (report.fleetSummary.totalDistanceKm > 0
        ? fleetTotalSpend / report.fleetSummary.totalDistanceKm
        : null))
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Screen Header & Controls (hidden in Print / Save PDF) */}
      <div className="print:hidden space-y-2.5 border-b border-[var(--fleet-border)] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileBarChart2 className="h-4 w-4 text-[var(--fleet-accent)]" />
            <div>
              <h1 className="text-base font-semibold tracking-tight">
                Fleet Reports
              </h1>
              <p className="text-[11px] text-[var(--fleet-text-muted)]">
                {report
                  ? `${getReadablePeriodTitle(report)} · IST`
                  : "Multi-period analytics · IST (Asia/Kolkata)"}
              </p>
            </div>
          </div>
        </div>

        {/* Export & Print Action Bar */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!report || loading || exportingFormat !== null}
            onClick={() => void handleExport("xlsx")}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--fleet-accent)] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[var(--fleet-accent-hover)] disabled:opacity-45"
          >
            {exportingFormat === "xlsx" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5" />
            )}
            Export Excel (.xlsx)
          </button>

          <button
            type="button"
            disabled={!report || loading || exportingFormat !== null}
            onClick={() => void handleExport("csv")}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--fleet-text)] transition hover:opacity-90 disabled:opacity-45"
          >
            {exportingFormat === "csv" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            Export CSV
          </button>

          <button
            type="button"
            disabled={!report || loading}
            onClick={() => window.print()}
            title="Print or Save as PDF"
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--fleet-text)] transition hover:opacity-90 disabled:opacity-45"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </button>
        </div>

        {/* Export & Display Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--fleet-text-muted)]">
          <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
            <input
              type="checkbox"
              checked={perVehicleSheets}
              onChange={(e) => setPerVehicleSheets(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--fleet-accent)]"
            />
            <span>Separate sheet per vehicle (.xlsx)</span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
            <input
              type="checkbox"
              checked={hideEmptyPeriods}
              onChange={(e) => setHideEmptyPeriods(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--fleet-accent)]"
            />
            <span>Hide Empty Periods</span>
          </label>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-4 gap-1 rounded-lg bg-[var(--fleet-bg)] p-1 ring-1 ring-[var(--fleet-border)]">
          {(
            [
              { id: "daily", label: "1 Day" },
              { id: "range", label: "Range" },
              { id: "monthly", label: "Monthly" },
              { id: "yearly", label: "Yearly" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                mode === tab.id
                  ? "bg-[var(--fleet-accent)] text-white"
                  : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Quick Presets */}
        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: "today", label: "Today" },
            { id: "yesterday", label: "Yesterday" },
            { id: "last7", label: "Last 7 Days" },
            { id: "thisMonth", label: "This Month" },
            { id: "lastMonth", label: "Last Month" },
            { id: "thisYear", label: "This Year" },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() =>
                applyPreset(
                  p.id as
                    | "today"
                    | "yesterday"
                    | "last7"
                    | "thisMonth"
                    | "lastMonth"
                    | "thisYear",
                )
              }
              className="rounded-md border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-2 py-0.5 text-[10px] font-medium text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Period Date Controls */}
        <div className="flex items-center gap-1.5">
          {mode === "daily" ? (
            <div className="relative flex-1">
              <Calendar className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fleet-text-muted)]" />
              <input
                type="date"
                value={date}
                onChange={(e) => onDateChange(e.target.value)}
                aria-label="Fleet report IST date"
                className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] py-1.5 pr-2 pl-8 text-xs text-[var(--fleet-text)] focus:border-[var(--fleet-accent)] focus:outline-none"
              />
            </div>
          ) : mode === "range" ? (
            <div className="grid flex-1 grid-cols-2 gap-1.5">
              <input
                type="date"
                value={rangeFrom}
                onChange={(e) => setRangeFrom(e.target.value)}
                aria-label="Range from date"
                className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1.5 text-xs text-[var(--fleet-text)] focus:outline-none"
              />
              <input
                type="date"
                value={rangeTo}
                onChange={(e) => setRangeTo(e.target.value)}
                aria-label="Range to date"
                className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1.5 text-xs text-[var(--fleet-text)] focus:outline-none"
              />
            </div>
          ) : mode === "monthly" ? (
            <div className="grid flex-1 grid-cols-2 gap-1.5">
              <input
                type="month"
                value={monthFrom}
                onChange={(e) => setMonthFrom(e.target.value)}
                aria-label="From month"
                className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1.5 text-xs text-[var(--fleet-text)] focus:outline-none"
              />
              <input
                type="month"
                value={monthTo}
                onChange={(e) => setMonthTo(e.target.value)}
                aria-label="To month"
                className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1.5 text-xs text-[var(--fleet-text)] focus:outline-none"
              />
            </div>
          ) : (
            <select
              value={year}
              onChange={(e) => setYear(e.target.value)}
              aria-label="Report year"
              className="flex-1 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2.5 py-1.5 text-xs text-[var(--fleet-text)] focus:outline-none"
            >
              {[0, 1, 2, 3].map((offset) => {
                const yr = String(Number(thisYear) - offset);
                return (
                  <option key={yr} value={yr}>
                    Year {yr} (Jan – Dec IST)
                  </option>
                );
              })}
            </select>
          )}

          <button
            type="button"
            onClick={() => void loadReport()}
            disabled={loading}
            title="Refresh report"
            aria-label="Refresh fleet report"
            className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-1.5 text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
          </button>
        </div>

        {/* Search + Vehicle Filter */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fleet-text-muted)]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search vehicle..."
              aria-label="Filter fleet report"
              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] py-1.5 pr-2.5 pl-8 text-xs text-[var(--fleet-text)] placeholder:text-[var(--fleet-text-muted)] focus:border-[var(--fleet-accent)] focus:outline-none"
            />
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowVehicleFilter((s) => !s)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium ${
                selectedVehicleIds.length > 0
                  ? "border-[var(--fleet-accent)] bg-[var(--fleet-accent-soft)] text-[var(--fleet-accent)]"
                  : "border-[var(--fleet-border)] bg-[var(--fleet-bg)] text-[var(--fleet-text-muted)]"
              }`}
            >
              <Filter className="h-3 w-3" />
              {selectedVehicleIds.length === 0
                ? "All Vehicles"
                : `${selectedVehicleIds.length} Selected`}
            </button>

            {showVehicleFilter ? (
              <div className="absolute right-0 z-30 mt-1 max-h-60 w-60 overflow-y-auto rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-surface)] p-2 text-xs shadow-xl">
                <div className="mb-1.5 flex items-center justify-between border-b border-[var(--fleet-border)] pb-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSelectedVehicleIds([])}
                    className="font-medium text-[var(--fleet-accent)] hover:underline"
                  >
                    All Vehicles
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowVehicleFilter(false)}
                    className="text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
                  >
                    Done
                  </button>
                </div>
                <div className="space-y-1">
                  {vehicles.map((v) => (
                    <label
                      key={v.vehicleId}
                      className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-[var(--fleet-surface-alt)]"
                    >
                      <input
                        type="checkbox"
                        checked={selectedVehicleIds.includes(v.vehicleId)}
                        onChange={() => toggleVehicleId(v.vehicleId)}
                        className="h-3.5 w-3.5 accent-[var(--fleet-accent)]"
                      />
                      <span className="truncate">
                        {v.vehicleNumber} ({v.vehicleName})
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1.5 text-[11px] text-[var(--fleet-text-muted)] select-none">
            <input
              type="checkbox"
              checked={onlyWithActivity}
              onChange={(e) => setOnlyWithActivity(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--fleet-accent)]"
            />
            Active
          </label>
        </div>
      </div>

      {/* Main Scrollable Content (expands cleanly in Print / PDF) */}
      <div className="print-report-scroll flex-1 space-y-3 overflow-y-auto p-3.5">
        {report ? (
          <div className="hidden border-b-2 border-slate-800 pb-3 print:block">
            <div className="flex items-baseline justify-between">
              <h1 className="text-xl font-bold text-slate-900">
                GPS Fleet Analytics Report — {MODE_DISPLAY_TITLE[report.mode]}
              </h1>
              <span className="text-xs text-slate-600">
                Timezone: Asia/Kolkata (IST)
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-6 text-xs text-slate-700">
              <span>
                <strong>Period:</strong> {getReadablePeriodTitle(report)}
              </span>
              <span>
                <strong>Generated:</strong>{" "}
                {formatIst(new Date().toISOString(), timeFormat)}
              </span>
              <span>
                <strong>Vehicles:</strong> {filteredVehicles.length} shown (
                {report.fleetSummary.vehiclesWithActivity}/
                {report.fleetSummary.totalVehicles} active)
              </span>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {loading && !report ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-[var(--fleet-text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--fleet-accent)]" />
            <span>Aggregating fleet telemetry &amp; operations...</span>
          </div>
        ) : report ? (
          <>
            {/* Fleet KPI Row 1 */}
            <div className="print-avoid-break grid grid-cols-4 gap-2">
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2">
                <div className="text-[10px] text-[var(--fleet-text-muted)]">
                  Distance
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {report.fleetSummary.totalDistanceKm.toFixed(1)} km
                </div>
              </div>
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2">
                <div className="text-[10px] text-[var(--fleet-text-muted)]">
                  Trips
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {report.fleetSummary.totalTrips}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2">
                <div className="text-[10px] text-[var(--fleet-text-muted)]">
                  {mode === "daily" ? "Stops" : "Fuel"}
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {mode === "daily"
                    ? report.fleetSummary.totalStops
                    : `${report.fleetSummary.totalFuelLiters.toFixed(1)} L`}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2">
                <div className="text-[10px] text-[var(--fleet-text-muted)]">
                  Active
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {report.fleetSummary.vehiclesWithActivity}/
                  {report.fleetSummary.totalVehicles}
                </div>
              </div>
            </div>

            {/* Fleet KPI Row 2 (Fuel, Maint, Avg km/L, Total Spend, Cost/km across ALL modes including Daily) */}
            <div className="print-avoid-break grid grid-cols-4 gap-2 text-[11px]">
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1.5">
                <span className="text-[10px] text-[var(--fleet-text-muted)]">
                  Fuel ({report.fleetSummary.totalFuelLiters.toFixed(1)} L)
                </span>
                <div className="font-semibold">
                  ₹
                  {Math.round(
                    report.fleetSummary.totalFuelCost,
                  ).toLocaleString("en-IN")}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1.5">
                <span className="text-[10px] text-[var(--fleet-text-muted)]">
                  Maint ({report.fleetSummary.totalMaintenanceCount})
                </span>
                <div className="font-semibold">
                  ₹
                  {Math.round(
                    report.fleetSummary.totalMaintenanceCost,
                  ).toLocaleString("en-IN")}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1.5">
                <span className="text-[10px] text-[var(--fleet-text-muted)]">
                  Avg km/L
                </span>
                <div className="font-semibold text-emerald-500">
                  {report.fleetSummary.avgKmPerLiter !== null
                    ? report.fleetSummary.avgKmPerLiter.toFixed(2)
                    : "--"}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1.5">
                <span className="text-[10px] text-[var(--fleet-text-muted)]">
                  Spend / km
                </span>
                <div className="font-semibold">
                  ₹{Math.round(fleetTotalSpend).toLocaleString("en-IN")}
                  {fleetCostPerKm !== null ? ` (₹${fleetCostPerKm.toFixed(1)})` : ""}
                </div>
              </div>
            </div>

            {/* Collapsible Analytics Graphs */}
            {filteredVehicles.length > 0 ? (
              <div>
                <button
                  type="button"
                  onClick={() => setShowCharts((s) => !s)}
                  aria-expanded={showCharts}
                  className="print:hidden flex w-full items-center justify-between rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-3 py-2 text-xs font-medium text-[var(--fleet-text)] transition hover:border-[var(--fleet-accent)]/60"
                >
                  <span className="inline-flex items-center gap-2">
                    <BarChart3 className="h-3.5 w-3.5 text-[var(--fleet-accent)]" />
                    <span>Analytics Graphs</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--fleet-text-muted)]">
                    <span>{showCharts ? "Hide" : "Show"}</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform duration-200 ${
                        showCharts ? "rotate-180" : ""
                      }`}
                    />
                  </span>
                </button>

                <div
                  className={`grid transition-all duration-200 ease-out ${
                    showCharts
                      ? "mt-2.5 grid-rows-[1fr] opacity-100"
                      : "grid-rows-[0fr] opacity-0"
                  }`}
                >
                  <div className="min-h-0 overflow-hidden">
                    {showCharts ? (
                      <ReportCharts
                        report={report}
                        vehicles={filteredVehicles}
                        hideEmptyPeriods={hideEmptyPeriods}
                        isLight={isLight}
                      />
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Print-Only Complete Vehicle Scorecard Table */}
            {filteredVehicles.length > 0 ? (
              <div className="print-avoid-break hidden rounded-lg border border-slate-300 p-2 print:block">
                <h2 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                  Vehicle Scorecard
                </h2>
                <table className="w-full border-collapse text-left text-[10px]">
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-100 text-slate-700">
                      <th className="px-1.5 py-1">Vehicle</th>
                      <th className="px-1.5 py-1 text-right">Dist (km)</th>
                      <th className="px-1.5 py-1 text-right">Trips</th>
                      <th className="px-1.5 py-1 text-right">Stops</th>
                      <th className="px-1.5 py-1 text-right">Fuel (L)</th>
                      <th className="px-1.5 py-1 text-right">Fuel (₹)</th>
                      <th className="px-1.5 py-1 text-right">km/L</th>
                      <th className="px-1.5 py-1 text-right">Maint (₹)</th>
                      <th className="px-1.5 py-1 text-right">Total (₹)</th>
                      <th className="px-1.5 py-1 text-right">₹/km</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredVehicles.map((v) => {
                      const totalSpend = getVehicleTotalCost(v.totals);
                      const costKm = getVehicleCostPerKm(v.totals);
                      return (
                        <tr
                          key={`print-sc-${v.vehicleId}`}
                          className="border-b border-slate-200"
                        >
                          <td className="px-1.5 py-1 font-medium">
                            {v.vehicleNumber} — {v.vehicleName}
                          </td>
                          <td className="px-1.5 py-1 text-right">
                            {v.totals.distanceKm.toFixed(2)}
                          </td>
                          <td className="px-1.5 py-1 text-right">
                            {v.totals.trips}
                          </td>
                          <td className="px-1.5 py-1 text-right">
                            {v.totals.stops}
                          </td>
                          <td className="px-1.5 py-1 text-right">
                            {v.totals.fuelLiters.toFixed(1)}
                          </td>
                          <td className="px-1.5 py-1 text-right">
                            ₹{Math.round(v.totals.fuelCost).toLocaleString("en-IN")}
                          </td>
                          <td className="px-1.5 py-1 text-right">
                            {v.totals.avgKmPerLiter !== null
                              ? v.totals.avgKmPerLiter.toFixed(2)
                              : "--"}
                          </td>
                          <td className="px-1.5 py-1 text-right">
                            ₹
                            {Math.round(
                              v.totals.maintenanceCost,
                            ).toLocaleString("en-IN")}
                          </td>
                          <td className="px-1.5 py-1 text-right font-semibold">
                            ₹{Math.round(totalSpend).toLocaleString("en-IN")}
                          </td>
                          <td className="px-1.5 py-1 text-right">
                            {costKm !== null ? `₹${costKm.toFixed(2)}` : "--"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}

            {/* Bifurcated Per-Vehicle Cards */}
            {filteredVehicles.length === 0 ? (
              <div className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-4 py-8 text-center text-xs text-[var(--fleet-text-muted)]">
                No vehicles match the current filters.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredVehicles.map((v) => {
                  const isExpanded = Boolean(expandedIds[v.vehicleId]);
                  const { primary, secondary } = getVehicleDisplayLabel(v);
                  const badge = STATUS_BADGE[v.status];
                  const totalSpend = getVehicleTotalCost(v.totals);
                  const costPerKm = getVehicleCostPerKm(v.totals);

                  const visibleDailyRows =
                    mode === "range"
                      ? (v.dailyRows ?? []).filter(
                          (row) => !hideEmptyPeriods || isNonEmptyDailyRow(row),
                        )
                      : [];
                  const visibleMonthlyRows =
                    mode === "monthly"
                      ? (v.monthlyRows ?? []).filter(
                          (row) =>
                            !hideEmptyPeriods || isNonEmptyMonthlyRow(row),
                        )
                      : [];

                  return (
                    <div
                      key={v.vehicleId}
                      className={`${
                        !isExpanded || mode === "yearly"
                          ? "print-avoid-break "
                          : ""
                      }overflow-hidden rounded-xl border border-[var(--fleet-border)] border-l-4 border-l-[var(--fleet-accent)] bg-[var(--fleet-bg)] print:overflow-visible`}
                    >
                      <div className="flex items-start justify-between gap-2 bg-[var(--fleet-surface-alt)]/50 p-3">
                        <button
                          type="button"
                          onClick={() => toggleExpand(v.vehicleId)}
                          className="flex min-w-0 flex-1 items-start gap-2 text-left"
                        >
                          {mode !== "yearly" ? (
                            isExpanded ? (
                              <ChevronDown className="print:hidden mt-0.5 h-4 w-4 shrink-0 text-[var(--fleet-text-muted)]" />
                            ) : (
                              <ChevronRight className="print:hidden mt-0.5 h-4 w-4 shrink-0 text-[var(--fleet-text-muted)]" />
                            )
                          ) : null}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-semibold">
                                {primary}
                              </span>
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                                  isLight ? badge.lightClass : badge.darkClass
                                }`}
                              >
                                {badge.label}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-[var(--fleet-text-muted)]">
                              {secondary ? `${secondary} · ` : ""}
                              {v.totals.distanceKm.toFixed(2)} km ·{" "}
                              {v.totals.trips} trips
                              {mode === "daily"
                                ? ` · ${v.totals.stops} stops`
                                : ` · ${v.totals.activeDays}d`}
                              {v.totals.fuelLiters > 0
                                ? ` · ${v.totals.fuelLiters.toFixed(1)}L`
                                : ""}
                              {totalSpend > 0
                                ? ` · ₹${Math.round(totalSpend).toLocaleString("en-IN")}`
                                : ""}
                            </div>
                          </div>
                        </button>

                        {mode === "daily" ? (
                          <button
                            type="button"
                            onClick={() =>
                              onViewVehicleRoute(v.vehicleId, report.fromDate)
                            }
                            className="print:hidden inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--fleet-accent-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--fleet-accent)] ring-1 ring-[var(--fleet-accent-ring)] transition hover:opacity-90"
                          >
                            <ExternalLink className="h-3 w-3" />
                            View Route
                          </button>
                        ) : null}
                      </div>

                      {mode === "yearly" ? (
                        <div className="grid grid-cols-4 gap-1.5 border-t border-[var(--fleet-border)] px-3 py-2 text-[11px]">
                          <div>
                            <span className="text-[10px] text-[var(--fleet-text-muted)]">
                              Fuel
                            </span>
                            <div className="font-semibold">
                              {v.totals.fuelLiters.toFixed(1)} L / ₹
                              {Math.round(v.totals.fuelCost).toLocaleString("en-IN")}
                            </div>
                          </div>
                          <div>
                            <span className="text-[10px] text-[var(--fleet-text-muted)]">
                              Avg km/L
                            </span>
                            <div className="font-semibold text-emerald-500">
                              {v.totals.avgKmPerLiter !== null
                                ? `${v.totals.avgKmPerLiter.toFixed(2)}`
                                : "--"}
                            </div>
                          </div>
                          <div>
                            <span className="text-[10px] text-[var(--fleet-text-muted)]">
                              Maint
                            </span>
                            <div className="font-semibold">
                              ₹
                              {Math.round(
                                v.totals.maintenanceCost,
                              ).toLocaleString("en-IN")}{" "}
                              ({v.totals.maintenanceCount})
                            </div>
                          </div>
                          <div>
                            <span className="text-[10px] text-[var(--fleet-text-muted)]">
                              Spend / km
                            </span>
                            <div className="font-semibold">
                              ₹{Math.round(totalSpend).toLocaleString("en-IN")}
                              {costPerKm !== null ? ` (₹${costPerKm.toFixed(2)})` : ""}
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {isExpanded && mode === "daily" ? (
                        <div className="space-y-2.5 border-t border-[var(--fleet-border)] p-3 text-xs">
                          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                            <div className="rounded bg-[var(--fleet-surface)] px-2 py-1.5">
                              <span className="text-[10px] text-[var(--fleet-text-muted)]">
                                Drive Time
                              </span>
                              <div className="font-semibold text-emerald-500">
                                {formatDuration(v.totals.movingDurationSec)}
                              </div>
                            </div>
                            <div className="rounded bg-[var(--fleet-surface)] px-2 py-1.5">
                              <span className="text-[10px] text-[var(--fleet-text-muted)]">
                                Stop Time
                              </span>
                              <div className="font-semibold text-amber-500">
                                {formatDuration(v.totals.stoppedDurationSec)}
                              </div>
                            </div>
                            <div className="rounded bg-[var(--fleet-surface)] px-2 py-1.5">
                              <span className="text-[10px] text-[var(--fleet-text-muted)]">
                                Max / Avg
                              </span>
                              <div className="font-semibold">
                                {Math.round(v.totals.maxSpeedKmh)} /{" "}
                                {Math.round(v.totals.avgMovingSpeedKmh)} km/h
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                            <div className="rounded bg-[var(--fleet-surface)] px-2 py-1.5">
                              <span className="text-[10px] text-[var(--fleet-text-muted)]">
                                Fuel ({v.totals.fuelLiters.toFixed(1)} L)
                              </span>
                              <div className="font-semibold">
                                ₹
                                {Math.round(v.totals.fuelCost).toLocaleString(
                                  "en-IN",
                                )}
                              </div>
                            </div>
                            <div className="rounded bg-[var(--fleet-surface)] px-2 py-1.5">
                              <span className="text-[10px] text-[var(--fleet-text-muted)]">
                                Maint ({v.totals.maintenanceCount})
                              </span>
                              <div className="font-semibold">
                                ₹
                                {Math.round(
                                  v.totals.maintenanceCost,
                                ).toLocaleString("en-IN")}
                              </div>
                            </div>
                            <div className="rounded bg-[var(--fleet-surface)] px-2 py-1.5">
                              <span className="text-[10px] text-[var(--fleet-text-muted)]">
                                Total Spend
                              </span>
                              <div className="font-semibold">
                                ₹{Math.round(totalSpend).toLocaleString("en-IN")}
                              </div>
                            </div>
                            <div className="rounded bg-[var(--fleet-surface)] px-2 py-1.5">
                              <span className="text-[10px] text-[var(--fleet-text-muted)]">
                                Cost / km
                              </span>
                              <div className="font-semibold">
                                {costPerKm !== null
                                  ? `₹${costPerKm.toFixed(2)}`
                                  : "--"}
                              </div>
                            </div>
                          </div>

                          {(v.trips?.length ?? 0) === 0 &&
                          (v.stops?.length ?? 0) === 0 ? (
                            <div className="text-[11px] text-[var(--fleet-text-muted)]">
                              No trips or qualifying stops recorded on{" "}
                              {formatIstReadableDate(report.fromDate)}.
                            </div>
                          ) : null}

                          {v.trips && v.trips.length > 0 ? (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1 text-[10px] font-semibold tracking-wide text-[var(--fleet-text-muted)] uppercase">
                                <Route className="h-3 w-3" />
                                Trips — {v.vehicleName} ({v.vehicleNumber}) (
                                {v.trips.length})
                              </div>
                              {v.trips.map((trip) => (
                                <div
                                  key={trip.tripNumber}
                                  className="print-avoid-break rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-2 text-[11px]"
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="font-semibold text-[var(--fleet-accent)]">
                                      Trip #{trip.tripNumber}
                                    </span>
                                    <span className="font-semibold">
                                      {trip.distanceKm.toFixed(2)} km
                                    </span>
                                  </div>
                                  <div className="mt-0.5 flex items-center justify-between text-[var(--fleet-text-muted)]">
                                    <span>
                                      {formatIstTime(trip.startTime, timeFormat)}{" "}
                                      → {formatIstTime(trip.endTime, timeFormat)}
                                    </span>
                                    <span>
                                      Avg {Math.round(trip.avgSpeedKmh)} · Max{" "}
                                      {Math.round(trip.maxSpeedKmh)} km/h
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : null}

                          {v.stops && v.stops.length > 0 ? (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1 text-[10px] font-semibold tracking-wide text-[var(--fleet-text-muted)] uppercase">
                                <MapPin className="h-3 w-3" />
                                Stops — {v.vehicleName} ({v.vehicleNumber}) (
                                {v.stops.length})
                              </div>
                              {v.stops.map((stop, idx) => {
                                const zoneName =
                                  stop.zoneName ??
                                  findMatchingGeofenceName(
                                    stop.latitude,
                                    stop.longitude,
                                    geofences,
                                  );
                                return (
                                  <div
                                    key={`${stop.startTime}-${idx}`}
                                    className="print-avoid-break flex items-center justify-between gap-2 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-2 text-[11px]"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-semibold text-amber-500">
                                          P{idx + 1}
                                        </span>
                                        <span className="font-medium">
                                          {formatDuration(stop.durationSec)}
                                        </span>
                                        {zoneName ? (
                                          <span className="truncate rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-500">
                                            {zoneName}
                                          </span>
                                        ) : null}
                                      </div>
                                      <div className="mt-0.5 text-[10px] text-[var(--fleet-text-muted)]">
                                        {formatIstTime(stop.startTime, timeFormat)}{" "}
                                        –{" "}
                                        {formatIstTime(stop.endTime, timeFormat)}{" "}
                                        · {stop.latitude.toFixed(4)},{" "}
                                        {stop.longitude.toFixed(4)}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onLocateStop(
                                          v.vehicleId,
                                          report.fromDate,
                                          idx,
                                        )
                                      }
                                      title="Locate Stop on Route Map"
                                      className="print:hidden inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1 text-[10px] font-medium hover:border-[var(--fleet-accent)] hover:text-[var(--fleet-accent)]"
                                    >
                                      <Crosshair className="h-3 w-3" />
                                      Locate
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      {isExpanded && mode === "range" ? (
                        <div className="overflow-x-auto border-t border-[var(--fleet-border)] p-2.5 text-[11px] print:overflow-visible">
                          {visibleDailyRows.length === 0 ? (
                            <div className="py-2 text-center text-[var(--fleet-text-muted)]">
                              No activity, fuel, or maintenance recorded in this
                              range.
                            </div>
                          ) : (
                            <table className="w-full text-left">
                              <thead>
                                <tr className="border-b border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] text-[11px] font-semibold text-[var(--fleet-text)]">
                                  <th colSpan={6} className="px-1.5 py-1.5 text-left">
                                    {v.vehicleName} ({v.vehicleNumber}) — Daily Breakdown
                                  </th>
                                </tr>
                                <tr className="border-b border-[var(--fleet-border)] text-[10px] text-[var(--fleet-text-muted)]">
                                  <th className="py-1 pr-2">Date (IST)</th>
                                  <th className="py-1 pr-2">km</th>
                                  <th className="py-1 pr-2">Trips/Stops</th>
                                  <th className="py-1 pr-2">Drive</th>
                                  <th className="py-1 pr-2">Fuel</th>
                                  <th className="py-1">Maint</th>
                                </tr>
                              </thead>
                              <tbody>
                                {visibleDailyRows.map((row) => (
                                  <tr
                                    key={row.date}
                                    className="print-avoid-break border-b border-[var(--fleet-border)]/50 last:border-0"
                                  >
                                    <td className="py-1 pr-2 font-medium whitespace-nowrap">
                                      {formatIstReadableDate(row.date)}
                                    </td>
                                    <td className="py-1 pr-2">
                                      {row.distanceKm.toFixed(1)}
                                    </td>
                                    <td className="py-1 pr-2">
                                      {row.trips}/{row.stops}
                                    </td>
                                    <td className="py-1 pr-2">
                                      {formatDuration(row.movingDurationSec)}
                                    </td>
                                    <td className="py-1 pr-2">
                                      {row.fuelLiters > 0
                                        ? `${row.fuelLiters.toFixed(1)}L`
                                        : "--"}
                                    </td>
                                    <td className="py-1">
                                      {row.maintenanceCost > 0
                                        ? `₹${Math.round(row.maintenanceCost)}`
                                        : "--"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot>
                                <tr className="print-avoid-break border-t-2 border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)]/70 font-semibold">
                                  <td className="py-1.5 pr-2 whitespace-nowrap">
                                    Subtotal — {v.vehicleName} ({v.vehicleNumber})
                                  </td>
                                  <td className="py-1.5 pr-2">
                                    {v.totals.distanceKm.toFixed(1)}
                                  </td>
                                  <td className="py-1.5 pr-2">
                                    {v.totals.trips}/{v.totals.stops}
                                  </td>
                                  <td className="py-1.5 pr-2">
                                    {formatDuration(v.totals.movingDurationSec)}
                                  </td>
                                  <td className="py-1.5 pr-2">
                                    {v.totals.fuelLiters > 0
                                      ? `${v.totals.fuelLiters.toFixed(1)}L`
                                      : "--"}
                                  </td>
                                  <td className="py-1.5">
                                    {v.totals.maintenanceCost > 0
                                      ? `₹${Math.round(v.totals.maintenanceCost)}`
                                      : "--"}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          )}
                        </div>
                      ) : null}

                      {isExpanded && mode === "monthly" ? (
                        <div className="overflow-x-auto border-t border-[var(--fleet-border)] p-2.5 text-[11px] print:overflow-visible">
                          {visibleMonthlyRows.length === 0 ? (
                            <div className="py-2 text-center text-[var(--fleet-text-muted)]">
                              No activity, fuel, or maintenance recorded in
                              these months.
                            </div>
                          ) : (
                            <table className="w-full text-left">
                              <thead>
                                <tr className="border-b border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] text-[11px] font-semibold text-[var(--fleet-text)]">
                                  <th colSpan={6} className="px-1.5 py-1.5 text-left">
                                    {v.vehicleName} ({v.vehicleNumber}) — Monthly Breakdown
                                  </th>
                                </tr>
                                <tr className="border-b border-[var(--fleet-border)] text-[10px] text-[var(--fleet-text-muted)]">
                                  <th className="py-1 pr-2">Month</th>
                                  <th className="py-1 pr-2">km</th>
                                  <th className="py-1 pr-2">Days/Trips</th>
                                  <th className="py-1 pr-2">Fuel</th>
                                  <th className="py-1 pr-2">km/L</th>
                                  <th className="py-1">Maint</th>
                                </tr>
                              </thead>
                              <tbody>
                                {visibleMonthlyRows.map((row) => (
                                  <tr
                                    key={row.month}
                                    className="print-avoid-break border-b border-[var(--fleet-border)]/50 last:border-0"
                                  >
                                    <td className="py-1 pr-2 font-medium whitespace-nowrap">
                                      {formatIstReadableMonth(row.month)}
                                    </td>
                                    <td className="py-1 pr-2">
                                      {row.distanceKm.toFixed(1)}
                                    </td>
                                    <td className="py-1 pr-2">
                                      {row.activeDays}d / {row.trips}
                                    </td>
                                    <td className="py-1 pr-2">
                                      {row.fuelLiters > 0
                                        ? `${row.fuelLiters.toFixed(0)}L (₹${Math.round(row.fuelCost)})`
                                        : "--"}
                                    </td>
                                    <td className="py-1 pr-2 text-emerald-500">
                                      {row.avgKmPerLiter !== null
                                        ? row.avgKmPerLiter.toFixed(2)
                                        : "--"}
                                    </td>
                                    <td className="py-1">
                                      {row.maintenanceCost > 0
                                        ? `₹${Math.round(row.maintenanceCost)}`
                                        : "--"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot>
                                <tr className="print-avoid-break border-t-2 border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)]/70 font-semibold">
                                  <td className="py-1.5 pr-2 whitespace-nowrap">
                                    Subtotal — {v.vehicleName} ({v.vehicleNumber})
                                  </td>
                                  <td className="py-1.5 pr-2">
                                    {v.totals.distanceKm.toFixed(1)}
                                  </td>
                                  <td className="py-1.5 pr-2">
                                    {v.totals.activeDays}d / {v.totals.trips}
                                  </td>
                                  <td className="py-1.5 pr-2">
                                    {v.totals.fuelLiters > 0
                                      ? `${v.totals.fuelLiters.toFixed(0)}L (₹${Math.round(v.totals.fuelCost)})`
                                      : "--"}
                                  </td>
                                  <td className="py-1.5 pr-2 text-emerald-500">
                                    {v.totals.avgKmPerLiter !== null
                                      ? v.totals.avgKmPerLiter.toFixed(2)
                                      : "--"}
                                  </td>
                                  <td className="py-1.5">
                                    {v.totals.maintenanceCost > 0
                                      ? `₹${Math.round(v.totals.maintenanceCost)}`
                                      : "--"}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
