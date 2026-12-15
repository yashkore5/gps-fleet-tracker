import {
  AlertCircle,
  Bell,
  CheckCheck,
  Crosshair,
  Home,
  MapPinned,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  createGeofence,
  deleteGeofence,
  markAlertRead,
  markAllAlertsRead,
  updateGeofence,
} from "../api/tracking";
import { formatIst } from "../lib/fleet";
import type {
  AlertItem,
  Geofence,
  GeofenceCategory,
  TimeFormat,
} from "../types/tracking";

interface ZonesPanelProps {
  geofences: Geofence[];
  totalVehicles: number;
  alerts: AlertItem[];
  unreadCount: number;
  timeFormat: TimeFormat;
  isLight: boolean;
  pickCoordsActive: boolean;
  pickedCoords: { latitude: number; longitude: number } | null;
  draftRadiusMeters: number;
  onDraftRadiusChange: (radius: number) => void;
  onTogglePickCoords: (active: boolean) => void;
  onClearPickedCoords: () => void;
  onFocusZone: (fence: Geofence) => void;
  onFocusVehicle: (vehicleId: string) => void;
  onRefreshZones: () => Promise<void>;
  onRefreshAlerts: () => Promise<void>;
}

const CATEGORY_OPTIONS: Array<{ value: GeofenceCategory; label: string }> = [
  { value: "home", label: "Home Base" },
  { value: "customer", label: "Customer" },
  { value: "fuel", label: "Fuel Station" },
  { value: "other", label: "Other" },
];

const CATEGORY_BADGE: Record<GeofenceCategory, string> = {
  home: "bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30",
  customer: "bg-violet-500/15 text-violet-400 ring-1 ring-violet-500/30",
  fuel: "bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30",
  other: "bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30",
};

export function ZonesPanel({
  geofences,
  totalVehicles,
  alerts,
  unreadCount,
  timeFormat,
  isLight,
  pickCoordsActive,
  pickedCoords,
  draftRadiusMeters,
  onDraftRadiusChange,
  onTogglePickCoords,
  onClearPickedCoords,
  onFocusZone,
  onFocusVehicle,
  onRefreshZones,
  onRefreshAlerts,
}: ZonesPanelProps) {
  const [subTab, setSubTab] = useState<"zones" | "alerts">("zones");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<GeofenceCategory>("home");
  const [latInput, setLatInput] = useState("");
  const [lngInput, setLngInput] = useState("");
  const [alertOnEnter, setAlertOnEnter] = useState(true);
  const [alertOnExit, setAlertOnExit] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);

  const effectiveLat =
    pickedCoords !== null ? String(pickedCoords.latitude) : latInput;
  const effectiveLng =
    pickedCoords !== null ? String(pickedCoords.longitude) : lngInput;

  const openCreateForm = () => {
    setEditingId(null);
    setName("");
    setCategory("home");
    setLatInput("");
    setLngInput("");
    onDraftRadiusChange(300);
    setAlertOnEnter(true);
    setAlertOnExit(true);
    setFormError(null);
    onClearPickedCoords();
    setShowForm(true);
  };

  const openEditForm = (fence: Geofence) => {
    setEditingId(fence.id);
    setName(fence.name);
    setCategory(fence.category);
    setLatInput(String(fence.latitude));
    setLngInput(String(fence.longitude));
    onDraftRadiusChange(fence.radiusMeters);
    setAlertOnEnter(fence.alertOnEnter);
    setAlertOnExit(fence.alertOnExit);
    setFormError(null);
    onClearPickedCoords();
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    onTogglePickCoords(false);
    onClearPickedCoords();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const lat = Number(effectiveLat);
    const lng = Number(effectiveLng);
    if (!name.trim()) {
      setFormError("Zone name is required.");
      return;
    }
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180 ||
      (lat === 0 && lng === 0)
    ) {
      setFormError("Provide valid coordinates or pick a point on the map.");
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        name: name.trim(),
        category,
        latitude: lat,
        longitude: lng,
        radiusMeters: draftRadiusMeters,
        alertOnEnter,
        alertOnExit,
      };
      if (editingId) {
        await updateGeofence(editingId, payload);
      } else {
        await createGeofence(payload);
      }
      await onRefreshZones();
      closeForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save zone");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteGeofence(id);
      await onRefreshZones();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to delete zone",
      );
    }
  };

  const visibleAlerts = unreadOnly ? alerts.filter((a) => !a.isRead) : alerts;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 border-b border-[var(--fleet-border)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MapPinned className="h-4 w-4 text-[var(--fleet-accent)]" />
            <div>
              <h1 className="text-base font-semibold tracking-tight">
                Zones &amp; Alerts
              </h1>
              <p className="text-[11px] text-[var(--fleet-text-muted)]">
                Home base occupancy, geofences &amp; arrivals
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--fleet-accent)] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[var(--fleet-accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            New Zone
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--fleet-bg)] p-1 ring-1 ring-[var(--fleet-border)]">
          <button
            type="button"
            onClick={() => setSubTab("zones")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
              subTab === "zones"
                ? "bg-[var(--fleet-accent)] text-white"
                : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            Zones ({geofences.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("alerts")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
              subTab === "alerts"
                ? "bg-[var(--fleet-accent)] text-white"
                : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            Alerts
            {unreadCount > 0 ? (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {unreadCount}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {showForm ? (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-2.5 rounded-xl border border-[var(--fleet-accent)] bg-[var(--fleet-bg)] p-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold">
                {editingId ? "Edit Geofence Zone" : "Create Geofence Zone"}
              </span>
              <button
                type="button"
                onClick={closeForm}
                className="rounded p-0.5 text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError ? (
              <div className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-400">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{formError}</span>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                  Zone Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Home Base"
                  required
                  className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:border-[var(--fleet-accent)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as GeofenceCategory)
                  }
                  className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:border-[var(--fleet-accent)] focus:outline-none"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--fleet-text-muted)]">
                Center Coordinates
              </span>
              <button
                type="button"
                onClick={() => onTogglePickCoords(!pickCoordsActive)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  pickCoordsActive
                    ? "bg-[var(--fleet-accent)] text-white"
                    : "border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] text-[var(--fleet-text)]"
                }`}
              >
                <Crosshair className="h-3 w-3" />
                {pickCoordsActive ? "Picking on Map..." : "Pick on Map"}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="any"
                value={effectiveLat}
                onChange={(e) => {
                  onClearPickedCoords();
                  setLatInput(e.target.value);
                }}
                placeholder="Latitude"
                aria-label="Zone latitude"
                className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:border-[var(--fleet-accent)] focus:outline-none"
              />
              <input
                type="number"
                step="any"
                value={effectiveLng}
                onChange={(e) => {
                  onClearPickedCoords();
                  setLngInput(e.target.value);
                }}
                placeholder="Longitude"
                aria-label="Zone longitude"
                className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:border-[var(--fleet-accent)] focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="text-[var(--fleet-text-muted)]">Radius</span>
                <span className="font-semibold">{draftRadiusMeters} m</span>
              </div>
              <input
                type="range"
                min={50}
                max={10000}
                step={50}
                value={draftRadiusMeters}
                onChange={(e) => onDraftRadiusChange(Number(e.target.value))}
                className="w-full accent-[var(--fleet-accent)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5">
                <input
                  type="checkbox"
                  checked={alertOnEnter}
                  onChange={(e) => setAlertOnEnter(e.target.checked)}
                  className="accent-[var(--fleet-accent)]"
                />
                Alert on Enter
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5">
                <input
                  type="checkbox"
                  checked={alertOnExit}
                  onChange={(e) => setAlertOnExit(e.target.checked)}
                  className="accent-[var(--fleet-accent)]"
                />
                Alert on Exit
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-lg bg-[var(--fleet-accent)] py-1.5 text-xs font-semibold text-white hover:bg-[var(--fleet-accent-hover)] disabled:opacity-50"
            >
              {saving
                ? "Saving..."
                : editingId
                  ? "Update Zone"
                  : "Create Zone"}
            </button>
          </form>
        ) : null}

        {subTab === "zones" ? (
          geofences.length === 0 ? (
            <div className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-4 py-8 text-center text-xs text-[var(--fleet-text-muted)]">
              No geofence zones configured yet. Click <strong>New Zone</strong>{" "}
              and pick a point on the map to create your Home Base.
            </div>
          ) : (
            <div className="space-y-2.5">
              {geofences.map((fence) => (
                <div
                  key={fence.id}
                  className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onFocusZone(fence)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs font-semibold">
                          {fence.name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium capitalize ${
                            CATEGORY_BADGE[fence.category]
                          }`}
                        >
                          {fence.category}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--fleet-text-muted)]">
                        {fence.insideVehicles.length} / {totalVehicles} Vehicles
                        Inside · {fence.radiusMeters}m
                      </div>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditForm(fence)}
                        title="Edit zone"
                        className="rounded p-1 text-[var(--fleet-text-muted)] hover:bg-[var(--fleet-surface-alt)] hover:text-[var(--fleet-text)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(fence.id)}
                        title="Delete zone"
                        className="rounded p-1 text-[var(--fleet-text-muted)] hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {fence.insideVehicles.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-[var(--fleet-border)] pt-2">
                      {fence.insideVehicles.map((v) => (
                        <button
                          key={v.vehicleId}
                          type="button"
                          onClick={() => onFocusVehicle(v.vehicleId)}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition hover:opacity-85 ${
                            isLight
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-emerald-950/80 text-emerald-300 ring-1 ring-emerald-700/60"
                          }`}
                        >
                          {v.deviceName ?? v.vehicleNumber}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--fleet-text-muted)]">
                <input
                  type="checkbox"
                  checked={unreadOnly}
                  onChange={(e) => setUnreadOnly(e.target.checked)}
                  className="accent-[var(--fleet-accent)]"
                />
                Unread only
              </label>
              {unreadCount > 0 ? (
                <button
                  type="button"
                  onClick={async () => {
                    await markAllAlertsRead();
                    await onRefreshAlerts();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-2.5 py-1 text-[11px] font-medium hover:text-[var(--fleet-accent)]"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark All Read
                </button>
              ) : null}
            </div>

            {visibleAlerts.length === 0 ? (
              <div className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-4 py-8 text-center text-xs text-[var(--fleet-text-muted)]">
                {unreadOnly ? "No unread alerts." : "No geofence alerts yet."}
              </div>
            ) : (
              visibleAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className={`rounded-xl border p-2.5 text-xs ${
                    alert.isRead
                      ? "border-[var(--fleet-border)] bg-[var(--fleet-bg)] opacity-75"
                      : "border-[var(--fleet-accent)] bg-[var(--fleet-accent-soft)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium">{alert.message}</div>
                      <div className="mt-1 text-[10px] text-[var(--fleet-text-muted)]">
                        {formatIst(alert.triggeredAt, timeFormat)}
                      </div>
                    </div>
                    {!alert.isRead ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await markAlertRead(alert.id);
                          await onRefreshAlerts();
                        }}
                        className="shrink-0 rounded-md border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-0.5 text-[10px] font-medium hover:text-[var(--fleet-accent)]"
                      >
                        Mark read
                      </button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
