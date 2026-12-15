import {
  AlertCircle,
  Calendar,
  Download,
  Gauge,
  Loader2,
  MapPin,
  Play,
  RefreshCw,
  Route,
  Timer,
  X,
} from "lucide-react";
import { useState } from "react";
import {
  exportVehicleHistoryCsv,
  formatDuration,
  formatIst,
  formatIstTime,
  getDisplayVehicleStatus,
  getIstDateString,
  getVehicleDisplayLabel,
} from "../lib/fleet";
import type {
  DisplayVehicleStatus,
  LiveVehicle,
  TimeFormat,
  VehicleHistoryResponse,
} from "../types/tracking";

interface VehicleDailyPanelProps {
  vehicle: LiveVehicle;
  date: string;
  onDateChange: (date: string) => void;
  report: VehicleHistoryResponse | null;
  loading: boolean;
  error: string | null;
  timeFormat: TimeFormat;
  isLight: boolean;
  onRefresh: () => void;
  onPlayDayRoute: () => void;
  onClose: () => void;
}

const DISPLAY_STATUS_STYLE: Record<
  DisplayVehicleStatus,
  { label: string; darkClass: string; lightClass: string; dotClass: string }
> = {
  moving: {
    label: "Moving",
    darkClass: "bg-emerald-950/80 text-emerald-300 ring-1 ring-emerald-700/70",
    lightClass: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300",
    dotClass: "bg-emerald-400",
  },
  stopped: {
    label: "Stopped",
    darkClass: "bg-sky-950/80 text-sky-300 ring-1 ring-sky-700/70",
    lightClass: "bg-sky-100 text-sky-800 ring-1 ring-sky-300",
    dotClass: "bg-sky-400",
  },
  delayed: {
    label: "Delayed",
    darkClass: "bg-amber-950/80 text-amber-300 ring-1 ring-amber-700/70",
    lightClass: "bg-amber-100 text-amber-800 ring-1 ring-amber-300",
    dotClass: "bg-amber-400",
  },
  offline: {
    label: "Offline",
    darkClass: "bg-rose-950/80 text-rose-300 ring-1 ring-rose-700/70",
    lightClass: "bg-rose-100 text-rose-800 ring-1 ring-rose-300",
    dotClass: "bg-rose-400",
  },
};

export function VehicleDailyPanel({
  vehicle,
  date,
  onDateChange,
  report,
  loading,
  error,
  timeFormat,
  isLight,
  onRefresh,
  onPlayDayRoute,
  onClose,
}: VehicleDailyPanelProps) {
  const [activeTab, setActiveTab] = useState<"trips" | "stops">("trips");
  const todayIst = getIstDateString(0);
  const yesterdayIst = getIstDateString(-1);

  const displayStatus = getDisplayVehicleStatus(vehicle);
  const statusStyle = DISPLAY_STATUS_STYLE[displayStatus];
  const { primary, secondary } = getVehicleDisplayLabel(vehicle);

  const hasPointsOrTrips =
    report !== null && (report.points.length > 0 || report.trips.length > 0);

  return (
    <section
      aria-label="Vehicle Daily Report"
      className="flex h-full w-96 shrink-0 flex-col border-r border-[var(--fleet-border)] bg-[var(--fleet-surface)] text-[var(--fleet-text)]"
    >
      <div className="border-b border-[var(--fleet-border)] p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-semibold">{primary}</h2>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  isLight ? statusStyle.lightClass : statusStyle.darkClass
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusStyle.dotClass}`} />
                {statusStyle.label}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--fleet-text-muted)]">
              {secondary ? <span>{secondary}</span> : null}
              <span className="inline-flex items-center gap-1">
                <Gauge className="h-3 w-3" />
                {vehicle.speed !== null
                  ? `${Math.round(vehicle.speed)} km/h`
                  : "-- km/h"}
              </span>
              <span>
                · {formatIst(vehicle.deviceTimestamp ?? vehicle.receivedAt, timeFormat)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close daily panel"
            title="Close panel"
            className="rounded-lg p-1 text-[var(--fleet-text-muted)] transition hover:bg-[var(--fleet-surface-alt)] hover:text-[var(--fleet-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 flex items-center gap-1.5">
          <div className="relative flex-1">
            <Calendar className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fleet-text-muted)]" />
            <input
              type="date"
              value={date}
              onChange={(e) => onDateChange(e.target.value)}
              aria-label="Daily report IST date"
              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] py-1.5 pr-2 pl-8 text-xs text-[var(--fleet-text)] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => onDateChange(todayIst)}
            className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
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
            className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
              date === yesterdayIst
                ? "bg-[var(--fleet-accent)] text-white"
                : "border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
            }`}
          >
            Yesterday
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            title="Refresh daily report"
            aria-label="Refresh daily report"
            className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-1.5 text-[var(--fleet-text-muted)] transition hover:text-[var(--fleet-text)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onPlayDayRoute}
            disabled={!hasPointsOrTrips || loading}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--fleet-accent)] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--fleet-accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5" />
            Play Day Route
          </button>
          <button
            type="button"
            onClick={() => report && exportVehicleHistoryCsv(report, date, timeFormat)}
            disabled={!hasPointsOrTrips || loading}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--fleet-text)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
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
            <span>Building IST daily report...</span>
          </div>
        ) : !report || report.points.length === 0 ? (
          <div className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-4 py-8 text-center text-xs text-[var(--fleet-text-muted)]">
            No GPS telemetry recorded for {date} (IST).
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2">
                <div className="text-[10px] text-[var(--fleet-text-muted)]">
                  Distance
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {report.summary.totalDistanceKm.toFixed(2)} km
                </div>
              </div>
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2">
                <div className="text-[10px] text-[var(--fleet-text-muted)]">
                  Trips / Stops
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {report.trips.length} / {report.stops.length}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2">
                <div className="text-[10px] text-[var(--fleet-text-muted)]">
                  Max / Avg
                </div>
                <div className="mt-0.5 text-sm font-semibold">
                  {Math.round(report.summary.maxSpeedKmh)} /{" "}
                  {Math.round(report.summary.avgMovingSpeedKmh)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2.5 py-2 text-xs">
                <span className="text-[10px] text-[var(--fleet-text-muted)]">
                  Moving Time
                </span>
                <div className="font-semibold text-emerald-400">
                  {formatDuration(report.summary.movingDurationSec)}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2.5 py-2 text-xs">
                <span className="text-[10px] text-[var(--fleet-text-muted)]">
                  Stopped Time
                </span>
                <div className="font-semibold text-amber-400">
                  {formatDuration(report.summary.stoppedDurationSec)}
                </div>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Daily report breakdown"
              className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--fleet-bg)] p-1 ring-1 ring-[var(--fleet-border)]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "trips"}
                onClick={() => setActiveTab("trips")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  activeTab === "trips"
                    ? "bg-[var(--fleet-accent)] text-white"
                    : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
                }`}
              >
                <Route className="h-3.5 w-3.5" />
                Trips ({report.trips.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "stops"}
                onClick={() => setActiveTab("stops")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  activeTab === "stops"
                    ? "bg-[var(--fleet-accent)] text-white"
                    : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
                }`}
              >
                <Timer className="h-3.5 w-3.5" />
                Stops ({report.stops.length})
              </button>
            </div>

            {activeTab === "trips" ? (
              report.trips.length === 0 ? (
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-3 text-xs text-[var(--fleet-text-muted)]">
                  No moving trips detected on {date}.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {report.trips.map((trip) => (
                    <div
                      key={trip.tripNumber}
                      className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--fleet-accent)]">
                          Trip #{trip.tripNumber}
                        </span>
                        <span className="rounded-md bg-[var(--fleet-surface-alt)] px-2 py-0.5 text-[11px] font-semibold">
                          {trip.distanceKm.toFixed(2)} km
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--fleet-text-muted)]">
                        <span>
                          {formatIstTime(trip.startTime, timeFormat)} →{" "}
                          {formatIstTime(trip.endTime, timeFormat)}
                        </span>
                        <span>{formatDuration(trip.movingDurationSec)} drive</span>
                      </div>

                      <div className="mt-2 grid grid-cols-3 gap-1.5 border-t border-[var(--fleet-border)] pt-2 text-[11px]">
                        <div>
                          <span className="text-[10px] text-[var(--fleet-text-muted)]">
                            Avg Speed
                          </span>
                          <div className="font-semibold">
                            {Math.round(trip.avgSpeedKmh)} km/h
                          </div>
                        </div>
                        <div>
                          <span className="text-[10px] text-[var(--fleet-text-muted)]">
                            Max Speed
                          </span>
                          <div className="font-semibold">
                            {Math.round(trip.maxSpeedKmh)} km/h
                          </div>
                        </div>
                        <div>
                          <span className="text-[10px] text-[var(--fleet-text-muted)]">
                            Halts
                          </span>
                          <div className="font-semibold">
                            {trip.stops.length} (
                            {formatDuration(trip.stoppedDurationSec)})
                          </div>
                        </div>
                      </div>

                      <div className="mt-2 space-y-0.5 text-[10px] text-[var(--fleet-text-muted)]">
                        <div className="truncate">
                          Start: {trip.startLocation.latitude.toFixed(5)},{" "}
                          {trip.startLocation.longitude.toFixed(5)}
                        </div>
                        <div className="truncate">
                          End: {trip.endLocation.latitude.toFixed(5)},{" "}
                          {trip.endLocation.longitude.toFixed(5)}
                        </div>
                      </div>

                      {trip.stops.length > 0 ? (
                        <div className="mt-2 space-y-1 border-t border-[var(--fleet-border)] pt-2">
                          <div className="text-[10px] font-semibold tracking-wide text-[var(--fleet-text-muted)] uppercase">
                            In-Trip Stops
                          </div>
                          {trip.stops.map((stop, idx) => (
                            <div
                              key={`${stop.startTime}-${idx}`}
                              className="flex items-center justify-between text-[11px]"
                            >
                              <span className="text-[var(--fleet-text-muted)]">
                                {formatIstTime(stop.startTime, timeFormat)} –{" "}
                                {formatIstTime(stop.endTime, timeFormat)}
                              </span>
                              <span className="font-medium text-amber-400">
                                {formatDuration(stop.durationSec)}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )
            ) : report.stops.length === 0 ? (
              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-3 text-xs text-[var(--fleet-text-muted)]">
                No qualifying halts recorded on {date}.
              </div>
            ) : (
              <div className="space-y-2">
                {report.stops.map((stop, idx) => (
                  <div
                    key={`${stop.startTime}-${idx}`}
                    className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                        <MapPin className="h-3.5 w-3.5" />
                        Stop P{idx + 1}
                      </span>
                      <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-400 ring-1 ring-amber-500/30">
                        {formatDuration(stop.durationSec)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px]">
                      <span className="text-[var(--fleet-text-muted)]">
                        In: {formatIstTime(stop.startTime, timeFormat)}
                      </span>
                      <span className="text-[var(--fleet-text-muted)]">
                        Out: {formatIstTime(stop.endTime, timeFormat)}
                      </span>
                    </div>
                    <div className="mt-1 text-[10px] text-[var(--fleet-text-muted)]">
                      Location: {stop.latitude.toFixed(5)},{" "}
                      {stop.longitude.toFixed(5)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
