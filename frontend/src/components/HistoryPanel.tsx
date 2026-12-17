import {
  AlertCircle,
  Calendar,
  Download,
  Loader2,
  MapPin,
  Route,
  Search,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { getRawGpsExportUrl } from "../api/tracking";
import {
  exportVehicleHistoryCsv,
  formatDuration,
  formatIst,
  formatIstTime,
  getIstDateString,
  getVehicleDisplayLabel,
  isValidCoordinate,
} from "../lib/fleet";
import type {
  LiveVehicle,
  TimeFormat,
  VehicleHistoryResponse,
} from "../types/tracking";

interface HistoryPanelProps {
  vehicles: LiveVehicle[];
  selectedVehicleId: string;
  onSelectVehicleId: (vehicleId: string) => void;
  date: string;
  onDateChange: (date: string) => void;
  fromTime: string;
  onFromTimeChange: (time: string) => void;
  toTime: string;
  onToTimeChange: (time: string) => void;
  onLoadTrip: () => void;
  loading: boolean;
  error: string | null;
  history: VehicleHistoryResponse | null;
  timeFormat: TimeFormat;
  selectedStopIndex: number | null;
  onSelectStop: (stopIndex: number) => void;
}

export function HistoryPanel({
  vehicles,
  selectedVehicleId,
  onSelectVehicleId,
  date,
  onDateChange,
  fromTime,
  onFromTimeChange,
  toTime,
  onToTimeChange,
  onLoadTrip,
  loading,
  error,
  history,
  timeFormat,
  selectedStopIndex,
  onSelectStop,
}: HistoryPanelProps) {
  const todayIst = getIstDateString(0);
  const yesterdayIst = getIstDateString(-1);
  const [exportFrom, setExportFrom] = useState(() => getIstDateString(-6));
  const [exportTo, setExportTo] = useState(() => getIstDateString(0));
  const [exportError, setExportError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onLoadTrip();
  };

  const handleExportCsv = () => {
    if (!history) {
      return;
    }
    exportVehicleHistoryCsv(history, date, timeFormat);
  };

  const handleRawGpsExport = () => {
    if (!selectedVehicleId || !exportFrom || !exportTo) return;
    if (exportFrom > exportTo) {
      setExportError("Export 'From' date must be earlier than or equal to 'To' date.");
      return;
    }
    setExportError(null);
    const url = getRawGpsExportUrl(
      selectedVehicleId,
      exportFrom,
      exportTo,
      timeFormat,
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "";
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const validPointsCount = history
    ? history.points.filter((p) => isValidCoordinate(p.latitude, p.longitude))
        .length
    : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col text-[var(--fleet-text)]">
      <form
        onSubmit={handleSubmit}
        className="space-y-3 border-b border-[var(--fleet-border)] p-4"
      >
        <div>
          <label
            htmlFor="history-vehicle-select"
            className="mb-1 block text-xs font-medium text-[var(--fleet-text-muted)]"
          >
            Vehicle
          </label>
          <select
            id="history-vehicle-select"
            value={selectedVehicleId}
            onChange={(e) => onSelectVehicleId(e.target.value)}
            disabled={vehicles.length === 0}
            className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2.5 py-2 text-xs text-[var(--fleet-text)] focus:border-[var(--fleet-accent)] focus:outline-none disabled:opacity-50"
          >
            {vehicles.length === 0 ? (
              <option value="">No vehicles available</option>
            ) : (
              vehicles.map((v) => {
                const { primary, secondary } = getVehicleDisplayLabel(v);
                return (
                  <option key={v.vehicleId} value={v.vehicleId}>
                    {primary}
                    {secondary ? ` — ${secondary}` : ""}
                  </option>
                );
              })
            )}
          </select>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label
              htmlFor="history-date-input"
              className="text-xs font-medium text-[var(--fleet-text-muted)]"
            >
              Date (IST)
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onDateChange(todayIst)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium transition ${
                  date === todayIst
                    ? "bg-[var(--fleet-accent)] text-white"
                    : "bg-[var(--fleet-surface-alt)] text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => onDateChange(yesterdayIst)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium transition ${
                  date === yesterdayIst
                    ? "bg-[var(--fleet-accent)] text-white"
                    : "bg-[var(--fleet-surface-alt)] text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
                }`}
              >
                Yesterday
              </button>
            </div>
          </div>
          <div className="relative">
            <Calendar className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fleet-text-muted)]" />
            <input
              id="history-date-input"
              type="date"
              value={date}
              onChange={(e) => onDateChange(e.target.value)}
              required
              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] py-1.5 pr-2.5 pl-8 text-xs text-[var(--fleet-text)] focus:border-[var(--fleet-accent)] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="history-from-time"
              className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]"
            >
              From (optional)
            </label>
            <input
              id="history-from-time"
              type="time"
              value={fromTime}
              onChange={(e) => onFromTimeChange(e.target.value)}
              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1.5 text-xs text-[var(--fleet-text)] focus:border-[var(--fleet-accent)] focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="history-to-time"
              className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]"
            >
              To (optional)
            </label>
            <input
              id="history-to-time"
              type="time"
              value={toTime}
              onChange={(e) => onToTimeChange(e.target.value)}
              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1.5 text-xs text-[var(--fleet-text)] focus:border-[var(--fleet-accent)] focus:outline-none"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading || !selectedVehicleId || !date}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--fleet-accent)] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[var(--fleet-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Search className="h-3.5 w-3.5" />
          )}
          {loading ? "Loading Trip..." : "Load Trip"}
        </button>

        <div className="space-y-2 border-t border-[var(--fleet-border)] pt-3">
          <div className="text-[11px] font-semibold text-[var(--fleet-text-muted)]">
            Long-Period Raw GPS Logs (CSV)
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="raw-export-from"
                className="mb-1 block text-[10px] text-[var(--fleet-text-muted)]"
              >
                From (IST)
              </label>
              <input
                id="raw-export-from"
                type="date"
                value={exportFrom}
                onChange={(e) => setExportFrom(e.target.value)}
                className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1 text-xs focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="raw-export-to"
                className="mb-1 block text-[10px] text-[var(--fleet-text-muted)]"
              >
                To (IST)
              </label>
              <input
                id="raw-export-to"
                type="date"
                value={exportTo}
                onChange={(e) => setExportTo(e.target.value)}
                className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2 py-1 text-xs focus:outline-none"
              />
            </div>
          </div>
          {exportError ? (
            <p className="text-[11px] text-rose-400">{exportError}</p>
          ) : null}
          <button
            type="button"
            disabled={!selectedVehicleId || !exportFrom || !exportTo}
            onClick={handleRawGpsExport}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-3 py-1.5 text-xs font-medium text-[var(--fleet-text)] transition hover:opacity-90 disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" />
            Download Raw GPS Logs (CSV)
          </button>
        </div>
      </form>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {error ? (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-[var(--fleet-text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--fleet-accent)]" />
            <span>Fetching historical GPS telemetry...</span>
          </div>
        ) : !history ? (
          <div className="py-10 text-center text-xs text-[var(--fleet-text-muted)]">
            Select a vehicle and date, then click <strong>Load Trip</strong>.
          </div>
        ) : validPointsCount === 0 ? (
          <div className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-4 py-8 text-center text-xs text-[var(--fleet-text-muted)]">
            No GPS records for this date
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold tracking-wide text-[var(--fleet-text-muted)] uppercase">
                  Day Summary
                </h2>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-2.5 py-1 text-[11px] font-medium hover:opacity-90"
                >
                  <Download className="h-3 w-3" />
                  Export CSV
                </button>
              </div>

              <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-3 py-2 text-[11px]">
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--fleet-text-muted)]">Start:</span>
                  <span className="font-medium">
                    {formatIst(history.summary.startTime, timeFormat)}
                  </span>
                </div>
                <div className="mt-1 flex justify-between gap-2">
                  <span className="text-[var(--fleet-text-muted)]">End:</span>
                  <span className="font-medium">
                    {formatIst(history.summary.endTime, timeFormat)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2.5">
                  <div className="text-[11px] text-[var(--fleet-text-muted)]">
                    Total Distance
                  </div>
                  <div className="mt-0.5 text-sm font-semibold">
                    {history.summary.totalDistanceKm.toFixed(2)} km
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2.5">
                  <div className="text-[11px] text-[var(--fleet-text-muted)]">
                    Trips / Stops
                  </div>
                  <div className="mt-0.5 text-sm font-semibold">
                    {history.trips.length} / {history.stops.length}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2.5">
                  <div className="text-[11px] text-[var(--fleet-text-muted)]">
                    Moving Time
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-emerald-400">
                    {formatDuration(history.summary.movingDurationSec)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2.5">
                  <div className="text-[11px] text-[var(--fleet-text-muted)]">
                    Stopped Time
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-amber-400">
                    {formatDuration(history.summary.stoppedDurationSec)}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2.5">
                  <div className="text-[11px] text-[var(--fleet-text-muted)]">
                    Max Speed
                  </div>
                  <div className="mt-0.5 text-sm font-semibold">
                    {Math.round(history.summary.maxSpeedKmh)} km/h
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2.5">
                  <div className="text-[11px] text-[var(--fleet-text-muted)]">
                    Avg Moving Speed
                  </div>
                  <div className="mt-0.5 text-sm font-semibold">
                    {Math.round(history.summary.avgMovingSpeedKmh)} km/h
                  </div>
                </div>
              </div>
            </div>

            {history.trips.length > 0 ? (
              <div className="space-y-2">
                <h2 className="text-xs font-semibold tracking-wide text-[var(--fleet-text-muted)] uppercase">
                  Segmented Trips ({history.trips.length})
                </h2>
                <div className="space-y-1.5">
                  {history.trips.map((trip) => (
                    <div
                      key={trip.tripNumber}
                      className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 font-semibold text-[var(--fleet-accent)]">
                          <Route className="h-3.5 w-3.5" />
                          Trip #{trip.tripNumber}
                        </span>
                        <span className="font-semibold">
                          {trip.distanceKm.toFixed(2)} km
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--fleet-text-muted)]">
                        <span>
                          {formatIstTime(trip.startTime, timeFormat)} –{" "}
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
              </div>
            ) : null}

            <div className="space-y-2">
              <h2 className="text-xs font-semibold tracking-wide text-[var(--fleet-text-muted)] uppercase">
                Stops ({history.stops.length})
              </h2>
              {history.stops.length === 0 ? (
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-3 text-xs text-[var(--fleet-text-muted)]">
                  No qualifying stops recorded in this window.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {history.stops.map((stop, idx) => {
                    const isSelected = selectedStopIndex === idx;
                    return (
                      <button
                        key={`${stop.startTime}-${idx}`}
                        type="button"
                        onClick={() => onSelectStop(idx)}
                        className={`w-full rounded-lg border p-2.5 text-left transition ${
                          isSelected
                            ? "border-amber-400/80 bg-amber-500/15 ring-1 ring-amber-400/30"
                            : "border-[var(--fleet-border)] bg-[var(--fleet-bg)] hover:bg-[var(--fleet-surface-alt)]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                            <MapPin className="h-3.5 w-3.5" />
                            Stop P{idx + 1}
                          </span>
                          <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-400 ring-1 ring-amber-500/30">
                            {formatDuration(stop.durationSec)}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--fleet-text-muted)]">
                          <span>
                            In: {formatIstTime(stop.startTime, timeFormat)}
                          </span>
                          <span>
                            Out: {formatIstTime(stop.endTime, timeFormat)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
