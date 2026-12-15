import {
  AlertCircle,
  Calendar,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Download,
  ExternalLink,
  FileBarChart2,
  Loader2,
  MapPin,
  RefreshCw,
  Route,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchFleetDailyReport } from "../api/tracking";
import {
  exportFleetDailyReportCsv,
  findMatchingGeofenceName,
  formatDuration,
  formatIstTime,
  getIstDateString,
  getVehicleDisplayLabel,
} from "../lib/fleet";
import type {
  FleetDailyReportResponse,
  Geofence,
  TimeFormat,
  VehicleStatus,
} from "../types/tracking";

interface ReportsPanelProps {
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

export function ReportsPanel({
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
  const [report, setReport] = useState<FleetDailyReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyWithTrips, setOnlyWithTrips] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const todayIst = getIstDateString(0);
  const yesterdayIst = getIstDateString(-1);

  const loadReport = useCallback(async () => {
    if (!date) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchFleetDailyReport({
        date,
        minStopSec,
        minTripBreakSec,
      });
      setReport(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load fleet daily report",
      );
    } finally {
      setLoading(false);
    }
  }, [date, minStopSec, minTripBreakSec]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const filteredVehicles = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    return report.vehicles.filter((v) => {
      if (onlyWithTrips && v.trips.length === 0) {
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
  }, [report, searchQuery, onlyWithTrips]);

  const toggleExpand = (vehicleId: string) => {
    setExpandedIds((prev) => ({ ...prev, [vehicleId]: !prev[vehicleId] }));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2.5 border-b border-[var(--fleet-border)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileBarChart2 className="h-4 w-4 text-[var(--fleet-accent)]" />
            <div>
              <h1 className="text-base font-semibold tracking-tight">
                Fleet Daily Report
              </h1>
              <p className="text-[11px] text-[var(--fleet-text-muted)]">
                All registered vehicles · IST (Asia/Kolkata)
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!report || loading}
            onClick={() => report && exportFleetDailyReportCsv(report, timeFormat)}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-2.5 py-1.5 text-[11px] font-medium transition hover:opacity-90 disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>

        <div className="flex items-center gap-1.5">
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
          <button
            type="button"
            onClick={() => onDateChange(todayIst)}
            className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
              date === todayIst
                ? "bg-[var(--fleet-accent)] text-white"
                : "border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => onDateChange(yesterdayIst)}
            className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
              date === yesterdayIst
                ? "bg-[var(--fleet-accent)] text-white"
                : "border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
            }`}
          >
            Yesterday
          </button>
          <button
            type="button"
            onClick={() => void loadReport()}
            disabled={loading}
            title="Refresh report"
            aria-label="Refresh fleet daily report"
            className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-1.5 text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fleet-text-muted)]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search vehicle, plate, controller..."
              aria-label="Filter fleet report"
              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] py-1.5 pr-2.5 pl-8 text-xs text-[var(--fleet-text)] placeholder:text-[var(--fleet-text-muted)] focus:border-[var(--fleet-accent)] focus:outline-none"
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2.5 py-1.5 text-[11px] text-[var(--fleet-text-muted)] select-none">
            <input
              type="checkbox"
              checked={onlyWithTrips}
              onChange={(e) => setOnlyWithTrips(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--fleet-accent)]"
            />
            Trips only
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
            <span>Aggregating fleet telemetry for {date}...</span>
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
                  Stops
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {report.fleetSummary.totalStops}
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
                          {isExpanded ? (
                            <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fleet-text-muted)]" />
                          ) : (
                            <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fleet-text-muted)]" />
                          )}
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
                              {v.summary.totalDistanceKm.toFixed(2)} km ·{" "}
                              {v.trips.length} trips · {v.stops.length} stops
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => onViewVehicleRoute(v.vehicleId, report.date)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--fleet-accent-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--fleet-accent)] ring-1 ring-[var(--fleet-accent-ring)] transition hover:opacity-90"
                        >
                          <ExternalLink className="h-3 w-3" />
                          View Route
                        </button>
                      </div>

                      {isExpanded ? (
                        <div className="space-y-2.5 border-t border-[var(--fleet-border)] p-3 text-xs">
                          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                            <div className="rounded bg-[var(--fleet-surface)] px-2 py-1.5">
                              <span className="text-[10px] text-[var(--fleet-text-muted)]">
                                Drive Time
                              </span>
                              <div className="font-semibold text-emerald-400">
                                {formatDuration(v.summary.movingDurationSec)}
                              </div>
                            </div>
                            <div className="rounded bg-[var(--fleet-surface)] px-2 py-1.5">
                              <span className="text-[10px] text-[var(--fleet-text-muted)]">
                                Stop Time
                              </span>
                              <div className="font-semibold text-amber-400">
                                {formatDuration(v.summary.stoppedDurationSec)}
                              </div>
                            </div>
                            <div className="rounded bg-[var(--fleet-surface)] px-2 py-1.5">
                              <span className="text-[10px] text-[var(--fleet-text-muted)]">
                                Max / Avg
                              </span>
                              <div className="font-semibold">
                                {Math.round(v.summary.maxSpeedKmh)} /{" "}
                                {Math.round(v.summary.avgMovingSpeedKmh)} km/h
                              </div>
                            </div>
                          </div>

                          {v.trips.length === 0 && v.stops.length === 0 ? (
                            <div className="text-[11px] text-[var(--fleet-text-muted)]">
                              No trips or qualifying stops recorded on {report.date}.
                            </div>
                          ) : null}

                          {v.trips.length > 0 ? (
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

                          {v.stops.length > 0 ? (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1 text-[10px] font-semibold tracking-wide text-[var(--fleet-text-muted)] uppercase">
                                <MapPin className="h-3 w-3" />
                                Stops ({v.stops.length})
                              </div>
                              {v.stops.map((stop, idx) => {
                                const zoneName = findMatchingGeofenceName(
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
                                        onLocateStop(v.vehicleId, report.date, idx)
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
