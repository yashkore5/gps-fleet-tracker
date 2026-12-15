import {
  AlertCircle,
  AlertTriangle,
  Fuel,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  createFuelLog,
  createMaintenanceLog,
  deleteFuelLog,
  deleteMaintenanceLog,
  fetchFuelLogs,
  fetchMaintenanceLogs,
  updateMaintenanceLog,
} from "../api/tracking";
import {
  formatIst,
  getIstDateString,
  getVehicleDisplayLabel,
  istDateTimeToIso,
} from "../lib/fleet";
import type {
  FuelLog,
  FuelLogsResponse,
  LiveVehicle,
  MaintenanceLog,
  MaintenanceReminderStatus,
  MaintenanceServiceType,
  TimeFormat,
} from "../types/tracking";

interface OperationsPanelProps {
  vehicles: LiveVehicle[];
  timeFormat: TimeFormat;
  isLight: boolean;
}

const SERVICE_TYPES: MaintenanceServiceType[] = [
  "Oil Change",
  "Tyres",
  "Repair",
  "Insurance/PUC",
  "General",
];

const REMINDER_BADGE: Record<
  MaintenanceReminderStatus,
  { label: string; darkClass: string; lightClass: string }
> = {
  ok: {
    label: "OK",
    darkClass: "bg-emerald-950/80 text-emerald-300 ring-1 ring-emerald-700/70",
    lightClass: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300",
  },
  due_soon: {
    label: "Due Soon",
    darkClass: "bg-amber-950/80 text-amber-300 ring-1 ring-amber-700/70",
    lightClass: "bg-amber-100 text-amber-800 ring-1 ring-amber-300",
  },
  overdue: {
    label: "Overdue",
    darkClass: "bg-rose-950/80 text-rose-300 ring-1 ring-rose-700/70",
    lightClass: "bg-rose-100 text-rose-800 ring-1 ring-rose-300",
  },
};

function toIstDateInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return getIstDateString(0, d);
}

export function OperationsPanel({
  vehicles,
  timeFormat,
  isLight,
}: OperationsPanelProps) {
  const [subTab, setSubTab] = useState<"fuel" | "maintenance">("fuel");
  const [filterVehicleId, setFilterVehicleId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [fuelData, setFuelData] = useState<FuelLogsResponse | null>(null);
  const [maintenanceLogs, setMaintenanceLogs] = useState<MaintenanceLog[]>([]);

  // Refuel form state
  const [showFuelForm, setShowFuelForm] = useState(false);
  const [fuelVehicleId, setFuelVehicleId] = useState("");
  const [fuelDate, setFuelDate] = useState(() => getIstDateString(0));
  const [liters, setLiters] = useState("");
  const [costPerLiter, setCostPerLiter] = useState("");
  const [fuelOdometer, setFuelOdometer] = useState("");
  const [stationName, setStationName] = useState("");
  const [fuelNotes, setFuelNotes] = useState("");
  const [savingFuel, setSavingFuel] = useState(false);

  // Maintenance form state
  const [showMaintForm, setShowMaintForm] = useState(false);
  const [editingMaintId, setEditingMaintId] = useState<string | null>(null);
  const [maintVehicleId, setMaintVehicleId] = useState("");
  const [serviceType, setServiceType] =
    useState<MaintenanceServiceType>("Oil Change");
  const [serviceDate, setServiceDate] = useState(() => getIstDateString(0));
  const [maintCost, setMaintCost] = useState("");
  const [maintOdometer, setMaintOdometer] = useState("");
  const [nextDueDate, setNextDueDate] = useState("");
  const [nextDueOdometer, setNextDueOdometer] = useState("");
  const [maintNotes, setMaintNotes] = useState("");
  const [savingMaint, setSavingMaint] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const vFilter = filterVehicleId || undefined;
      const [fuel, maint] = await Promise.all([
        fetchFuelLogs(vFilter),
        fetchMaintenanceLogs(vFilter),
      ]);
      setFuelData(fuel);
      setMaintenanceLogs(maint);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load operations logs",
      );
    } finally {
      setLoading(false);
    }
  }, [filterVehicleId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (vehicles.length > 0) {
      if (!fuelVehicleId) setFuelVehicleId(vehicles[0].vehicleId);
      if (!maintVehicleId) setMaintVehicleId(vehicles[0].vehicleId);
    }
  }, [vehicles, fuelVehicleId, maintVehicleId]);

  const latestOdoMap = fuelData?.latestOdometerByVehicle ?? {};

  const handleFuelVehicleSelect = (vId: string) => {
    setFuelVehicleId(vId);
    const known = latestOdoMap[vId];
    if (known !== undefined) {
      setFuelOdometer(String(known));
    }
  };

  const openFuelForm = () => {
    const targetId = filterVehicleId || fuelVehicleId || vehicles[0]?.vehicleId || "";
    setFuelVehicleId(targetId);
    const known = latestOdoMap[targetId];
    setFuelOdometer(known !== undefined ? String(known) : "");
    setLiters("");
    setCostPerLiter("");
    setStationName("");
    setFuelNotes("");
    setShowFuelForm(true);
  };

  const handleCreateFuel = async (e: FormEvent) => {
    e.preventDefault();
    const l = Number(liters);
    const cpl = Number(costPerLiter);
    const odo = fuelOdometer.trim() ? Number(fuelOdometer) : undefined;
    if (!fuelVehicleId || !Number.isFinite(l) || l <= 0 || !Number.isFinite(cpl) || cpl < 0) {
      setError("Enter valid liters and cost per liter.");
      return;
    }

    setSavingFuel(true);
    setError(null);
    try {
      await createFuelLog({
        vehicleId: fuelVehicleId,
        date: istDateTimeToIso(fuelDate, "12:00", "00"),
        liters: l,
        costPerLiter: cpl,
        totalCost: Math.round(l * cpl * 100) / 100,
        ...(odo !== undefined && Number.isFinite(odo) ? { odometerKm: odo } : {}),
        stationName: stationName.trim(),
        notes: fuelNotes.trim(),
      });
      setShowFuelForm(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save fuel log");
    } finally {
      setSavingFuel(false);
    }
  };

  const openMaintCreate = () => {
    const targetId =
      filterVehicleId || maintVehicleId || vehicles[0]?.vehicleId || "";
    setEditingMaintId(null);
    setMaintVehicleId(targetId);
    setServiceType("Oil Change");
    setServiceDate(getIstDateString(0));
    setMaintCost("");
    const known = latestOdoMap[targetId];
    setMaintOdometer(known !== undefined ? String(known) : "0");
    setNextDueDate("");
    setNextDueOdometer("");
    setMaintNotes("");
    setShowMaintForm(true);
  };

  const openMaintEdit = (log: MaintenanceLog) => {
    setEditingMaintId(log.id);
    setMaintVehicleId(log.vehicleId);
    setServiceType(log.serviceType);
    setServiceDate(toIstDateInput(log.serviceDate) || getIstDateString(0));
    setMaintCost(String(log.cost));
    setMaintOdometer(String(log.odometerKm));
    setNextDueDate(toIstDateInput(log.nextDueDate));
    setNextDueOdometer(
      log.nextDueOdometerKm !== null ? String(log.nextDueOdometerKm) : "",
    );
    setMaintNotes(log.notes);
    setShowMaintForm(true);
  };

  const handleSaveMaint = async (e: FormEvent) => {
    e.preventDefault();
    const cost = Number(maintCost);
    const odo = Number(maintOdometer);
    const nextOdo = nextDueOdometer.trim() ? Number(nextDueOdometer) : null;
    if (!maintVehicleId || !Number.isFinite(cost) || cost < 0 || !Number.isFinite(odo) || odo < 0) {
      setError("Enter valid service cost and odometer reading.");
      return;
    }

    setSavingMaint(true);
    setError(null);
    try {
      const dueDateIso = nextDueDate.trim()
        ? istDateTimeToIso(nextDueDate, "09:00", "00")
        : null;
      if (editingMaintId) {
        await updateMaintenanceLog(editingMaintId, {
          serviceType,
          serviceDate: istDateTimeToIso(serviceDate, "12:00", "00"),
          cost,
          odometerKm: odo,
          nextDueDate: dueDateIso,
          nextDueOdometerKm: nextOdo,
          notes: maintNotes.trim(),
        });
      } else {
        await createMaintenanceLog({
          vehicleId: maintVehicleId,
          serviceType,
          serviceDate: istDateTimeToIso(serviceDate, "12:00", "00"),
          cost,
          odometerKm: odo,
          nextDueDate: dueDateIso,
          nextDueOdometerKm: nextOdo,
          notes: maintNotes.trim(),
        });
      }
      setShowMaintForm(false);
      setEditingMaintId(null);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save maintenance log",
      );
    } finally {
      setSavingMaint(false);
    }
  };

  const alertMaintLogs = useMemo(
    () =>
      maintenanceLogs.filter(
        (m) => m.reminderStatus === "overdue" || m.reminderStatus === "due_soon",
      ),
    [maintenanceLogs],
  );

  const estimatedTotalCost = useMemo(() => {
    const l = Number(liters);
    const c = Number(costPerLiter);
    if (!Number.isFinite(l) || !Number.isFinite(c) || l <= 0 || c < 0) {
      return null;
    }
    return (l * c).toFixed(2);
  }, [liters, costPerLiter]);

  const fuelLogs: FuelLog[] = fuelData?.logs ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 border-b border-[var(--fleet-border)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {subTab === "fuel" ? (
              <Fuel className="h-4 w-4 text-[var(--fleet-accent)]" />
            ) : (
              <Wrench className="h-4 w-4 text-[var(--fleet-accent)]" />
            )}
            <div>
              <h1 className="text-base font-semibold tracking-tight">
                Fuel &amp; Maintenance
              </h1>
              <p className="text-[11px] text-[var(--fleet-text-muted)]">
                Refuel mileage, service logs &amp; due reminders
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={vehicles.length === 0}
            onClick={subTab === "fuel" ? openFuelForm : openMaintCreate}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--fleet-accent)] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[var(--fleet-accent-hover)] disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            {subTab === "fuel" ? "Log Fuel" : "Log Service"}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--fleet-bg)] p-1 ring-1 ring-[var(--fleet-border)]">
          <button
            type="button"
            onClick={() => setSubTab("fuel")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
              subTab === "fuel"
                ? "bg-[var(--fleet-accent)] text-white"
                : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
            }`}
          >
            <Fuel className="h-3.5 w-3.5" />
            Refueling Logs
          </button>
          <button
            type="button"
            onClick={() => setSubTab("maintenance")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
              subTab === "maintenance"
                ? "bg-[var(--fleet-accent)] text-white"
                : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
            }`}
          >
            <Wrench className="h-3.5 w-3.5" />
            Maintenance
            {alertMaintLogs.length > 0 ? (
              <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                {alertMaintLogs.length}
              </span>
            ) : null}
          </button>
        </div>

        <select
          value={filterVehicleId}
          onChange={(e) => setFilterVehicleId(e.target.value)}
          aria-label="Filter operations logs by vehicle"
          className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2.5 py-1.5 text-xs text-[var(--fleet-text)] focus:outline-none"
        >
          <option value="">All Vehicles</option>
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

      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {error ? (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {subTab === "fuel" ? (
          <>
            {fuelData ? (
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2">
                  <div className="text-[10px] text-[var(--fleet-text-muted)]">
                    Total Spend
                  </div>
                  <div className="mt-0.5 text-sm font-semibold">
                    ₹{fuelData.summary.totalCost.toLocaleString("en-IN")}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2">
                  <div className="text-[10px] text-[var(--fleet-text-muted)]">
                    Total Fuel
                  </div>
                  <div className="mt-0.5 text-sm font-semibold">
                    {fuelData.summary.totalLiters.toFixed(1)} L
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] p-2">
                  <div className="text-[10px] text-[var(--fleet-text-muted)]">
                    Avg Mileage
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-emerald-400">
                    {fuelData.summary.avgMileageKmpl !== null
                      ? `${fuelData.summary.avgMileageKmpl.toFixed(2)} km/L`
                      : "--"}
                  </div>
                </div>
              </div>
            ) : null}

            {showFuelForm ? (
              <form
                onSubmit={(e) => void handleCreateFuel(e)}
                className="space-y-2.5 rounded-xl border border-[var(--fleet-accent)] bg-[var(--fleet-bg)] p-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Log Refueling</span>
                  <button
                    type="button"
                    onClick={() => setShowFuelForm(false)}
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
                      value={fuelVehicleId}
                      onChange={(e) => handleFuelVehicleSelect(e.target.value)}
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    >
                      {vehicles.map((v) => (
                        <option key={v.vehicleId} value={v.vehicleId}>
                          {v.vehicleNumber} ({v.vehicleName})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Date (IST)
                    </label>
                    <input
                      type="date"
                      value={fuelDate}
                      onChange={(e) => setFuelDate(e.target.value)}
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Liters
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={liters}
                      onChange={(e) => setLiters(e.target.value)}
                      placeholder="40"
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Rate (₹/L)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={costPerLiter}
                      onChange={(e) => setCostPerLiter(e.target.value)}
                      placeholder="95.5"
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Odometer (km)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={fuelOdometer}
                      onChange={(e) => setFuelOdometer(e.target.value)}
                      placeholder="Auto"
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={stationName}
                    onChange={(e) => setStationName(e.target.value)}
                    placeholder="Fuel station name"
                    className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                  />
                  <div className="flex items-center justify-end rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-[11px]">
                    <span className="text-[var(--fleet-text-muted)]">Total:&nbsp;</span>
                    <span className="font-semibold">
                      {estimatedTotalCost ? `₹${estimatedTotalCost}` : "--"}
                    </span>
                  </div>
                </div>

                <input
                  type="text"
                  value={fuelNotes}
                  onChange={(e) => setFuelNotes(e.target.value)}
                  placeholder="Optional notes..."
                  className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={savingFuel}
                  className="w-full rounded-lg bg-[var(--fleet-accent)] py-1.5 text-xs font-semibold text-white hover:bg-[var(--fleet-accent-hover)] disabled:opacity-50"
                >
                  {savingFuel ? "Saving..." : "Save Fuel Log"}
                </button>
              </form>
            ) : null}

            {loading && fuelLogs.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--fleet-text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--fleet-accent)]" />
                <span>Loading fuel logs...</span>
              </div>
            ) : fuelLogs.length === 0 ? (
              <div className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-4 py-8 text-center text-xs text-[var(--fleet-text-muted)]">
                No refueling logs recorded yet.
              </div>
            ) : (
              <div className="space-y-2">
                {fuelLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-semibold">
                          {log.vehicleNumber ?? log.vehicleId}{" "}
                          <span className="font-normal text-[var(--fleet-text-muted)]">
                            · {log.liters.toFixed(2)} L @ ₹
                            {log.costPerLiter.toFixed(2)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--fleet-text-muted)]">
                          {formatIst(log.date, timeFormat)}
                          {log.stationName ? ` · ${log.stationName}` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-[var(--fleet-surface-alt)] px-2 py-0.5 text-[11px] font-semibold">
                          ₹{log.totalCost.toLocaleString("en-IN")}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteFuelLog(log.id);
                            await loadData();
                          }}
                          title="Delete fuel log"
                          className="rounded p-1 text-[var(--fleet-text-muted)] hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-between border-t border-[var(--fleet-border)] pt-2 text-[11px]">
                      <span className="text-[var(--fleet-text-muted)]">
                        Odometer: {log.odometerKm.toLocaleString("en-IN")} km
                      </span>
                      <span className="font-semibold text-emerald-400">
                        {log.calculatedMileageKmpl !== null
                          ? `${log.calculatedMileageKmpl.toFixed(2)} km/L`
                          : "Mileage: Baseline"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            {alertMaintLogs.length > 0 ? (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-amber-400">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    {alertMaintLogs.length} Service Reminder
                    {alertMaintLogs.length > 1 ? "s" : ""} Need Attention
                  </span>
                </div>
                <div className="mt-1.5 space-y-1 text-[11px]">
                  {alertMaintLogs.slice(0, 4).map((m) => (
                    <div key={`rem-${m.id}`} className="flex justify-between gap-2">
                      <span className="truncate">
                        {m.vehicleNumber ?? m.vehicleId} · {m.serviceType}
                      </span>
                      <span
                        className={`shrink-0 font-semibold ${
                          m.reminderStatus === "overdue"
                            ? "text-rose-400"
                            : "text-amber-400"
                        }`}
                      >
                        {m.reminderStatus === "overdue" ? "Overdue" : "Due Soon"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {showMaintForm ? (
              <form
                onSubmit={(e) => void handleSaveMaint(e)}
                className="space-y-2.5 rounded-xl border border-[var(--fleet-accent)] bg-[var(--fleet-bg)] p-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold">
                    {editingMaintId ? "Edit Service Log" : "Log Maintenance"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowMaintForm(false)}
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
                      value={maintVehicleId}
                      disabled={editingMaintId !== null}
                      onChange={(e) => setMaintVehicleId(e.target.value)}
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none disabled:opacity-60"
                    >
                      {vehicles.map((v) => (
                        <option key={v.vehicleId} value={v.vehicleId}>
                          {v.vehicleNumber} ({v.vehicleName})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Service Type
                    </label>
                    <select
                      value={serviceType}
                      onChange={(e) =>
                        setServiceType(e.target.value as MaintenanceServiceType)
                      }
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    >
                      {SERVICE_TYPES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Service Date
                    </label>
                    <input
                      type="date"
                      value={serviceDate}
                      onChange={(e) => setServiceDate(e.target.value)}
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Cost (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={maintCost}
                      onChange={(e) => setMaintCost(e.target.value)}
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Odometer (km)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={maintOdometer}
                      onChange={(e) => setMaintOdometer(e.target.value)}
                      required
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Next Due Date
                    </label>
                    <input
                      type="date"
                      value={nextDueDate}
                      onChange={(e) => setNextDueDate(e.target.value)}
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--fleet-text-muted)]">
                      Next Due Odo (km)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={nextDueOdometer}
                      onChange={(e) => setNextDueOdometer(e.target.value)}
                      placeholder="Optional"
                      className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2 py-1.5 text-xs focus:outline-none"
                    />
                  </div>
                </div>

                <input
                  type="text"
                  value={maintNotes}
                  onChange={(e) => setMaintNotes(e.target.value)}
                  placeholder="Service notes / parts replaced..."
                  className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-2.5 py-1.5 text-xs focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={savingMaint}
                  className="w-full rounded-lg bg-[var(--fleet-accent)] py-1.5 text-xs font-semibold text-white hover:bg-[var(--fleet-accent-hover)] disabled:opacity-50"
                >
                  {savingMaint
                    ? "Saving..."
                    : editingMaintId
                      ? "Update Service Log"
                      : "Save Maintenance Log"}
                </button>
              </form>
            ) : null}

            {loading && maintenanceLogs.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--fleet-text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--fleet-accent)]" />
                <span>Loading maintenance logs...</span>
              </div>
            ) : maintenanceLogs.length === 0 ? (
              <div className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-4 py-8 text-center text-xs text-[var(--fleet-text-muted)]">
                No maintenance records logged yet.
              </div>
            ) : (
              <div className="space-y-2">
                {maintenanceLogs.map((log) => {
                  const badge = REMINDER_BADGE[log.reminderStatus];
                  return (
                    <div
                      key={log.id}
                      className="rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-semibold">
                              {log.vehicleNumber ?? log.vehicleId} ·{" "}
                              {log.serviceType}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                isLight ? badge.lightClass : badge.darkClass
                              }`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--fleet-text-muted)]">
                            {formatIst(log.serviceDate, timeFormat)} · ₹
                            {log.cost.toLocaleString("en-IN")} ·{" "}
                            {log.odometerKm.toLocaleString("en-IN")} km
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openMaintEdit(log)}
                            title="Edit service log"
                            className="rounded p-1 text-[var(--fleet-text-muted)] hover:bg-[var(--fleet-surface-alt)] hover:text-[var(--fleet-text)]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteMaintenanceLog(log.id);
                              await loadData();
                            }}
                            title="Delete service log"
                            className="rounded p-1 text-[var(--fleet-text-muted)] hover:bg-rose-500/15 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {log.nextDueDate || log.nextDueOdometerKm !== null || log.notes ? (
                        <div className="mt-2 space-y-0.5 border-t border-[var(--fleet-border)] pt-2 text-[11px] text-[var(--fleet-text-muted)]">
                          {log.nextDueDate ? (
                            <div>
                              Next Due Date: {formatIst(log.nextDueDate, timeFormat)}
                            </div>
                          ) : null}
                          {log.nextDueOdometerKm !== null ? (
                            <div>
                              Next Due Odometer:{" "}
                              {log.nextDueOdometerKm.toLocaleString("en-IN")} km
                            </div>
                          ) : null}
                          {log.notes ? (
                            <div className="italic">Note: {log.notes}</div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
