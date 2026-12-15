import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Play,
  Plus,
  Route,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  createTrip,
  deleteTrip,
  fetchTrips,
  updateTrip,
} from "../api/tracking";
import {
  formatIst,
  getIstDateString,
  getVehicleDisplayLabel,
  istDateTimeToIso,
} from "../lib/fleet";
import type {
  Geofence,
  LiveVehicle,
  ScheduledTrip,
  TimeFormat,
  TripStatus,
} from "../types/tracking";

interface TripsPanelProps {
  vehicles: LiveVehicle[];
  geofences: Geofence[];
  timeFormat: TimeFormat;
  isLight: boolean;
}

const TRIP_STATUS_STYLE: Record<
  TripStatus,
  { label: string; darkClass: string; lightClass: string }
> = {
  scheduled: {
    label: "Scheduled",
    darkClass: "bg-sky-950/80 text-sky-300 ring-1 ring-sky-700/70",
    lightClass: "bg-sky-100 text-sky-800 ring-1 ring-sky-300",
  },
  active: {
    label: "Active",
    darkClass: "bg-emerald-950/80 text-emerald-300 ring-1 ring-emerald-700/70",
    lightClass: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300",
  },
  completed: {
    label: "Completed",
    darkClass: "bg-slate-800 text-slate-300 ring-1 ring-slate-600",
    lightClass: "bg-slate-200 text-slate-700 ring-1 ring-slate-300",
  },
  cancelled: {
    label: "Cancelled",
    darkClass: "bg-rose-950/80 text-rose-300 ring-1 ring-rose-700/70",
    lightClass: "bg-rose-100 text-rose-800 ring-1 ring-rose-300",
  },
};

export function TripsPanel({
  vehicles,
  geofences,
  timeFormat,
  isLight,
}: TripsPanelProps) {
  const [trips, setTrips] = useState<ScheduledTrip[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<TripStatus | "all">("all");
  const [showForm, setShowForm] = useState(false);

  const [vehicleId, setVehicleId] = useState("");
  const [driverName, setDriverName] = useState("");
  const [originZoneId, setOriginZoneId] = useState("");
  const [destinationZoneId, setDestinationZoneId] = useState("");
  const [startDate, setStartDate] = useState(() => getIstDateString(0));
  const [startTime, setStartTime] = useState("09:00");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const loadTrips = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTrips();
      setTrips(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load trips");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTrips();
  }, [loadTrips]);

  useEffect(() => {
    if (!vehicleId && vehicles.length > 0) {
      setVehicleId(vehicles[0].vehicleId);
    }
  }, [vehicles, vehicleId]);

  useEffect(() => {
    if (geofences.length > 0) {
      if (!originZoneId) setOriginZoneId(geofences[0].id);
      if (!destinationZoneId) {
        setDestinationZoneId((geofences[1] ?? geofences[0]).id);
      }
    }
  }, [geofences, originZoneId, destinationZoneId]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!vehicleId || !originZoneId || !destinationZoneId || !driverName.trim()) {
      setError("Select vehicle, origin, destination, and enter driver name.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createTrip({
        vehicleId,
        driverName: driverName.trim(),
        originZoneId,
        destinationZoneId,
        scheduledStart: istDateTimeToIso(startDate, startTime, "00"),
        notes: notes.trim(),
      });
      setDriverName("");
      setNotes("");
      setShowForm(false);
      await loadTrips();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to schedule trip");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id: string, status: TripStatus) => {
    try {
      await updateTrip(id, { status });
      await loadTrips();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update trip");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteTrip(id);
      await loadTrips();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete trip");
    }
  };

  const filteredTrips =
    statusFilter === "all"
      ? trips
      : trips.filter((t) => t.status === statusFilter);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 border-b border-[var(--fleet-border)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Route className="h-4 w-4 text-[var(--fleet-accent)]" />
            <div>
              <h1 className="text-base font-semibold tracking-tight">
                Scheduled Trips
              </h1>
              <p className="text-[11px] text-[var(--fleet-text-muted)]">
                Auto-tracks departures &amp; arrivals via zones
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={vehicles.length === 0 || geofences.length === 0}
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--fleet-accent)] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[var(--fleet-accent-hover)] disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            Schedule
          </button>
        </div>

        <div className="grid grid-cols-5 gap-1 rounded-lg bg-[var(--fleet-bg)] p-1 ring-1 ring-[var(--fleet-border)]">
          {(
            [
              { id: "all", label: "All" },
              { id: "scheduled", label: "Plan" },
              { id: "active", label: "Live" },
              { id: "completed", label: "Done" },
              { id: "cancelled", label: "Void" },
            ] as Array<{ id: TripStatus | "all"; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-md px-1 py-1 text-[11px] font-medium transition ${
                statusFilter === tab.id
                  ? "bg-[var(--fleet-accent)] text-white"
                  : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {error ? (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {geofences.length === 0 ? (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-400">
            Create at least one Geofence in the <strong>Zones</strong> tab to
            schedule zone-to-zone trips.
          </div>
        ) : null}

        {showForm ? (
          <form
            onSubmit={(e) => void handleCreate(e)}
            className="space-y-2.5 rounded-xl border border-[var(--fleet-accent)] bg-[var(--fleet-bg)] p-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold">Schedule New Trip</span>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded p-0.5 text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                  Vehicle
                </label>
                <select
                  value={vehicleId}
                  onChange={(e) => setVehicleId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                >
                  {vehicles.map((v) => {
                    const { primary } = getVehicleDisplayLabel(v);
                    return (
                      <option key={v.vehicleId} value={v.vehicleId}>
                        {primary} ({v.vehicleNumber})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                  Driver Name
                </label>
                <input
                  type="text"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="Driver name"
                  required
                  className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                  Origin Zone
                </label>
                <select
                  value={originZoneId}
                  onChange={(e) => setOriginZoneId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                >
                  {geofences.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                  Destination Zone
                </label>
                <select
                  value={destinationZoneId}
                  onChange={(e) => setDestinationZoneId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                >
                  {geofences.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                  Start Date (IST)
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                  Start Time (IST)
                </label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  required
                  className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                />
              </div>
            </div>

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional trip notes..."
              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
            />

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-lg bg-[var(--fleet-accent)] py-1.5 text-xs font-semibold text-white hover:bg-[var(--fleet-accent-hover)] disabled:opacity-50"
            >
              {saving ? "Scheduling..." : "Save Scheduled Trip"}
            </button>
          </form>
        ) : null}

        {loading && trips.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--fleet-text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--fleet-accent)]" />
            <span>Loading trips...</span>
          </div>
        ) : filteredTrips.length === 0 ? (
          <div className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-4 py-8 text-center text-xs text-[var(--fleet-text-muted)]">
            No scheduled trips found.
          </div>
        ) : (
          <div className="space-y-2">
            {filteredTrips.map((trip) => {
              const style = TRIP_STATUS_STYLE[trip.status];
              return (
                <div
                  key={trip.id}
                  className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">
                        {trip.vehicleNumber ?? trip.vehicleId}{" "}
                        <span className="font-normal text-[var(--fleet-text-muted)]">
                          · {trip.driverName}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] font-medium text-[var(--fleet-accent)]">
                        {trip.originZoneName ?? "Origin"} →{" "}
                        {trip.destinationZoneName ?? "Destination"}
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isLight ? style.lightClass : style.darkClass
                      }`}
                    >
                      {style.label}
                    </span>
                  </div>

                  <div className="mt-2 space-y-0.5 text-[11px] text-[var(--fleet-text-muted)]">
                    <div>
                      Scheduled: {formatIst(trip.scheduledStart, timeFormat)}
                    </div>
                    {trip.actualStart ? (
                      <div>
                        Started: {formatIst(trip.actualStart, timeFormat)}
                      </div>
                    ) : null}
                    {trip.actualEnd ? (
                      <div>
                        Completed: {formatIst(trip.actualEnd, timeFormat)} ·{" "}
                        {trip.distanceKm.toFixed(2)} km
                      </div>
                    ) : null}
                    {trip.notes ? (
                      <div className="italic">Note: {trip.notes}</div>
                    ) : null}
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-[var(--fleet-border)] pt-2">
                    <div className="flex items-center gap-1.5">
                      {trip.status === "scheduled" ? (
                        <button
                          type="button"
                          onClick={() => void handleStatusChange(trip.id, "active")}
                          className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-400 hover:bg-emerald-500/25"
                        >
                          <Play className="h-3 w-3" />
                          Start
                        </button>
                      ) : null}
                      {trip.status === "scheduled" || trip.status === "active" ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void handleStatusChange(trip.id, "completed")
                            }
                            className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-2 py-1 text-[10px] font-semibold text-sky-400 hover:bg-sky-500/25"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Complete
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleStatusChange(trip.id, "cancelled")
                            }
                            className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-1 text-[10px] font-semibold text-amber-400 hover:bg-amber-500/25"
                          >
                            <XCircle className="h-3 w-3" />
                            Cancel
                          </button>
                        </>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDelete(trip.id)}
                      title="Delete trip"
                      className="rounded p-1 text-[var(--fleet-text-muted)] hover:bg-rose-500/15 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
