import {
  Check,
  Cpu,
  FileBarChart2,
  Fuel,
  Gauge,
  History,
  MapPinned,
  Pencil,
  Radio,
  RefreshCw,
  Route,
  Search,
  Settings,
  SlidersHorizontal,
  Truck,
  X,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import {
  getDisplayVehicleStatus,
  getVehicleDisplayLabel,
  hasValidCoordinates,
} from "../lib/fleet";
import type { DisplayVehicleStatus, LiveVehicle } from "../types/tracking";

export type ConnectionState = "connected" | "connecting" | "disconnected";
export type SidebarSection =
  | "vehicles"
  | "history"
  | "reports"
  | "zones"
  | "trips"
  | "operations"
  | "manage"
  | "settings";

interface FleetSidebarProps {
  section: SidebarSection;
  onSectionChange: (section: SidebarSection) => void;
  vehicles: LiveVehicle[];
  selectedVehicleId: string | null;
  connectionState: ConnectionState;
  loading: boolean;
  error: string | null;
  isLight: boolean;
  unreadAlertsCount?: number;
  onSelectVehicle: (vehicleId: string) => void;
  onRenameDevice: (deviceId: string, deviceName: string) => Promise<void>;
  onRetryFetch: () => void;
  dailyPanelContent?: ReactNode;
  historyContent?: ReactNode;
  reportsContent?: ReactNode;
  zonesContent?: ReactNode;
  tripsContent?: ReactNode;
  operationsContent?: ReactNode;
  manageContent?: ReactNode;
  settingsContent?: ReactNode;
}

const DISPLAY_BADGE: Record<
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

const CONNECTION_BADGE: Record<
  ConnectionState,
  { label: string; darkClass: string; lightClass: string }
> = {
  connected: {
    label: "Live",
    darkClass: "bg-emerald-950 text-emerald-300 ring-1 ring-emerald-700/70",
    lightClass: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300",
  },
  connecting: {
    label: "Connecting",
    darkClass: "bg-amber-950 text-amber-300 ring-1 ring-amber-700/70",
    lightClass: "bg-amber-100 text-amber-800 ring-1 ring-amber-300",
  },
  disconnected: {
    label: "Offline",
    darkClass: "bg-rose-950 text-rose-300 ring-1 ring-rose-700/70",
    lightClass: "bg-rose-100 text-rose-800 ring-1 ring-rose-300",
  },
};

const NAV_ITEMS: Array<{
  id: SidebarSection;
  label: string;
  icon: typeof Truck;
}> = [
  { id: "vehicles", label: "Vehicles", icon: Truck },
  { id: "history", label: "Playback", icon: History },
  { id: "reports", label: "Reports", icon: FileBarChart2 },
  { id: "zones", label: "Zones", icon: MapPinned },
  { id: "trips", label: "Trips", icon: Route },
  { id: "operations", label: "Fuel & Maint", icon: Fuel },
  { id: "manage", label: "Manage", icon: SlidersHorizontal },
];

export function FleetSidebar({
  section,
  onSectionChange,
  vehicles,
  selectedVehicleId,
  connectionState,
  loading,
  error,
  isLight,
  unreadAlertsCount = 0,
  onSelectVehicle,
  onRenameDevice,
  onRetryFetch,
  dailyPanelContent,
  historyContent,
  reportsContent,
  zonesContent,
  tripsContent,
  operationsContent,
  manageContent,
  settingsContent,
}: FleetSidebarProps) {
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [saving, setSaving] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<DisplayVehicleStatus | "all">(
    "all",
  );

  const counts = vehicles.reduce(
    (acc, v) => {
      acc[getDisplayVehicleStatus(v)] += 1;
      return acc;
    },
    { moving: 0, stopped: 0, delayed: 0, offline: 0 },
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredVehicles = vehicles.filter((vehicle) => {
    const displayStatus = getDisplayVehicleStatus(vehicle);
    if (statusFilter !== "all" && displayStatus !== statusFilter) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    return (
      vehicle.vehicleNumber.toLowerCase().includes(normalizedQuery) ||
      vehicle.vehicleName.toLowerCase().includes(normalizedQuery) ||
      (vehicle.deviceName ?? "").toLowerCase().includes(normalizedQuery) ||
      (vehicle.deviceId ?? "").toLowerCase().includes(normalizedQuery)
    );
  });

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
    <div className="print-sidebar-shell flex h-full shrink-0">
      {/* Column 1: Multi-section Navigation Rail */}
      <nav
        aria-label="Workspace sections"
        className="print:hidden flex h-full w-16 shrink-0 flex-col items-center justify-between border-r border-[var(--fleet-border)] bg-[var(--fleet-bg)] py-2.5 text-[var(--fleet-text)]"
      >
        <div className="flex w-full flex-col items-center gap-1.5 px-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            const showAlertBadge = item.id === "zones" && unreadAlertsCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSectionChange(item.id)}
                aria-current={active ? "page" : undefined}
                className={`relative flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 text-center text-[10px] leading-tight font-medium transition ${
                  active
                    ? "bg-[var(--fleet-accent)] text-white shadow-sm"
                    : "text-[var(--fleet-text-muted)] hover:bg-[var(--fleet-surface-alt)] hover:text-[var(--fleet-text)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
                {showAlertBadge ? (
                  <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                    {unreadAlertsCount > 9 ? "9+" : unreadAlertsCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="w-full px-1.5">
          <button
            type="button"
            onClick={() => onSectionChange("settings")}
            aria-current={section === "settings" ? "page" : undefined}
            className={`flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 text-[10px] font-medium transition ${
              section === "settings"
                ? "bg-[var(--fleet-accent)] text-white shadow-sm"
                : "text-[var(--fleet-text-muted)] hover:bg-[var(--fleet-surface-alt)] hover:text-[var(--fleet-text)]"
            }`}
          >
            <Settings className="h-4 w-4" />
            <span>Settings</span>
          </button>
        </div>
      </nav>

      {/* Column 2: Active Module Column */}
      <aside
        className={`print-report-aside flex h-full shrink-0 flex-col border-r border-[var(--fleet-border)] bg-[var(--fleet-surface)] text-[var(--fleet-text)] ${
          section === "reports" ||
          section === "zones" ||
          section === "trips" ||
          section === "operations" ||
          section === "manage"
            ? "w-[430px]"
            : "w-80"
        }`}
      >
        {section === "history" ? (
          <div className="flex min-h-0 flex-1 flex-col">{historyContent}</div>
        ) : section === "reports" ? (
          <div className="flex min-h-0 flex-1 flex-col">{reportsContent}</div>
        ) : section === "zones" ? (
          <div className="flex min-h-0 flex-1 flex-col">{zonesContent}</div>
        ) : section === "trips" ? (
          <div className="flex min-h-0 flex-1 flex-col">{tripsContent}</div>
        ) : section === "operations" ? (
          <div className="flex min-h-0 flex-1 flex-col">{operationsContent}</div>
        ) : section === "manage" ? (
          <div className="flex min-h-0 flex-1 flex-col">{manageContent}</div>
        ) : section === "settings" ? (
          <div className="flex min-h-0 flex-1 flex-col">{settingsContent}</div>
        ) : (
          <>
            <div className="border-b border-[var(--fleet-border)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h1 className="text-base font-semibold tracking-tight">
                    Vehicles
                  </h1>
                  <p className="text-[11px] text-[var(--fleet-text-muted)]">
                    Click a vehicle for daily trip report
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    isLight ? conn.lightClass : conn.darkClass
                  }`}
                >
                  <Radio className="h-3 w-3" />
                  {conn.label}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-5 gap-1 text-center">
                <button
                  type="button"
                  onClick={() => setStatusFilter("all")}
                  className={`rounded-lg px-1 py-1.5 transition ${
                    statusFilter === "all"
                      ? "bg-[var(--fleet-accent-soft)] ring-1 ring-[var(--fleet-accent)]"
                      : "bg-[var(--fleet-surface-alt)] hover:opacity-90"
                  }`}
                >
                  <div className="text-xs font-semibold">{vehicles.length}</div>
                  <div className="text-[9px] text-[var(--fleet-text-muted)]">
                    All
                  </div>
                </button>
                {(
                  [
                    { key: "moving", label: "Move", color: "text-emerald-400" },
                    { key: "stopped", label: "Stop", color: "text-sky-400" },
                    { key: "delayed", label: "Delay", color: "text-amber-400" },
                    { key: "offline", label: "Off", color: "text-rose-400" },
                  ] as Array<{
                    key: DisplayVehicleStatus;
                    label: string;
                    color: string;
                  }>
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() =>
                      setStatusFilter((prev) =>
                        prev === item.key ? "all" : item.key,
                      )
                    }
                    className={`rounded-lg px-1 py-1.5 transition ${
                      statusFilter === item.key
                        ? "bg-[var(--fleet-accent-soft)] ring-1 ring-[var(--fleet-accent)]"
                        : "bg-[var(--fleet-surface-alt)] hover:opacity-90"
                    }`}
                  >
                    <div className={`text-xs font-semibold ${item.color}`}>
                      {counts[item.key]}
                    </div>
                    <div className="text-[9px] text-[var(--fleet-text-muted)]">
                      {item.label}
                    </div>
                  </button>
                ))}
              </div>

              <div className="relative mt-2.5">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fleet-text-muted)]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter name, plate, or device ID..."
                  aria-label="Search vehicles"
                  className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] py-1.5 pr-2.5 pl-8 text-xs text-[var(--fleet-text)] placeholder:text-[var(--fleet-text-muted)] focus:border-[var(--fleet-accent)] focus:outline-none"
                />
              </div>
            </div>

            {error ? (
              <div className="flex items-center justify-between gap-2 border-b border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-400">
                <span className="truncate">{error}</span>
                <button
                  type="button"
                  onClick={onRetryFetch}
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-500"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry
                </button>
              </div>
            ) : null}

            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {loading && vehicles.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--fleet-text-muted)]">
                  Loading fleet telemetry...
                </div>
              ) : filteredVehicles.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--fleet-text-muted)]">
                  No matching vehicles found.
                </div>
              ) : (
                filteredVehicles.map((vehicle) => {
                  const displayStatus = getDisplayVehicleStatus(vehicle);
                  const statusStyle = DISPLAY_BADGE[displayStatus];
                  const isSelected = vehicle.vehicleId === selectedVehicleId;
                  const isEditing =
                    vehicle.deviceId !== null &&
                    editingDeviceId === vehicle.deviceId;
                  const hasFix = hasValidCoordinates(vehicle);
                  const { primary, secondary } = getVehicleDisplayLabel(vehicle);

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
                      className={`cursor-pointer rounded-xl border p-2.5 transition ${
                        isSelected
                          ? "border-[var(--fleet-accent)] bg-[var(--fleet-accent-soft)] ring-1 ring-[var(--fleet-accent-ring)]"
                          : "border-[var(--fleet-border)] bg-[var(--fleet-bg)] hover:bg-[var(--fleet-surface-alt)]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">
                            {primary}
                          </div>
                          {secondary ? (
                            <div className="truncate text-[11px] text-[var(--fleet-text-muted)]">
                              {secondary}
                            </div>
                          ) : null}
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            isLight
                              ? statusStyle.lightClass
                              : statusStyle.darkClass
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${statusStyle.dotClass}`}
                          />
                          {statusStyle.label}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1 text-[var(--fleet-text-muted)]">
                          <Gauge className="h-3.5 w-3.5" />
                          <span className="font-medium text-[var(--fleet-text)]">
                            {vehicle.speed !== null
                              ? `${Math.round(vehicle.speed)} km/h`
                              : "-- km/h"}
                          </span>
                        </span>
                        {!hasFix ? (
                          <span className="text-[10px] text-[var(--fleet-text-muted)]">
                            No GPS fix
                          </span>
                        ) : null}
                      </div>

                      <div
                        className="mt-2 border-t border-[var(--fleet-border)] pt-2"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        {isEditing && vehicle.deviceId ? (
                          <form
                            onSubmit={(e) =>
                              void handleSave(e, vehicle.deviceId!)
                            }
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
                                className="min-w-0 flex-1 rounded-md border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1 text-xs text-[var(--fleet-text)] focus:border-[var(--fleet-accent)] focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={saving}
                                title="Save controller name"
                                className="inline-flex items-center gap-1 rounded-md bg-[var(--fleet-accent)] px-2 py-1 text-xs font-medium text-white hover:bg-[var(--fleet-accent-hover)] disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={cancelEditing}
                                disabled={saving}
                                title="Cancel"
                                className="inline-flex items-center rounded-md border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-1 text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)] disabled:opacity-50"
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
                            <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--fleet-text-muted)]">
                              <Cpu className="h-3 w-3 shrink-0" />
                              {vehicle.deviceId ? (
                                <span className="truncate">
                                  <span className="text-[var(--fleet-text)]">
                                    {vehicle.deviceName ?? "Unnamed"}
                                  </span>{" "}
                                  <span>({vehicle.deviceId})</span>
                                </span>
                              ) : (
                                <span className="italic">
                                  No controller assigned
                                </span>
                              )}
                            </div>
                            {vehicle.deviceId ? (
                              <button
                                type="button"
                                onClick={() =>
                                  startEditing(
                                    vehicle.deviceId!,
                                    vehicle.deviceName,
                                  )
                                }
                                className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--fleet-accent)] hover:bg-[var(--fleet-accent-soft)]"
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
          </>
        )}
      </aside>

      {/* Column 3: Contextual Vehicle Daily Report Panel */}
      {section === "vehicles" && dailyPanelContent ? dailyPanelContent : null}
    </div>
  );
}
