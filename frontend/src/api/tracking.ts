import axios from "axios";
import { io, type Socket } from "socket.io-client";
import type {
  AlertItem,
  AlertsResponse,
  BulkFuelResult,
  BulkMaintResult,
  CreateDevicePayload,
  CreateFuelLogPayload,
  CreateMaintenanceLogPayload,
  CreateTripPayload,
  CreateVehiclePayload,
  DeviceSummary,
  FetchVehicleHistoryOptions,
  FleetDailyReportResponse,
  FuelLog,
  FuelLogsResponse,
  Geofence,
  LiveVehicle,
  LocationUpdatePayload,
  MaintenanceLog,
  ManagedVehicle,
  MultiPeriodAnalyticsResponse,
  ReportPeriodMode,
  SaveGeofencePayload,
  ScheduledTrip,
  TimeFormat,
  UpdateDevicePayload,
  UpdateMaintenanceLogPayload,
  UpdateTripPayload,
  UpdateVehiclePayload,
  VehicleHistoryResponse,
} from "../types/tracking";

export const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  "http://localhost:3000";

export const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL || API_BASE_URL;

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 12000,
});

interface LiveTrackingResponse {
  vehicles: LiveVehicle[];
}

interface RenameDeviceResponse {
  device: DeviceSummary;
}

export async function fetchVehicles(): Promise<ManagedVehicle[]> {
  const res = await api.get<{ vehicles: ManagedVehicle[] }>("/api/vehicles");
  return res.data.vehicles;
}

export async function createVehicle(
  payload: CreateVehiclePayload,
): Promise<ManagedVehicle> {
  const res = await api.post<{ vehicle: ManagedVehicle }>("/api/vehicles", payload);
  return res.data.vehicle;
}

export async function updateVehicle(
  id: string,
  payload: UpdateVehiclePayload,
): Promise<ManagedVehicle> {
  const res = await api.patch<{ vehicle: ManagedVehicle }>(
    `/api/vehicles/${encodeURIComponent(id)}`,
    payload,
  );
  return res.data.vehicle;
}

export async function deleteVehicle(
  id: string,
  deleteHistory: boolean = false,
): Promise<void> {
  await api.delete(`/api/vehicles/${encodeURIComponent(id)}`, {
    params: deleteHistory ? { deleteHistory: "true" } : undefined,
  });
}

export async function fetchDevices(): Promise<DeviceSummary[]> {
  const res = await api.get<{ devices: DeviceSummary[] }>("/api/devices");
  return res.data.devices;
}

export async function createDevice(
  payload: CreateDevicePayload,
): Promise<DeviceSummary> {
  const res = await api.post<{ device: DeviceSummary }>("/api/devices", payload);
  return res.data.device;
}

export async function updateDevice(
  deviceId: string,
  payload: UpdateDevicePayload,
): Promise<DeviceSummary> {
  const res = await api.patch<{ device: DeviceSummary }>(
    `/api/devices/${encodeURIComponent(deviceId)}`,
    payload,
  );
  return res.data.device;
}

export async function deleteDevice(deviceId: string): Promise<void> {
  await api.delete(`/api/devices/${encodeURIComponent(deviceId)}`);
}

export async function fetchLiveFleet(): Promise<LiveVehicle[]> {
  const res = await api.get<LiveTrackingResponse>("/api/tracking/live");
  return res.data.vehicles;
}

export async function renameDevice(
  deviceId: string,
  deviceName: string,
): Promise<DeviceSummary> {
  const res = await api.patch<RenameDeviceResponse>(
    `/api/devices/${encodeURIComponent(deviceId)}`,
    { deviceName: deviceName.trim() },
  );
  return res.data.device;
}

export async function fetchVehicleHistory(
  vehicleId: string,
  options: FetchVehicleHistoryOptions = {},
): Promise<VehicleHistoryResponse> {
  const params: Record<string, string | number> = {};
  if (options.from !== undefined && options.to !== undefined) {
    params.from = options.from;
    params.to = options.to;
  } else if (options.date !== undefined) {
    params.date = options.date;
  }
  if (options.minStopSec !== undefined) {
    params.minStopSec = options.minStopSec;
  }
  if (options.minTripBreakSec !== undefined) {
    params.minTripBreakSec = options.minTripBreakSec;
  }
  if (options.maxPoints !== undefined) {
    params.maxPoints = options.maxPoints;
  }

  const res = await api.get<VehicleHistoryResponse>(
    `/api/tracking/${encodeURIComponent(vehicleId)}/history`,
    { params },
  );
  return res.data;
}

export async function fetchFleetDailyReport(options: {
  date?: string;
  minStopSec?: number;
  minTripBreakSec?: number;
} = {}): Promise<FleetDailyReportResponse> {
  const params: Record<string, string | number> = {};
  if (options.date !== undefined) params.date = options.date;
  if (options.minStopSec !== undefined) params.minStopSec = options.minStopSec;
  if (options.minTripBreakSec !== undefined) {
    params.minTripBreakSec = options.minTripBreakSec;
  }

  const res = await api.get<FleetDailyReportResponse>("/api/reports/daily", {
    params,
  });
  return res.data;
}

export async function fetchMultiPeriodAnalytics(options: {
  mode: ReportPeriodMode;
  date?: string;
  from?: string;
  to?: string;
  year?: string;
  vehicleIds?: string[];
  minStopSec?: number;
  minTripBreakSec?: number;
}): Promise<MultiPeriodAnalyticsResponse> {
  const params: Record<string, string | number> = { mode: options.mode };
  if (options.date !== undefined) params.date = options.date;
  if (options.from !== undefined) params.from = options.from;
  if (options.to !== undefined) params.to = options.to;
  if (options.year !== undefined) params.year = options.year;
  if (options.vehicleIds && options.vehicleIds.length > 0) {
    params.vehicleIds = options.vehicleIds.join(",");
  }
  if (options.minStopSec !== undefined) params.minStopSec = options.minStopSec;
  if (options.minTripBreakSec !== undefined) {
    params.minTripBreakSec = options.minTripBreakSec;
  }

  const res = await api.get<MultiPeriodAnalyticsResponse>(
    "/api/reports/analytics",
    { params, timeout: 60000 },
  );
  return res.data;
}

export interface FleetReportExportOptions {
  mode: ReportPeriodMode;
  date?: string;
  from?: string;
  to?: string;
  year?: string;
  vehicleIds?: string[];
  minStopSec?: number;
  minTripBreakSec?: number;
  format?: "xlsx" | "csv";
  timeFormat?: TimeFormat;
  hideEmptyPeriods?: boolean;
  perVehicleSheets?: boolean;
}

function buildFallbackExportFilename(options: FleetReportExportOptions): string {
  const ext = options.format ?? "xlsx";
  if (options.mode === "daily") {
    return `fleet-daily-report-${options.date ?? "today"}.${ext}`;
  }
  if (options.mode === "range") {
    return `fleet-range-report-${options.from ?? ""}-to-${options.to ?? ""}.${ext}`;
  }
  if (options.mode === "monthly") {
    return `fleet-monthly-report-${(options.from ?? "").slice(0, 7)}-to-${(options.to ?? "").slice(0, 7)}.${ext}`;
  }
  return `fleet-yearly-report-${options.year ?? "year"}.${ext}`;
}

export async function downloadFleetReportExport(
  options: FleetReportExportOptions,
): Promise<string> {
  const format = options.format ?? "xlsx";
  const params: Record<string, string | number> = {
    mode: options.mode,
    format,
    timeFormat: options.timeFormat ?? "12h",
    hideEmptyPeriods: String(options.hideEmptyPeriods ?? true),
    perVehicleSheets: String(options.perVehicleSheets ?? false),
  };
  if (options.date !== undefined) params.date = options.date;
  if (options.from !== undefined) params.from = options.from;
  if (options.to !== undefined) params.to = options.to;
  if (options.year !== undefined) params.year = options.year;
  if (options.vehicleIds && options.vehicleIds.length > 0) {
    params.vehicleIds = options.vehicleIds.join(",");
  }
  if (options.minStopSec !== undefined) params.minStopSec = options.minStopSec;
  if (options.minTripBreakSec !== undefined) {
    params.minTripBreakSec = options.minTripBreakSec;
  }

  try {
    const res = await api.get<Blob>("/api/reports/export", {
      params,
      responseType: "blob",
      timeout: 60000,
    });

    const disposition = String(res.headers["content-disposition"] ?? "");
    const match =
      /filename\*?=(?:UTF-8''|"?)([^";\n]+)"?/i.exec(disposition);
    const filename = match?.[1]
      ? decodeURIComponent(match[1].trim())
      : buildFallbackExportFilename(options);

    const url = URL.createObjectURL(res.data);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return filename;
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.data instanceof Blob) {
      const text = await err.response.data.text().catch(() => "");
      try {
        const parsed = JSON.parse(text) as { error?: string };
        if (parsed.error) {
          throw new Error(parsed.error);
        }
      } catch (inner) {
        if (inner instanceof Error && inner.message !== text && text) {
          // ignore JSON parse failure, fall through to generic message
        } else if (inner instanceof Error) {
          throw inner;
        }
      }
    }
    throw err;
  }
}

export function getRawGpsExportUrl(
  vehicleId: string,
  from: string,
  to: string,
  timeFormat: TimeFormat,
): string {
  const params = new URLSearchParams({ from, to, timeFormat });
  return `${API_BASE_URL}/api/tracking/${encodeURIComponent(vehicleId)}/export?${params.toString()}`;
}

export async function fetchGeofences(): Promise<{
  geofences: Geofence[];
  totalVehicles: number;
}> {
  const res = await api.get<{ geofences: Geofence[]; totalVehicles: number }>(
    "/api/geofences",
  );
  return res.data;
}

export async function createGeofence(
  payload: SaveGeofencePayload,
): Promise<Geofence> {
  const res = await api.post<{ geofence: Geofence }>("/api/geofences", payload);
  return res.data.geofence;
}

export async function updateGeofence(
  id: string,
  payload: Partial<SaveGeofencePayload>,
): Promise<Geofence> {
  const res = await api.patch<{ geofence: Geofence }>(
    `/api/geofences/${encodeURIComponent(id)}`,
    payload,
  );
  return res.data.geofence;
}

export async function deleteGeofence(id: string): Promise<void> {
  await api.delete(`/api/geofences/${encodeURIComponent(id)}`);
}

export async function fetchAlerts(options: {
  unreadOnly?: boolean;
  vehicleId?: string;
  limit?: number;
} = {}): Promise<AlertsResponse> {
  const params: Record<string, string | number> = {};
  if (options.unreadOnly) params.unreadOnly = "true";
  if (options.vehicleId) params.vehicleId = options.vehicleId;
  if (options.limit !== undefined) params.limit = options.limit;

  const res = await api.get<AlertsResponse>("/api/alerts", { params });
  return res.data;
}

export async function markAlertRead(id: string): Promise<void> {
  await api.patch(`/api/alerts/${encodeURIComponent(id)}/read`);
}

export async function markAllAlertsRead(vehicleId?: string): Promise<void> {
  const params = vehicleId ? { vehicleId } : undefined;
  await api.patch("/api/alerts/read-all", null, { params });
}

export async function fetchTrips(options: {
  status?: string;
  vehicleId?: string;
} = {}): Promise<ScheduledTrip[]> {
  const params: Record<string, string> = {};
  if (options.status) params.status = options.status;
  if (options.vehicleId) params.vehicleId = options.vehicleId;

  const res = await api.get<{ trips: ScheduledTrip[] }>("/api/trips", { params });
  return res.data.trips;
}

export async function createTrip(
  payload: CreateTripPayload,
): Promise<ScheduledTrip> {
  const res = await api.post<{ trip: ScheduledTrip }>("/api/trips", payload);
  return res.data.trip;
}

export async function updateTrip(
  id: string,
  payload: UpdateTripPayload,
): Promise<ScheduledTrip> {
  const res = await api.patch<{ trip: ScheduledTrip }>(
    `/api/trips/${encodeURIComponent(id)}`,
    payload,
  );
  return res.data.trip;
}

export async function deleteTrip(id: string): Promise<void> {
  await api.delete(`/api/trips/${encodeURIComponent(id)}`);
}

export async function fetchFuelLogs(
  vehicleId?: string,
): Promise<FuelLogsResponse> {
  const params = vehicleId ? { vehicleId } : undefined;
  const res = await api.get<FuelLogsResponse>("/api/fuel", { params });
  return res.data;
}

export async function createFuelLog(
  payload: CreateFuelLogPayload,
): Promise<FuelLog> {
  const res = await api.post<{ log: FuelLog }>("/api/fuel", payload);
  return res.data.log;
}

export async function deleteFuelLog(id: string): Promise<void> {
  await api.delete(`/api/fuel/${encodeURIComponent(id)}`);
}

export function getFuelTemplateUrl(format: "xlsx" | "csv"): string {
  return `${API_BASE_URL}/api/fuel/template?format=${format}`;
}

export async function parseFuelBulkFile(
  fileName: string,
  fileBase64: string,
): Promise<BulkFuelResult> {
  const res = await api.post<BulkFuelResult>(
    "/api/fuel/bulk/parse",
    { fileName, fileBase64 },
    { timeout: 30000 },
  );
  return res.data;
}

export async function submitFuelBulk(
  rows: Array<Record<string, unknown>>,
  dryRun: boolean,
): Promise<BulkFuelResult> {
  const res = await api.post<BulkFuelResult>(
    "/api/fuel/bulk",
    { dryRun, rows },
    { timeout: 30000 },
  );
  return res.data;
}

export async function fetchMaintenanceLogs(
  vehicleId?: string,
): Promise<MaintenanceLog[]> {
  const params = vehicleId ? { vehicleId } : undefined;
  const res = await api.get<{ logs: MaintenanceLog[] }>("/api/maintenance", {
    params,
  });
  return res.data.logs;
}

export async function createMaintenanceLog(
  payload: CreateMaintenanceLogPayload,
): Promise<MaintenanceLog> {
  const res = await api.post<{ log: MaintenanceLog }>(
    "/api/maintenance",
    payload,
  );
  return res.data.log;
}

export async function updateMaintenanceLog(
  id: string,
  payload: UpdateMaintenanceLogPayload,
): Promise<MaintenanceLog> {
  const res = await api.patch<{ log: MaintenanceLog }>(
    `/api/maintenance/${encodeURIComponent(id)}`,
    payload,
  );
  return res.data.log;
}

export async function deleteMaintenanceLog(id: string): Promise<void> {
  await api.delete(`/api/maintenance/${encodeURIComponent(id)}`);
}

export function getMaintenanceTemplateUrl(format: "xlsx" | "csv"): string {
  return `${API_BASE_URL}/api/maintenance/template?format=${format}`;
}

export async function parseMaintenanceBulkFile(
  fileName: string,
  fileBase64: string,
): Promise<BulkMaintResult> {
  const res = await api.post<BulkMaintResult>(
    "/api/maintenance/bulk/parse",
    { fileName, fileBase64 },
    { timeout: 30000 },
  );
  return res.data;
}

export async function submitMaintenanceBulk(
  rows: Array<Record<string, unknown>>,
  dryRun: boolean,
): Promise<BulkMaintResult> {
  const res = await api.post<BulkMaintResult>(
    "/api/maintenance/bulk",
    { dryRun, rows },
    { timeout: 30000 },
  );
  return res.data;
}

export interface ServerToClientEvents {
  "location:update": (payload: LocationUpdatePayload) => void;
  "alert:new": (payload: AlertItem) => void;
}

export type TrackingSocket = Socket<ServerToClientEvents>;

export function createTrackingSocket(): TrackingSocket {
  return io(SOCKET_URL, {
    transports: ["websocket", "polling"],
    withCredentials: true,
  });
}
