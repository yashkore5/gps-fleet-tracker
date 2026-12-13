import { Check, Cpu, Gauge, Pencil, Radio, RefreshCw, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { hasValidCoordinates } from "../lib/fleet";
import type { LiveVehicle, VehicleStatus } from "../types/tracking";

export type ConnectionState = "connected" | "connecting" | "disconnected";

interface FleetSidebarProps {
  vehicles: LiveVehicle[];
  selectedVehicleId: string | null;
  connectionState: ConnectionState;
  loading: boolean;
  error: string | null;
  onSelectVehicle: (vehicleId: string) => void;
  onRenameDevice: (deviceId: string, deviceName: string) => Promise<void>;
  onRetryFetch: () => void;
}

const STATUS_BADGE: Record<
  VehicleStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  online: {
    label: "Online",
    badgeClass: "bg-emerald-950/80 text-emerald-300 ring-1 ring-emerald-700/70",
    dotClass: "bg-emerald-400",
  },
  delayed: {
    label: "Delayed",
    badgeClass: "bg-amber-950/80 text-amber-300 ring-1 ring-amber-700/70",
    dotClass: "bg-amber-400",
  },
  offline: {
    label: "Offline",
    badgeClass: "bg-rose-950/80 text-rose-300 ring-1 ring-rose-700/70",
    dotClass: "bg-rose-400",
  },
};

const CONNECTION_BADGE: Record<
  ConnectionState,
  { label: string; className: string }
> = {
  connected: {
    label: "Live",
    className: "bg-emerald-950 text-emerald-300 ring-1 ring-emerald-700/70",
  },
  connecting: {
    label: "Connecting",
    className: "bg-amber-950 text-amber-300 ring-1 ring-amber-700/70",
  },
  disconnected: {
    label: "Disconnected",
    className: "bg-rose-950 text-rose-300 ring-1 ring-rose-700/70",
  },
};

export function FleetSidebar({
  vehicles,
  selectedVehicleId,
  connectionState,
  loading,
  error,
  onSelectVehicle,
  onRenameDevice,
  onRetryFetch,
}: FleetSidebarProps) {
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [saving, setSaving] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const counts = vehicles.reduce(
    (acc, v) => {
      acc[v.status] += 1;
      return acc;
    },
    { online: 0, delayed: 0, offline: 0 },
  );

  const startEditing = (deviceId: string, currentName: string | null) => {
    setEditingDeviceId(deviceId);
    setDraftName(currentName ?? "");
    setRenameError(null);
  };

  const cancelEditing = () => {
    setEditingDeviceId(null);
    setDraftName("");
    setRenameError(null);
  };

  const handleSave = async (e: FormEvent, deviceId: string) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) {
      setRenameError("Controller name cannot be empty");
      return;
    }

    setSaving(true);
    setRenameError(null);
    try {
      await onRenameDevice(deviceId, trimmed);
      setEditingDeviceId(null);
      setDraftName("");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to rename controller";
      setRenameError(message);
    } finally {
      setSaving(false);
    }
  };

  const conn = CONNECTION_BADGE[connectionState];

  return (
    <aside className="flex h-full w-96 shrink-0 flex-col border-r border-slate-800 bg-slate-900 text-slate-100">
      <div className="border-b border-slate-800 p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">
              Fleet &amp; Controllers
            </h1>
            <p className="text-xs text-slate-400">Live 2G GPS Telemetry</p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${conn.className}`}
          >
            <Radio className="h-3 w-3" />
            {conn.label}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-4 gap-2 text-center">
          <div className="rounded-lg bg-slate-800/70 px-2 py-1.5">
            <div className="text-sm font-semibold text-white">
              {vehicles.length}
            </div>
            <div className="text-[11px] text-slate-400">Total</div>
          </div>
          <div className="rounded-lg bg-emerald-950/40 px-2 py-1.5 ring-1 ring-emerald-800/40">
            <div className="text-sm font-semibold text-emerald-300">
              {counts.online}
            </div>
            <div className="text-[11px] text-emerald-400/80">Online</div>
          </div>
          <div className="rounded-lg bg-amber-950/40 px-2 py-1.5 ring-1 ring-amber-800/40">
            <div className="text-sm font-semibold text-amber-300">
              {counts.delayed}
            </div>
            <div className="text-[11px] text-amber-400/80">Delayed</div>
          </div>
          <div className="rounded-lg bg-rose-950/40 px-2 py-1.5 ring-1 ring-rose-800/40">
            <div className="text-sm font-semibold text-rose-300">
              {counts.offline}
            </div>
            <div className="text-[11px] text-rose-400/80">Offline</div>
          </div>
        </div>
      </div>

      {error ? (
        <div className="flex items-center justify-between gap-2 border-b border-rose-900/60 bg-rose-950/60 px-4 py-2.5 text-xs text-rose-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={onRetryFetch}
            className="inline-flex items-center gap-1 rounded bg-rose-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-800"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      ) : null}

      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {loading && vehicles.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            Loading fleet telemetry...
          </div>
        ) : vehicles.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            No vehicles found.
          </div>
        ) : (
          vehicles.map((vehicle) => {
            const statusStyle = STATUS_BADGE[vehicle.status];
            const isSelected = vehicle.vehicleId === selectedVehicleId;
            const isEditing =
              vehicle.deviceId !== null &&
              editingDeviceId === vehicle.deviceId;
            const hasFix = hasValidCoordinates(vehicle);

            return (
              <div
                key={vehicle.vehicleId}
                role="button"
                tabIndex={0}
                onClick={() => onSelectVehicle(vehicle.vehicleId)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectVehicle(vehicle.vehicleId);
                  }
                }}
                className={`cursor-pointer rounded-xl border p-3 transition ${
                  isSelected
                    ? "border-sky-500/70 bg-slate-800/90 ring-1 ring-sky-500/30"
                    : "border-slate-800 bg-slate-900/70 hover:border-slate-700 hover:bg-slate-800/60"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-white">
                      {vehicle.vehicleNumber}
                    </div>
                    {vehicle.vehicleName ? (
                      <div className="truncate text-xs text-slate-400">
                        {vehicle.vehicleName}
                      </div>
                    ) : null}
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${statusStyle.badgeClass}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${statusStyle.dotClass}`}
                    />
                    {statusStyle.label}
                  </span>
                </div>

                <div className="mt-2.5 flex items-center justify-between text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1">
                    <Gauge className="h-3.5 w-3.5 text-slate-400" />
                    {vehicle.speed !== null
                      ? `${Math.round(vehicle.speed)} km/h`
                      : "-- km/h"}
                  </span>
                  {!hasFix ? (
                    <span className="text-[11px] text-slate-500">
                      No GPS fix
                    </span>
                  ) : null}
                </div>

                <div
                  className="mt-2 border-t border-slate-800/80 pt-2"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  {isEditing && vehicle.deviceId ? (
                    <form
                      onSubmit={(e) => void handleSave(e, vehicle.deviceId!)}
                      className="space-y-1.5"
                    >
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              cancelEditing();
                            }
                          }}
                          disabled={saving}
                          autoFocus
                          aria-label="Controller name"
                          className="min-w-0 flex-1 rounded-md border border-slate-600 bg-slate-950 px-2 py-1 text-xs text-white focus:border-sky-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={saving}
                          title="Save controller name"
                          className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-1 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={cancelEditing}
                          disabled={saving}
                          title="Cancel"
                          className="inline-flex items-center rounded-md border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700 disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {renameError ? (
                        <p className="text-[11px] text-rose-400">
                          {renameError}
                        </p>
                      ) : null}
                    </form>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 text-xs text-slate-400">
                        <Cpu className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        {vehicle.deviceId ? (
                          <span className="truncate">
                            <span className="text-slate-200">
                              {vehicle.deviceName ?? "Unnamed"}
                            </span>{" "}
                            <span className="text-slate-500">
                              ({vehicle.deviceId})
                            </span>
                          </span>
                        ) : (
                          <span className="italic text-slate-500">
                            No controller assigned
                          </span>
                        )}
                      </div>
                      {vehicle.deviceId ? (
                        <button
                          type="button"
                          onClick={() =>
                            startEditing(vehicle.deviceId!, vehicle.deviceName)
                          }
                          className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-sky-400 hover:bg-slate-800 hover:text-sky-300"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
