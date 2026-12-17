export type VehicleStatus = "online" | "delayed" | "offline";
export type DisplayVehicleStatus = "moving" | "stopped" | "delayed" | "offline";

export type TimeFormat = "12h" | "24h";
export type ThemeMode = "slate" | "midnight" | "light";
export type AccentColor = "sky" | "emerald" | "indigo" | "amber" | "rose" | "violet";
export type TrailVisibility = "all" | "selected" | "off";

export interface AppSettings {
  theme: ThemeMode;
  accent: AccentColor;
  darkMapTiles: boolean;
  showMapLabels: boolean;
  trailVisibility: TrailVisibility;
  followSelected: boolean;
  timeFormat: TimeFormat;
  minStopSec: number;
  minTripBreakSec: number;
}

export interface LiveVehicle {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  vehicleType: string;
  deviceId: string | null;
  deviceName: string | null;
  latitude: number | null;
  longitude: number | null;
  speed: number | null;
  deviceTimestamp: string | null;
  receivedAt: string | null;
  status: VehicleStatus;
}

export interface LocationUpdatePayload {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  deviceId: string;
  deviceName: string;
  latitude: number;
  longitude: number;
  speed: number;
  deviceTimestamp: string;
  receivedAt: string;
  status: VehicleStatus;
}

export interface DeviceSummary {
  deviceId: string;
  deviceName: string;
  status: VehicleStatus;
  lastSeenAt: string | null;
  vehicleId: string | null;
}

export interface HistoryVehicleInfo {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  vehicleType: string;
  status: string;
  deviceId?: string | null;
  deviceName?: string | null;
}

export interface LatLngPoint {
  latitude: number;
  longitude: number;
}

export interface HistoryRange {
  from: string;
  to: string;
  timezone: string;
}

export interface HistorySummary {
  totalDistanceKm: number;
  maxSpeedKmh: number;
  avgMovingSpeedKmh: number;
  movingDurationSec: number;
  stoppedDurationSec: number;
  startTime: string | null;
  endTime: string | null;
  totalPoints: number;
  returnedPoints: number;
}

export interface HistoryStop {
  latitude: number;
  longitude: number;
  startTime: string;
  endTime: string;
  durationSec: number;
  zoneName?: string | null;
}

export interface HistoryTrip {
  tripNumber: number;
  startTime: string;
  endTime: string;
  startLocation: LatLngPoint;
  endLocation: LatLngPoint;
  distanceKm: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  movingDurationSec: number;
  stoppedDurationSec: number;
  stops: HistoryStop[];
}

export interface HistoryPoint {
  latitude: number;
  longitude: number;
  speed: number;
  deviceTimestamp: string;
}

export interface VehicleHistoryResponse {
  vehicle: HistoryVehicleInfo;
  range: HistoryRange;
  summary: HistorySummary;
  trips: HistoryTrip[];
  stops: HistoryStop[];
  points: HistoryPoint[];
}

export interface FetchVehicleHistoryOptions {
  date?: string;
  from?: string;
  to?: string;
  minStopSec?: number;
  minTripBreakSec?: number;
  maxPoints?: number;
}

export interface FleetDailyVehicleReport {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  deviceId: string | null;
  deviceName: string | null;
  status: VehicleStatus;
  summary: HistorySummary;
  trips: HistoryTrip[];
  stops: HistoryStop[];
}

export interface FleetDailyReportSummary {
  totalVehicles: number;
  vehiclesWithActivity: number;
  totalDistanceKm: number;
  totalTrips: number;
  totalStops: number;
  totalMovingDurationSec: number;
  totalStoppedDurationSec: number;
}

export interface FleetDailyReportResponse {
  date: string;
  timezone: string;
  fleetSummary: FleetDailyReportSummary;
  vehicles: FleetDailyVehicleReport[];
}

export type GeofenceCategory = "home" | "customer" | "fuel" | "other";

export interface ZoneOccupancyVehicle {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  deviceId: string | null;
  deviceName: string | null;
  status: VehicleStatus;
  speed: number;
  deviceTimestamp: string;
}

export interface Geofence {
  id: string;
  name: string;
  category: GeofenceCategory;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  alertOnEnter: boolean;
  alertOnExit: boolean;
  insideVehicles: ZoneOccupancyVehicle[];
  createdAt: string;
  updatedAt: string;
}

export interface SaveGeofencePayload {
  name: string;
  category: GeofenceCategory;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  alertOnEnter: boolean;
  alertOnExit: boolean;
}

export type AlertType = "zone_enter" | "zone_exit" | "long_stop" | "overspeed";

export interface AlertItem {
  id: string;
  vehicleId: string;
  vehicleNumber: string | null;
  vehicleName: string | null;
  geofenceId: string | null;
  geofenceName: string | null;
  geofenceCategory: GeofenceCategory | null;
  type: AlertType;
  message: string;
  triggeredAt: string;
  isRead: boolean;
}

export interface AlertsResponse {
  alerts: AlertItem[];
  unreadCount: number;
}

export type TripStatus = "scheduled" | "active" | "completed" | "cancelled";

export interface ScheduledTrip {
  id: string;
  vehicleId: string;
  vehicleNumber: string | null;
  vehicleName: string | null;
  driverName: string;
  originZoneId: string;
  originZoneName: string | null;
  destinationZoneId: string;
  destinationZoneName: string | null;
  scheduledStart: string;
  actualStart: string | null;
  actualEnd: string | null;
  distanceKm: number;
  status: TripStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTripPayload {
  vehicleId: string;
  driverName: string;
  originZoneId: string;
  destinationZoneId: string;
  scheduledStart: string;
  notes?: string;
}

export interface UpdateTripPayload {
  driverName?: string;
  originZoneId?: string;
  destinationZoneId?: string;
  scheduledStart?: string;
  distanceKm?: number;
  status?: TripStatus;
  notes?: string;
}

export interface FuelLog {
  id: string;
  vehicleId: string;
  vehicleNumber: string | null;
  vehicleName: string | null;
  date: string;
  liters: number;
  costPerLiter: number;
  totalCost: number;
  odometerKm: number;
  stationName: string;
  calculatedMileageKmpl: number | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface FuelLogsResponse {
  logs: FuelLog[];
  summary: {
    totalLiters: number;
    totalCost: number;
    avgMileageKmpl: number | null;
    logCount: number;
  };
  latestOdometerByVehicle: Record<string, number>;
}

export interface CreateFuelLogPayload {
  vehicleId: string;
  date: string;
  liters: number;
  costPerLiter: number;
  totalCost?: number;
  odometerKm?: number;
  stationName?: string;
  notes?: string;
}

export type MaintenanceServiceType =
  | "Oil Change"
  | "Tyres"
  | "Repair"
  | "Insurance/PUC"
  | "General";

export type MaintenanceReminderStatus = "ok" | "due_soon" | "overdue";

export interface MaintenanceLog {
  id: string;
  vehicleId: string;
  vehicleNumber: string | null;
  vehicleName: string | null;
  serviceType: MaintenanceServiceType;
  serviceDate: string;
  cost: number;
  odometerKm: number;
  nextDueDate: string | null;
  nextDueOdometerKm: number | null;
  reminderStatus: MaintenanceReminderStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMaintenanceLogPayload {
  vehicleId: string;
  serviceType: MaintenanceServiceType;
  serviceDate: string;
  cost: number;
  odometerKm: number;
  nextDueDate?: string | null;
  nextDueOdometerKm?: number | null;
  notes?: string;
}

export type UpdateMaintenanceLogPayload = Partial<
  Omit<CreateMaintenanceLogPayload, "vehicleId">
>;

export type ManagedVehicleStatus = "active" | "inactive";

export interface ManagedVehicle {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  vehicleType: string;
  status: ManagedVehicleStatus;
  device: {
    deviceId: string;
    deviceName: string;
    status: VehicleStatus;
    lastSeenAt: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVehiclePayload {
  vehicleNumber: string;
  vehicleName: string;
  vehicleType: string;
  status?: ManagedVehicleStatus;
  deviceId?: string;
  deviceName?: string;
}

export interface UpdateVehiclePayload {
  vehicleNumber?: string;
  vehicleName?: string;
  vehicleType?: string;
  status?: ManagedVehicleStatus;
}

export interface CreateDevicePayload {
  deviceId: string;
  deviceName: string;
  vehicleId?: string | null;
}

export interface UpdateDevicePayload {
  deviceName?: string;
  vehicleId?: string | null;
}

export type ReportPeriodMode = "daily" | "range" | "monthly" | "yearly";

export interface PeriodDailyRow {
  date: string;
  distanceKm: number;
  trips: number;
  stops: number;
  movingDurationSec: number;
  stoppedDurationSec: number;
  avgMovingSpeedKmh: number;
  maxSpeedKmh: number;
  fuelLiters: number;
  fuelCost: number;
  maintenanceCost: number;
  maintenanceCount: number;
}

export interface PeriodMonthlyRow {
  month: string;
  distanceKm: number;
  activeDays: number;
  trips: number;
  stops: number;
  movingDurationSec: number;
  stoppedDurationSec: number;
  avgMovingSpeedKmh: number;
  maxSpeedKmh: number;
  fuelLiters: number;
  fuelCost: number;
  avgKmPerLiter: number | null;
  maintenanceCost: number;
  maintenanceCount: number;
}

export interface PeriodVehicleSummaryTotals {
  distanceKm: number;
  activeDays: number;
  trips: number;
  stops: number;
  movingDurationSec: number;
  stoppedDurationSec: number;
  avgMovingSpeedKmh: number;
  maxSpeedKmh: number;
  fuelLiters: number;
  fuelCost: number;
  avgKmPerLiter: number | null;
  maintenanceCost: number;
  maintenanceCount: number;
  totalCost?: number;
  costPerKm?: number | null;
}

export interface MultiPeriodVehicleReport {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  deviceId: string | null;
  deviceName: string | null;
  status: VehicleStatus;
  totals: PeriodVehicleSummaryTotals;
  dailyRows?: PeriodDailyRow[];
  monthlyRows?: PeriodMonthlyRow[];
  summary?: HistorySummary;
  trips?: HistoryTrip[];
  stops?: HistoryStop[];
}

export interface MultiPeriodAnalyticsResponse {
  mode: ReportPeriodMode;
  fromDate: string;
  toDate: string;
  year?: string;
  timezone: string;
  fleetSummary: {
    totalVehicles: number;
    vehiclesWithActivity: number;
    totalDistanceKm: number;
    totalTrips: number;
    totalStops: number;
    totalMovingDurationSec: number;
    totalStoppedDurationSec: number;
    totalFuelLiters: number;
    totalFuelCost: number;
    avgKmPerLiter: number | null;
    totalMaintenanceCost: number;
    totalMaintenanceCount: number;
    totalCost?: number;
    costPerKm?: number | null;
  };
  vehicles: MultiPeriodVehicleReport[];
}

export interface BulkFuelNormalizedRow {
  vehicleNumber: string;
  date: string;
  time: string;
  liters: number | null;
  pricePerLiter: number | null;
  totalCost: number | null;
  odometerKm: number | null;
  stationName: string;
  notes: string;
}

export interface BulkFuelValidationRow {
  rowIndex: number;
  valid: boolean;
  errors: string[];
  normalized: BulkFuelNormalizedRow;
}

export interface BulkFuelResult {
  dryRun: boolean;
  totalRows: number;
  validCount: number;
  errorCount: number;
  insertedCount: number;
  rows: BulkFuelValidationRow[];
}

export interface BulkMaintNormalizedRow {
  vehicleNumber: string;
  serviceDate: string;
  serviceType: string;
  cost: number | null;
  odometerKm: number | null;
  nextDueDate: string;
  nextDueKm: number | null;
  vendorOrNotes: string;
}

export interface BulkMaintValidationRow {
  rowIndex: number;
  valid: boolean;
  errors: string[];
  normalized: BulkMaintNormalizedRow;
}

export interface BulkMaintResult {
  dryRun: boolean;
  totalRows: number;
  validCount: number;
  errorCount: number;
  insertedCount: number;
  rows: BulkMaintValidationRow[];
}
