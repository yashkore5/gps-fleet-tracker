import axios from "axios";
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Download,
  ExternalLink,
  FileBarChart2,
  Filter,
  Loader2,
  MapPin,
  RefreshCw,
  Route,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchMultiPeriodAnalytics } from "../api/tracking";
import {
  exportMultiPeriodAnalyticsCsv,
  findMatchingGeofenceName,
  formatDuration,
  formatIstTime,
  getIstDateString,
  getVehicleDisplayLabel,
} from "../lib/fleet";
import type {
  Geofence,
  LiveVehicle,
  MultiPeriodAnalyticsResponse,
  ReportPeriodMode,
  TimeFormat,
  VehicleStatus,
} from "../types/tracking";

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

  const [report, setReport] = useState<MultiPeriodAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyWithActivity, setOnlyWithActivity] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchMultiPeriodAnalytics({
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
      });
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
  }, [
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
  ]);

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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2.5 border-b border-[var(--fleet-border)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileBarChart2 className="h-4 w-4 text-[var(--fleet-accent)]" />
            <div>
              <h1 className="text-base font-semibold tracking-tight">
                Fleet Reports
              </h1>
              <p className="text-[11px] text-[var(--fleet-text-muted)]">
                Multi-period analytics · IST (Asia/Kolkata)
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!report || loading}
            onClick={() =>
              report &&
              exportMultiPeriodAnalyticsCsv(report, timeFormat, geofences)
            }
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-2.5 py-1.5 text-[11px] font-medium transition hover:opacity-90 disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" />
            Export Report CSV
          </button>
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
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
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

      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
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
            <div className="grid grid-cols-4 gap-2">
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
                    : `${report.fleetSummary.totalFuelLiters.toFixed(0)} L`}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2">
                <div className="text-[10px] text-[var(--fleet-text-muted)]">
                  {mode === "daily" ? "Active" : "Maint"}
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {mode === "daily"
                    ? `${report.fleetSummary.vehiclesWithActivity}/${report.fleetSummary.totalVehicles}`
                    : `₹${Math.round(report.fleetSummary.totalMaintenanceCost).toLocaleString("en-IN")}`}
                </div>
              </div>
            </div>

            {mode !== "daily" ? (
              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2.5 py-1.5">
                  <span className="text-[10px] text-[var(--fleet-text-muted)]">
                    Fuel Spend
                  </span>
                  <div className="font-semibold">
                    ₹{Math.round(report.fleetSummary.totalFuelCost).toLocaleString("en-IN")}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2.5 py-1.5">
                  <span className="text-[10px] text-[var(--fleet-text-muted)]">
                    Fleet Avg km/L
                  </span>
                  <div className="font-semibold text-emerald-400">
                    {report.fleetSummary.avgKmPerLiter !== null
                      ? `${report.fleetSummary.avgKmPerLiter.toFixed(2)} km/L`
                      : "--"}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2.5 py-1.5">
                  <span className="text-[10px] text-[var(--fleet-text-muted)]">
                    Active Vehicles
                  </span>
                  <div className="font-semibold">
                    {report.fleetSummary.vehiclesWithActivity}/
                    {report.fleetSummary.totalVehicles}
                  </div>
                </div>
              </div>
            ) : null}

            {filteredVehicles.length === 0 ? (
              <div className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-4 py-8 text-center text-xs text-[var(--fleet-text-muted)]">
                No vehicles match the current filters.
              </div>
            ) : (
              <div className="space-y-2">
                {filteredVehicles.map((v) => {
                  const isExpanded = Boolean(expandedIds[v.vehicleId]);
                  const { primary, secondary } = getVehicleDisplayLabel(v);
                  const badge = STATUS_BADGE[v.status];

                  return (
                    <div
                      key={v.vehicleId}
                      className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)]"
                    >
                      <div className="flex items-start justify-between gap-2 p-3">
                        <button
                          type="button"
                          onClick={() => toggleExpand(v.vehicleId)}
                          className="flex min-w-0 flex-1 items-start gap-2 text-left"
                        >
                          {mode !== "yearly" ? (
                            isExpanded ? (
                              <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fleet-text-muted)]" />
                            ) : (
                              <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fleet-text-muted)]" />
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
                                : ` · ${v.totals.activeDays}d · ${v.totals.fuelLiters.toFixed(1)}L`}
                            </div>
                          </div>
                        </button>

                        {mode === "daily" ? (
                          <button
                            type="button"
                            onClick={() =>
                              onViewVehicleRoute(v.vehicleId, report.fromDate)
                            }
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--fleet-accent-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--fleet-accent)] ring-1 ring-[var(--fleet-accent-ring)] transition hover:opacity-90"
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
                            <div className="font-semibold text-emerald-400">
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
                              ₹{Math.round(v.totals.maintenanceCost).toLocaleString("en-IN")}{" "}
                              ({v.totals.maintenanceCount})
                            </div>
                          </div>
                          <div>
                            <span className="text-[10px] text-[var(--fleet-text-muted)]">
                              Drive Time
                            </span>
                            <div className="font-semibold">
                              {formatDuration(v.totals.movingDurationSec)}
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
                              <div className="font-semibold text-emerald-400">
                                {formatDuration(v.totals.movingDurationSec)}
                              </div>
                            </div>
                            <div className="rounded bg-[var(--fleet-surface)] px-2 py-1.5">
                              <span className="text-[10px] text-[var(--fleet-text-muted)]">
                                Stop Time
                              </span>
                              <div className="font-semibold text-amber-400">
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

                          {(v.trips?.length ?? 0) === 0 &&
                          (v.stops?.length ?? 0) === 0 ? (
                            <div className="text-[11px] text-[var(--fleet-text-muted)]">
                              No trips or qualifying stops recorded on{" "}
                              {report.fromDate}.
                            </div>
                          ) : null}

                          {v.trips && v.trips.length > 0 ? (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1 text-[10px] font-semibold tracking-wide text-[var(--fleet-text-muted)] uppercase">
                                <Route className="h-3 w-3" />
                                Trips ({v.trips.length})
                              </div>
                              {v.trips.map((trip) => (
                                <div
                                  key={trip.tripNumber}
                                  className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-2 text-[11px]"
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
                                      {formatIstTime(trip.startTime, timeFormat)} →{" "}
                                      {formatIstTime(trip.endTime, timeFormat)}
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
                                Stops ({v.stops.length})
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
                                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-2 text-[11px]"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-semibold text-amber-400">
                                          P{idx + 1}
                                        </span>
                                        <span className="font-medium">
                                          {formatDuration(stop.durationSec)}
                                        </span>
                                        {zoneName ? (
                                          <span className="truncate rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-400">
                                            {zoneName}
                                          </span>
                                        ) : null}
                                      </div>
                                      <div className="mt-0.5 text-[10px] text-[var(--fleet-text-muted)]">
                                        {formatIstTime(stop.startTime, timeFormat)} –{" "}
                                        {formatIstTime(stop.endTime, timeFormat)} ·{" "}
                                        {stop.latitude.toFixed(4)},{" "}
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
                                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1 text-[10px] font-medium hover:border-[var(--fleet-accent)] hover:text-[var(--fleet-accent)]"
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
                        <div className="overflow-x-auto border-t border-[var(--fleet-border)] p-2.5 text-[11px]">
                          <table className="w-full text-left">
                            <thead>
                              <tr className="border-b border-[var(--fleet-border)] text-[10px] text-[var(--fleet-text-muted)]">
                                <th className="py-1 pr-2">Date</th>
                                <th className="py-1 pr-2">km</th>
                                <th className="py-1 pr-2">Trips/Stops</th>
                                <th className="py-1 pr-2">Drive</th>
                                <th className="py-1 pr-2">Fuel</th>
                                <th className="py-1">Maint</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.dailyRows ?? []).map((row) => (
                                <tr
                                  key={row.date}
                                  className="border-b border-[var(--fleet-border)]/50 last:border-0"
                                >
                                  <td className="py-1 pr-2 font-medium">
                                    {row.date}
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
                          </table>
                        </div>
                      ) : null}

                      {isExpanded && mode === "monthly" ? (
                        <div className="overflow-x-auto border-t border-[var(--fleet-border)] p-2.5 text-[11px]">
                          <table className="w-full text-left">
                            <thead>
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
                              {(v.monthlyRows ?? []).map((row) => (
                                <tr
                                  key={row.month}
                                  className="border-b border-[var(--fleet-border)]/50 last:border-0"
                                >
                                  <td className="py-1 pr-2 font-medium">
                                    {row.month}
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
                                  <td className="py-1 pr-2 text-emerald-400">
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
                          </table>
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
