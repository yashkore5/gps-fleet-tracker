import axios from "axios";
import {
  AlertCircle,
  Check,
  Cpu,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  createDevice,
  createVehicle,
  deleteDevice,
  deleteVehicle,
  fetchDevices,
  fetchVehicles,
  updateDevice,
  updateVehicle,
} from "../api/tracking";
import type {
  DeviceSummary,
  ManagedVehicle,
  ManagedVehicleStatus,
  VehicleStatus,
} from "../types/tracking";

interface ManageFleetPanelProps {
  isLight: boolean;
  onFleetChanged: () => Promise<void> | void;
}

const DEVICE_BADGE: Record<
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

function getApiErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err)) {
    const apiErr = (err.response?.data as { error?: unknown } | undefined)?.error;
    if (typeof apiErr === "string" && apiErr.trim()) {
      return apiErr;
    }
  }
  return err instanceof Error ? err.message : fallback;
}

export function ManageFleetPanel({
  isLight,
  onFleetChanged,
}: ManageFleetPanelProps) {
  const [subTab, setSubTab] = useState<"vehicles" | "devices">("vehicles");
  const [vehicles, setVehicles] = useState<ManagedVehicle[]>([]);
  const [devices, setDevices] = useState<DeviceSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Add Vehicle state
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [vNumber, setVNumber] = useState("");
  const [vName, setVName] = useState("");
  const [vType, setVType] = useState("Truck");
  const [vStatus, setVStatus] = useState<ManagedVehicleStatus>("active");
  const [vDeviceMode, setVDeviceMode] = useState<"none" | "existing" | "new">("none");
  const [vExistingDeviceId, setVExistingDeviceId] = useState("");
  const [vNewDeviceId, setVNewDeviceId] = useState("");
  const [vNewDeviceName, setVNewDeviceName] = useState("");
  const [savingVehicle, setSavingVehicle] = useState(false);

  // Edit Vehicle state
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [editVNumber, setEditVNumber] = useState("");
  const [editVName, setEditVName] = useState("");
  const [editVType, setEditVType] = useState("");
  const [editVStatus, setEditVStatus] = useState<ManagedVehicleStatus>("active");

  // Delete Vehicle confirmation modal
  const [confirmDeleteVehicle, setConfirmDeleteVehicle] =
    useState<ManagedVehicle | null>(null);
  const [deleteVehicleHistory, setDeleteVehicleHistory] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Add Device state
  const [showAddDevice, setShowAddDevice] = useState(false);
  const [dId, setDId] = useState("");
  const [dName, setDName] = useState("");
  const [dVehicleId, setDVehicleId] = useState("");
  const [savingDevice, setSavingDevice] = useState(false);

  // Inline Device Rename & busy state
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [editDeviceName, setEditDeviceName] = useState("");
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [confirmDeleteDevice, setConfirmDeleteDevice] =
    useState<DeviceSummary | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [vList, dList] = await Promise.all([fetchVehicles(), fetchDevices()]);
      setVehicles(vList);
      setDevices(dList);
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to load vehicles and devices"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const unassignedDevices = useMemo(
    () => devices.filter((d) => d.vehicleId === null),
    [devices],
  );

  const vehicleById = useMemo(
    () => new Map(vehicles.map((v) => [v.vehicleId, v])),
    [vehicles],
  );

  const q = searchQuery.trim().toLowerCase();
  const filteredVehicles = useMemo(() => {
    if (!q) return vehicles;
    return vehicles.filter(
      (v) =>
        v.vehicleNumber.toLowerCase().includes(q) ||
        v.vehicleName.toLowerCase().includes(q) ||
        v.vehicleType.toLowerCase().includes(q) ||
        (v.device?.deviceId ?? "").toLowerCase().includes(q) ||
        (v.device?.deviceName ?? "").toLowerCase().includes(q),
    );
  }, [vehicles, q]);

  const filteredDevices = useMemo(() => {
    if (!q) return devices;
    return devices.filter((d) => {
      const v = d.vehicleId ? vehicleById.get(d.vehicleId) : undefined;
      return (
        d.deviceId.toLowerCase().includes(q) ||
        d.deviceName.toLowerCase().includes(q) ||
        (v?.vehicleNumber ?? "").toLowerCase().includes(q) ||
        (v?.vehicleName ?? "").toLowerCase().includes(q)
      );
    });
  }, [devices, vehicleById, q]);

  const refreshAll = async () => {
    await loadData();
    await onFleetChanged();
  };

  const handleCreateVehicle = async (e: FormEvent) => {
    e.preventDefault();
    if (!vNumber.trim() || !vName.trim() || !vType.trim()) {
      setError("Vehicle number, name, and type are required.");
      return;
    }

    const chosenDeviceId =
      vDeviceMode === "existing"
        ? vExistingDeviceId.trim()
        : vDeviceMode === "new"
          ? vNewDeviceId.trim()
          : "";

    setSavingVehicle(true);
    setError(null);
    try {
      await createVehicle({
        vehicleNumber: vNumber.trim().toUpperCase(),
        vehicleName: vName.trim(),
        vehicleType: vType.trim(),
        status: vStatus,
        ...(chosenDeviceId ? { deviceId: chosenDeviceId } : {}),
        ...(vDeviceMode === "new" && vNewDeviceName.trim()
          ? { deviceName: vNewDeviceName.trim() }
          : {}),
      });
      setVNumber("");
      setVName("");
      setVType("Truck");
      setVStatus("active");
      setVDeviceMode("none");
      setVExistingDeviceId("");
      setVNewDeviceId("");
      setVNewDeviceName("");
      setShowAddVehicle(false);
      await refreshAll();
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to create vehicle"));
    } finally {
      setSavingVehicle(false);
    }
  };

  const startEditVehicle = (v: ManagedVehicle) => {
    setEditingVehicleId(v.vehicleId);
    setEditVNumber(v.vehicleNumber);
    setEditVName(v.vehicleName);
    setEditVType(v.vehicleType);
    setEditVStatus(v.status);
  };

  const handleSaveEditVehicle = async (e: FormEvent, vehicleId: string) => {
    e.preventDefault();
    if (!editVNumber.trim() || !editVName.trim() || !editVType.trim()) {
      setError("Vehicle number, name, and type cannot be empty.");
      return;
    }
    setSavingVehicle(true);
    setError(null);
    try {
      await updateVehicle(vehicleId, {
        vehicleNumber: editVNumber.trim().toUpperCase(),
        vehicleName: editVName.trim(),
        vehicleType: editVType.trim(),
        status: editVStatus,
      });
      setEditingVehicleId(null);
      await refreshAll();
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to update vehicle"));
    } finally {
      setSavingVehicle(false);
    }
  };

  const handleConfirmDeleteVehicle = async () => {
    if (!confirmDeleteVehicle) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteVehicle(confirmDeleteVehicle.vehicleId, deleteVehicleHistory);
      setConfirmDeleteVehicle(null);
      setDeleteVehicleHistory(false);
      await refreshAll();
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to delete vehicle"));
    } finally {
      setDeleting(false);
    }
  };

  const handleCreateDevice = async (e: FormEvent) => {
    e.preventDefault();
    if (!dId.trim() || !dName.trim()) {
      setError("Device ID and Device Name are required.");
      return;
    }
    setSavingDevice(true);
    setError(null);
    try {
      await createDevice({
        deviceId: dId.trim(),
        deviceName: dName.trim(),
        vehicleId: dVehicleId || null,
      });
      setDId("");
      setDName("");
      setDVehicleId("");
      setShowAddDevice(false);
      await refreshAll();
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to register device"));
    } finally {
      setSavingDevice(false);
    }
  };

  const handleReassignDevice = async (deviceId: string, nextVehicleId: string) => {
    setBusyDeviceId(deviceId);
    setError(null);
    try {
      await updateDevice(deviceId, {
        vehicleId: nextVehicleId ? nextVehicleId : null,
      });
      await refreshAll();
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to reassign device"));
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleSaveDeviceName = async (e: FormEvent, deviceId: string) => {
    e.preventDefault();
    if (!editDeviceName.trim()) {
      setError("Device name cannot be empty.");
      return;
    }
    setBusyDeviceId(deviceId);
    setError(null);
    try {
      await updateDevice(deviceId, { deviceName: editDeviceName.trim() });
      setEditingDeviceId(null);
      await refreshAll();
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to rename device"));
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleConfirmDeleteDevice = async () => {
    if (!confirmDeleteDevice) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteDevice(confirmDeleteDevice.deviceId);
      setConfirmDeleteDevice(null);
      await refreshAll();
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to delete device"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 border-b border-[var(--fleet-border)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Truck className="h-4 w-4 text-[var(--fleet-accent)]" />
            <div>
              <h1 className="text-base font-semibold tracking-tight">
                Manage Fleet
              </h1>
              <p className="text-[11px] text-[var(--fleet-text-muted)]">
                Add/edit vehicles, register &amp; reassign GPS trackers
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              subTab === "vehicles"
                ? setShowAddVehicle((v) => !v)
                : setShowAddDevice((v) => !v)
            }
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--fleet-accent)] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[var(--fleet-accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            {subTab === "vehicles" ? "Add Vehicle" : "Add Device"}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--fleet-bg)] p-1 ring-1 ring-[var(--fleet-border)]">
          <button
            type="button"
            onClick={() => setSubTab("vehicles")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
              subTab === "vehicles"
                ? "bg-[var(--fleet-accent)] text-white"
                : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
            }`}
          >
            <Truck className="h-3.5 w-3.5" />
            Vehicles ({vehicles.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("devices")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
              subTab === "devices"
                ? "bg-[var(--fleet-accent)] text-white"
                : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            Devices ({devices.length})
          </button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fleet-text-muted)]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              subTab === "vehicles"
                ? "Filter plate, vehicle name, type, or device..."
                : "Filter device ID, name, or assigned vehicle..."
            }
            className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] py-1.5 pr-2.5 pl-8 text-xs text-[var(--fleet-text)] placeholder:text-[var(--fleet-text-muted)] focus:border-[var(--fleet-accent)] focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {error ? (
          <div className="flex items-start justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-rose-400 hover:text-rose-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}

        {subTab === "vehicles" ? (
          <>
            {showAddVehicle ? (
              <form
                onSubmit={(e) => void handleCreateVehicle(e)}
                className="space-y-2.5 rounded-xl border border-[var(--fleet-accent)] bg-[var(--fleet-bg)] p-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Add New Vehicle</span>
                  <button
                    type="button"
                    onClick={() => setShowAddVehicle(false)}
                    className="rounded p-0.5 text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Vehicle Number *
                    </label>
                    <input
                      type="text"
                      value={vNumber}
                      onChange={(e) => setVNumber(e.target.value)}
                      placeholder="MH02AB1234"
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs uppercase focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Vehicle Name *
                    </label>
                    <input
                      type="text"
                      value={vName}
                      onChange={(e) => setVName(e.target.value)}
                      placeholder="Mumbai Express 1"
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Vehicle Type *
                    </label>
                    <input
                      type="text"
                      value={vType}
                      onChange={(e) => setVType(e.target.value)}
                      placeholder="Truck / Van / Bus"
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Status
                    </label>
                    <select
                      value={vStatus}
                      onChange={(e) =>
                        setVStatus(e.target.value as ManagedVehicleStatus)
                      }
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                    GPS Tracker Assignment (Optional)
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: "none", label: "None" },
                        { id: "existing", label: "Unassigned" },
                        { id: "new", label: "New Device" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setVDeviceMode(opt.id)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                          vDeviceMode === opt.id
                            ? "border-[var(--fleet-accent)] bg-[var(--fleet-accent-soft)] text-[var(--fleet-accent)]"
                            : "border-[var(--fleet-border)] bg-[var(--fleet-surface)] text-[var(--fleet-text-muted)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {vDeviceMode === "existing" ? (
                  <select
                    value={vExistingDeviceId}
                    onChange={(e) => setVExistingDeviceId(e.target.value)}
                    className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                  >
                    <option value="">Select unassigned device...</option>
                    {unassignedDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.deviceName} ({d.deviceId})
                      </option>
                    ))}
                  </select>
                ) : null}

                {vDeviceMode === "new" ? (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={vNewDeviceId}
                      onChange={(e) => setVNewDeviceId(e.target.value)}
                      placeholder="Device ID (e.g. GPS-031)"
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                    />
                    <input
                      type="text"
                      value={vNewDeviceName}
                      onChange={(e) => setVNewDeviceName(e.target.value)}
                      placeholder="Tracker Name (optional)"
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={savingVehicle}
                  className="w-full rounded-lg bg-[var(--fleet-accent)] py-1.5 text-xs font-semibold text-white hover:bg-[var(--fleet-accent-hover)] disabled:opacity-50"
                >
                  {savingVehicle ? "Creating Vehicle..." : "Create Vehicle"}
                </button>
              </form>
            ) : null}

            {loading && vehicles.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--fleet-text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--fleet-accent)]" />
                <span>Loading vehicles...</span>
              </div>
            ) : filteredVehicles.length === 0 ? (
              <div className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-4 py-8 text-center text-xs text-[var(--fleet-text-muted)]">
                No vehicles match the current filter.
              </div>
            ) : (
              <div className="space-y-2">
                {filteredVehicles.map((v) => {
                  const isEditing = editingVehicleId === v.vehicleId;
                  return (
                    <div
                      key={v.vehicleId}
                      className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-3 text-xs"
                    >
                      {isEditing ? (
                        <form
                          onSubmit={(e) =>
                            void handleSaveEditVehicle(e, v.vehicleId)
                          }
                          className="space-y-2"
                        >
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={editVNumber}
                              onChange={(e) => setEditVNumber(e.target.value)}
                              required
                              aria-label="Vehicle number"
                              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1 text-xs uppercase focus:outline-none"
                            />
                            <input
                              type="text"
                              value={editVName}
                              onChange={(e) => setEditVName(e.target.value)}
                              required
                              aria-label="Vehicle name"
                              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1 text-xs focus:outline-none"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={editVType}
                              onChange={(e) => setEditVType(e.target.value)}
                              required
                              aria-label="Vehicle type"
                              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1 text-xs focus:outline-none"
                            />
                            <select
                              value={editVStatus}
                              onChange={(e) =>
                                setEditVStatus(
                                  e.target.value as ManagedVehicleStatus,
                                )
                              }
                              aria-label="Vehicle status"
                              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1 text-xs focus:outline-none"
                            >
                              <option value="active">Active</option>
                              <option value="inactive">Inactive</option>
                            </select>
                          </div>
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingVehicleId(null)}
                              className="rounded-md border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-2.5 py-1 text-[11px]"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={savingVehicle}
                              className="inline-flex items-center gap-1 rounded-md bg-[var(--fleet-accent)] px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              <Check className="h-3 w-3" />
                              Save
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-semibold">
                                  {v.vehicleNumber}
                                </span>
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                                    v.status === "active"
                                      ? isLight
                                        ? "bg-emerald-100 text-emerald-800"
                                        : "bg-emerald-950/80 text-emerald-300"
                                      : isLight
                                        ? "bg-slate-200 text-slate-700"
                                        : "bg-slate-800 text-slate-300"
                                  }`}
                                >
                                  {v.status}
                                </span>
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-[var(--fleet-text-muted)]">
                                {v.vehicleName} · {v.vehicleType}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEditVehicle(v)}
                                title="Edit vehicle"
                                className="rounded p-1 text-[var(--fleet-text-muted)] hover:bg-[var(--fleet-surface-alt)] hover:text-[var(--fleet-text)]"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteVehicleHistory(false);
                                  setConfirmDeleteVehicle(v);
                                }}
                                title="Delete vehicle"
                                className="rounded p-1 text-[var(--fleet-text-muted)] hover:bg-rose-500/15 hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="mt-2 flex items-center justify-between border-t border-[var(--fleet-border)] pt-2 text-[11px] text-[var(--fleet-text-muted)]">
                            <span className="inline-flex items-center gap-1 truncate">
                              <Cpu className="h-3 w-3 shrink-0" />
                              {v.device ? (
                                <span className="truncate">
                                  <span className="text-[var(--fleet-text)]">
                                    {v.device.deviceName}
                                  </span>{" "}
                                  ({v.device.deviceId})
                                </span>
                              ) : (
                                <span className="italic">Unassigned</span>
                              )}
                            </span>
                            {v.device ? (
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                                  isLight
                                    ? DEVICE_BADGE[v.device.status].lightClass
                                    : DEVICE_BADGE[v.device.status].darkClass
                                }`}
                              >
                                {DEVICE_BADGE[v.device.status].label}
                              </span>
                            ) : null}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <>
            {showAddDevice ? (
              <form
                onSubmit={(e) => void handleCreateDevice(e)}
                className="space-y-2.5 rounded-xl border border-[var(--fleet-accent)] bg-[var(--fleet-bg)] p-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Register GPS Device</span>
                  <button
                    type="button"
                    onClick={() => setShowAddDevice(false)}
                    className="rounded p-0.5 text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Device ID *
                    </label>
                    <input
                      type="text"
                      value={dId}
                      onChange={(e) => setDId(e.target.value)}
                      placeholder="GPS-031"
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Device Name *
                    </label>
                    <input
                      type="text"
                      value={dName}
                      onChange={(e) => setDName(e.target.value)}
                      placeholder="Tracker #31"
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                    Assign to Vehicle (Optional)
                  </label>
                  <select
                    value={dVehicleId}
                    onChange={(e) => setDVehicleId(e.target.value)}
                    className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                  >
                    <option value="">Unassigned</option>
                    {vehicles.map((v) => (
                      <option key={v.vehicleId} value={v.vehicleId}>
                        {v.vehicleNumber} — {v.vehicleName}
                        {v.device ? ` (currently ${v.device.deviceId})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={savingDevice}
                  className="w-full rounded-lg bg-[var(--fleet-accent)] py-1.5 text-xs font-semibold text-white hover:bg-[var(--fleet-accent-hover)] disabled:opacity-50"
                >
                  {savingDevice ? "Registering..." : "Register Device"}
                </button>
              </form>
            ) : null}

            {loading && devices.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--fleet-text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--fleet-accent)]" />
                <span>Loading devices...</span>
              </div>
            ) : filteredDevices.length === 0 ? (
              <div className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-4 py-8 text-center text-xs text-[var(--fleet-text-muted)]">
                No GPS devices match the current filter.
              </div>
            ) : (
              <div className="space-y-2">
                {filteredDevices.map((d) => {
                  const badge = DEVICE_BADGE[d.status];
                  const isRenaming = editingDeviceId === d.deviceId;
                  const isBusy = busyDeviceId === d.deviceId;

                  return (
                    <div
                      key={d.deviceId}
                      className="space-y-2 rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {isRenaming ? (
                            <form
                              onSubmit={(e) =>
                                void handleSaveDeviceName(e, d.deviceId)
                              }
                              className="flex items-center gap-1.5"
                            >
                              <input
                                type="text"
                                value={editDeviceName}
                                onChange={(e) =>
                                  setEditDeviceName(e.target.value)
                                }
                                autoFocus
                                className="min-w-0 flex-1 rounded-md border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1 text-xs focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={isBusy}
                                className="rounded-md bg-[var(--fleet-accent)] px-2 py-1 text-[11px] font-semibold text-white"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingDeviceId(null)}
                                className="rounded-md border border-[var(--fleet-border)] px-1.5 py-1 text-[11px]"
                              >
                                Cancel
                              </button>
                            </form>
                          ) : (
                            <>
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-semibold">
                                  {d.deviceName}
                                </span>
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                                    isLight ? badge.lightClass : badge.darkClass
                                  }`}
                                >
                                  {badge.label}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--fleet-text-muted)]">
                                ID: {d.deviceId}
                              </div>
                            </>
                          )}
                        </div>

                        {!isRenaming ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDeviceId(d.deviceId);
                                setEditDeviceName(d.deviceName);
                              }}
                              title="Rename device"
                              className="rounded p-1 text-[var(--fleet-text-muted)] hover:bg-[var(--fleet-surface-alt)] hover:text-[var(--fleet-text)]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDevice(d)}
                              title="Delete device"
                              className="rounded p-1 text-[var(--fleet-text-muted)] hover:bg-rose-500/15 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2 border-t border-[var(--fleet-border)] pt-2">
                        <label
                          htmlFor={`reassign-${d.deviceId}`}
                          className="shrink-0 text-[11px] text-[var(--fleet-text-muted)]"
                        >
                          Assigned to:
                        </label>
                        <select
                          id={`reassign-${d.deviceId}`}
                          value={d.vehicleId ?? ""}
                          disabled={isBusy}
                          onChange={(e) =>
                            void handleReassignDevice(d.deviceId, e.target.value)
                          }
                          className="min-w-0 flex-1 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1 text-xs focus:outline-none disabled:opacity-50"
                        >
                          <option value="">Unassigned</option>
                          {vehicles.map((v) => (
                            <option key={v.vehicleId} value={v.vehicleId}>
                              {v.vehicleNumber} ({v.vehicleName})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Delete Vehicle Confirmation Modal */}
      {confirmDeleteVehicle ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-sm space-y-3 rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-surface)] p-4 text-xs shadow-xl">
            <h2 className="text-sm font-semibold">
              Delete Vehicle {confirmDeleteVehicle.vehicleNumber}?
            </h2>
            <p className="text-[var(--fleet-text-muted)]">
              This removes <strong>{confirmDeleteVehicle.vehicleName}</strong>,
              closes any active device assignment, unlinks its GPS tracker, and
              clears its live location marker.
            </p>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-2.5 text-[11px]">
              <input
                type="checkbox"
                checked={deleteVehicleHistory}
                onChange={(e) => setDeleteVehicleHistory(e.target.checked)}
                className="h-3.5 w-3.5 accent-rose-500"
              />
              <span>Also delete historical GPS telemetry (cannot be undone)</span>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteVehicle(null)}
                className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-3 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteVehicle()}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {deleting ? "Deleting..." : "Delete Vehicle"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Delete Device Confirmation Modal */}
      {confirmDeleteDevice ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-sm space-y-3 rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-surface)] p-4 text-xs shadow-xl">
            <h2 className="text-sm font-semibold">
              Delete Device {confirmDeleteDevice.deviceId}?
            </h2>
            <p className="text-[var(--fleet-text-muted)]">
              This closes any active assignment for{" "}
              <strong>{confirmDeleteDevice.deviceName}</strong> and removes the
              tracker record. Incoming MQTT packets for this ID will be rejected
              until re-registered.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteDevice(null)}
                className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-3 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteDevice()}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {deleting ? "Deleting..." : "Delete Device"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
