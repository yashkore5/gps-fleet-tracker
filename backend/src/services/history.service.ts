import { Types } from "mongoose";
import { DailyVehicleSummary } from "../models/DailyVehicleSummary";
import { Device, type DeviceStatus } from "../models/Device";
import { FuelLog } from "../models/FuelLog";
import { Geofence } from "../models/Geofence";
import { GpsTelemetry } from "../models/GpsTelemetry";
import { LatestLocation } from "../models/LatestLocation";
import { MaintenanceLog } from "../models/MaintenanceLog";
import { Vehicle } from "../models/Vehicle";
import { computeHeartbeatStatus } from "../utils/heartbeat";

export const IST_TIMEZONE = "Asia/Kolkata" as const;
const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30

export const DEFAULT_MIN_STOP_SEC = 120;
export const DEFAULT_MIN_TRIP_BREAK_SEC = 300;
export const DEFAULT_MAX_POINTS = 2000;

const STATIONARY_SPEED_KMH = 2;
const DRIFT_DISTANCE_METERS = 10;
const STOP_RADIUS_METERS = 30;
const EARTH_RADIUS_METERS = 6_371_000;

export interface HistoryPoint {
  latitude: number;
  longitude: number;
  speed: number;
  deviceTimestamp: Date;
}

export interface LatLngPoint {
  latitude: number;
  longitude: number;
}

export interface HistoryStop {
  latitude: number;
  longitude: number;
  startTime: Date;
  endTime: Date;
  durationSec: number;
  zoneName?: string | null;
}

export interface HistoryTrip {
  tripNumber: number;
  startTime: Date;
  endTime: Date;
  startLocation: LatLngPoint;
  endLocation: LatLngPoint;
  distanceKm: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  movingDurationSec: number;
  stoppedDurationSec: number;
  stops: HistoryStop[];
}

export interface HistorySummary {
  totalDistanceKm: number;
  maxSpeedKmh: number;
  avgMovingSpeedKmh: number;
  movingDurationSec: number;
  stoppedDurationSec: number;
  startTime: Date | null;
  endTime: Date | null;
  totalPoints: number;
  returnedPoints: number;
}

export interface TripAnalyticsResult {
  summary: HistorySummary;
  trips: HistoryTrip[];
  stops: HistoryStop[];
  points: HistoryPoint[];
}

export interface RawTelemetryRecord {
  location?: {
    coordinates?: number[];
  };
  speed?: number;
  deviceTimestamp?: Date | string;
}

export interface GetVehicleHistoryOptions {
  vehicleId: Types.ObjectId | string;
  from: Date;
  to: Date;
  minStopSec?: number;
  minTripBreakSec?: number;
  maxPoints?: number;
}

export interface GetDailyVehicleReportOptions {
  vehicleId: Types.ObjectId | string;
  date?: string;
  minStopSec?: number;
  minTripBreakSec?: number;
  maxPoints?: number;
}

export interface DailyVehicleReportResult extends TripAnalyticsResult {
  date: string;
  timezone: typeof IST_TIMEZONE;
  range: {
    from: Date;
    to: Date;
  };
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Returns the calendar date (`YYYY-MM-DD`) in IST (`Asia/Kolkata`) for any UTC Date.
 */
export function toIstDateString(date: Date): string {
  const istShifted = new Date(date.getTime() + IST_OFFSET_MS);
  const year = istShifted.getUTCFullYear();
  const month = String(istShifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(istShifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Returns today's calendar date (`YYYY-MM-DD`) in IST (`Asia/Kolkata`).
 */
export function getTodayIstDateString(now: Date = new Date()): string {
  return toIstDateString(now);
}

/**
 * Converts a `YYYY-MM-DD` IST date string to exact UTC `from` (`00:00:00.000` IST)
 * and `to` (`23:59:59.999` IST) boundaries.
 */
export function istDateToUtcRange(dateStr: string): { from: Date; to: Date } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid IST date format "${dateStr}". Expected YYYY-MM-DD`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date "${dateStr}"`);
  }

  const startUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endUtcMs = Date.UTC(year, month - 1, day, 23, 59, 59, 999) - IST_OFFSET_MS;

  return {
    from: new Date(startUtcMs),
    to: new Date(endUtcMs),
  };
}

export function isValidCoordinate(latitude: number, longitude: number): boolean {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return false;
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return false;
  }
  if (latitude === 0 && longitude === 0) {
    return false;
  }
  return true;
}

/**
 * Normalizes raw telemetry documents (GeoJSON `[lng, lat]`), discarding invalid or `(0, 0)` points,
 * and sorts ascending by `deviceTimestamp`.
 */
export function normalizeTelemetryPoints(records: RawTelemetryRecord[]): HistoryPoint[] {
  const points: HistoryPoint[] = [];

  for (const doc of records) {
    const coords = doc.location?.coordinates;
    if (!Array.isArray(coords) || coords.length !== 2) {
      continue;
    }
    const [longitude, latitude] = coords;
    if (!isValidCoordinate(latitude, longitude)) {
      continue;
    }

    const speed = doc.speed;
    if (typeof speed !== "number" || !Number.isFinite(speed) || speed < 0) {
      continue;
    }

    const ts =
      doc.deviceTimestamp instanceof Date
        ? new Date(doc.deviceTimestamp.getTime())
        : doc.deviceTimestamp !== undefined
          ? new Date(doc.deviceTimestamp)
          : null;
    if (!ts || Number.isNaN(ts.getTime())) {
      continue;
    }

    points.push({
      latitude,
      longitude,
      speed,
      deviceTimestamp: ts,
    });
  }

  points.sort((a, b) => a.deviceTimestamp.getTime() - b.deviceTimestamp.getTime());
  return points;
}

/**
 * Great-circle Haversine distance in meters between two WGS-84 coordinates.
 */
export function haversineMeters(
  a: Pick<HistoryPoint, "latitude" | "longitude">,
  b: Pick<HistoryPoint, "latitude" | "longitude">,
): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const clamped = Math.min(1, Math.max(0, h));

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(clamped));
}

function detectStopsWithBoundaries(
  points: HistoryPoint[],
  minStopSec: number,
): { stops: HistoryStop[]; boundaryIndices: Set<number> } {
  const stops: HistoryStop[] = [];
  const boundaryIndices = new Set<number>();

  if (points.length < 2) {
    return { stops, boundaryIndices };
  }

  let i = 0;
  while (i < points.length) {
    const anchor = points[i];

    let j = i + 1;
    while (j < points.length) {
      if (haversineMeters(anchor, points[j]) < STOP_RADIUS_METERS) {
        j++;
      } else {
        break;
      }
    }

    const lastIdx = j - 1;
    if (lastIdx > i) {
      const startTime = points[i].deviceTimestamp;
      const endTime = points[lastIdx].deviceTimestamp;
      const rawDurationSec = (endTime.getTime() - startTime.getTime()) / 1000;

      if (rawDurationSec >= minStopSec) {
        let sumLat = 0;
        let sumLng = 0;
        const count = lastIdx - i + 1;
        for (let k = i; k <= lastIdx; k++) {
          sumLat += points[k].latitude;
          sumLng += points[k].longitude;
        }

        stops.push({
          latitude: roundTo(sumLat / count, 6),
          longitude: roundTo(sumLng / count, 6),
          startTime,
          endTime,
          durationSec: Math.round(rawDurationSec),
        });
        boundaryIndices.add(i);
        boundaryIndices.add(lastIdx);
        i = j;
        continue;
      }
    }

    // Step to j - 1 when a multi-point window broke so a stop starting near the tail isn't skipped.
    i = j > i + 1 ? j - 1 : i + 1;
  }

  return { stops, boundaryIndices };
}

export function detectStops(
  points: HistoryPoint[],
  minStopSec: number = DEFAULT_MIN_STOP_SEC,
): HistoryStop[] {
  return detectStopsWithBoundaries(points, minStopSec).stops;
}

interface SegmentMetrics {
  distanceKm: number;
  maxSpeedKmh: number;
  avgMovingSpeedKmh: number;
  movingDurationSec: number;
  stoppedDurationSec: number;
}

function computeSegmentMetrics(points: HistoryPoint[]): SegmentMetrics {
  if (points.length === 0) {
    return {
      distanceKm: 0,
      maxSpeedKmh: 0,
      avgMovingSpeedKmh: 0,
      movingDurationSec: 0,
      stoppedDurationSec: 0,
    };
  }

  let totalDistanceMeters = 0;
  let maxSpeedKmh = points[0].speed;
  let movingSpeedSum = points[0].speed > STATIONARY_SPEED_KMH ? points[0].speed : 0;
  let movingSpeedCount = points[0].speed > STATIONARY_SPEED_KMH ? 1 : 0;
  let movingSec = 0;
  let stoppedSec = 0;

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];

    const segMeters = haversineMeters(prev, curr);
    const isStationaryPair =
      prev.speed <= STATIONARY_SPEED_KMH && curr.speed <= STATIONARY_SPEED_KMH;
    if (!(segMeters < DRIFT_DISTANCE_METERS && isStationaryPair)) {
      totalDistanceMeters += segMeters;
    }

    if (curr.speed > maxSpeedKmh) {
      maxSpeedKmh = curr.speed;
    }
    if (curr.speed > STATIONARY_SPEED_KMH) {
      movingSpeedSum += curr.speed;
      movingSpeedCount++;
    }

    const dtSec = Math.max(
      0,
      (curr.deviceTimestamp.getTime() - prev.deviceTimestamp.getTime()) / 1000,
    );
    if (isStationaryPair) {
      stoppedSec += dtSec;
    } else {
      movingSec += dtSec;
    }
  }

  return {
    distanceKm: roundTo(totalDistanceMeters / 1000, 3),
    maxSpeedKmh: roundTo(maxSpeedKmh, 2),
    avgMovingSpeedKmh:
      movingSpeedCount > 0 ? roundTo(movingSpeedSum / movingSpeedCount, 2) : 0,
    movingDurationSec: Math.round(movingSec),
    stoppedDurationSec: Math.round(stoppedSec),
  };
}

function findTripBreakWindows(
  points: HistoryPoint[],
  minTripBreakSec: number,
): Array<{ startIdx: number; endIdx: number }> {
  const breaks: Array<{ startIdx: number; endIdx: number }> = [];
  if (points.length < 2) {
    return breaks;
  }

  let i = 0;
  while (i < points.length) {
    const anchor = points[i];
    if (anchor.speed > STATIONARY_SPEED_KMH) {
      i++;
      continue;
    }

    let j = i + 1;
    while (j < points.length) {
      if (
        points[j].speed <= STATIONARY_SPEED_KMH &&
        haversineMeters(anchor, points[j]) < STOP_RADIUS_METERS
      ) {
        j++;
      } else {
        break;
      }
    }

    const lastIdx = j - 1;
    if (lastIdx > i) {
      const durationSec =
        (points[lastIdx].deviceTimestamp.getTime() - anchor.deviceTimestamp.getTime()) /
        1000;
      if (durationSec >= minTripBreakSec) {
        breaks.push({ startIdx: i, endIdx: lastIdx });
        i = j;
        continue;
      }
    }

    i = j > i + 1 ? j - 1 : i + 1;
  }

  return breaks;
}

function segmentTripsWithBoundaries(
  points: HistoryPoint[],
  minTripBreakSec: number,
  minStopSec: number,
): { trips: HistoryTrip[]; boundaryIndices: Set<number> } {
  const trips: HistoryTrip[] = [];
  const boundaryIndices = new Set<number>();
  if (points.length < 2) {
    return { trips, boundaryIndices };
  }

  const breaks = findTripBreakWindows(points, minTripBreakSec);
  const ranges: Array<[number, number]> = [];
  let cursor = 0;

  for (const brk of breaks) {
    if (cursor < brk.startIdx) {
      ranges.push([cursor, brk.startIdx]);
    }
    cursor = brk.endIdx;
  }
  if (cursor < points.length - 1) {
    ranges.push([cursor, points.length - 1]);
  }

  for (const [startIdx, endIdx] of ranges) {
    const slice = points.slice(startIdx, endIdx + 1);
    const metrics = computeSegmentMetrics(slice);
    const hasMovement =
      metrics.movingDurationSec > 0 ||
      metrics.distanceKm > 0 ||
      metrics.maxSpeedKmh > STATIONARY_SPEED_KMH;
    if (!hasMovement) {
      continue;
    }

    const first = slice[0];
    const last = slice[slice.length - 1];
    const { stops: tripStops } = detectStopsWithBoundaries(slice, minStopSec);

    trips.push({
      tripNumber: trips.length + 1,
      startTime: first.deviceTimestamp,
      endTime: last.deviceTimestamp,
      startLocation: {
        latitude: roundTo(first.latitude, 6),
        longitude: roundTo(first.longitude, 6),
      },
      endLocation: {
        latitude: roundTo(last.latitude, 6),
        longitude: roundTo(last.longitude, 6),
      },
      distanceKm: metrics.distanceKm,
      avgSpeedKmh: metrics.avgMovingSpeedKmh,
      maxSpeedKmh: metrics.maxSpeedKmh,
      movingDurationSec: metrics.movingDurationSec,
      stoppedDurationSec: metrics.stoppedDurationSec,
      stops: tripStops,
    });
    boundaryIndices.add(startIdx);
    boundaryIndices.add(endIdx);
  }

  return { trips, boundaryIndices };
}

/**
 * Segments sorted points into individual trips whenever a stationary break
 * (`speed <= 2 km/h` and displacement `< 30m`) lasts at least `minTripBreakSec`.
 */
export function segmentTrips(
  points: HistoryPoint[],
  options: { minTripBreakSec?: number; minStopSec?: number } = {},
): HistoryTrip[] {
  return segmentTripsWithBoundaries(
    points,
    options.minTripBreakSec ?? DEFAULT_MIN_TRIP_BREAK_SEC,
    options.minStopSec ?? DEFAULT_MIN_STOP_SEC,
  ).trips;
}

/**
 * Downsamples `points` to at most `maxPoints` (unless required anchors alone exceed `maxPoints`),
 * always preserving the first point, last point, max-speed point, and provided boundary indices.
 */
export function downsamplePoints(
  points: HistoryPoint[],
  maxPoints: number = DEFAULT_MAX_POINTS,
  extraRequiredIndices: Iterable<number> = [],
): HistoryPoint[] {
  if (points.length <= maxPoints || points.length === 0) {
    return points.slice();
  }

  let maxSpeedIndex = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].speed > points[maxSpeedIndex].speed) {
      maxSpeedIndex = i;
    }
  }

  const preserved = new Set<number>([0, points.length - 1, maxSpeedIndex]);
  for (const idx of extraRequiredIndices) {
    if (Number.isInteger(idx) && idx >= 0 && idx < points.length) {
      preserved.add(idx);
    }
  }

  if (preserved.size < maxPoints) {
    const remaining = maxPoints - preserved.size;
    const candidates: number[] = [];
    for (let i = 0; i < points.length; i++) {
      if (!preserved.has(i)) {
        candidates.push(i);
      }
    }

    for (let k = 0; k < remaining; k++) {
      const pos = Math.floor((k * candidates.length) / remaining);
      preserved.add(candidates[pos]);
    }
  }

  const sortedIndices = Array.from(preserved).sort((a, b) => a - b);
  return sortedIndices.map((idx) => points[idx]);
}

/**
 * Computes trip summary metrics, segmented trips, stop clusters, and downsampled track points from clean sorted points.
 */
export function computeTripAnalytics(
  rawPoints: HistoryPoint[],
  options: { minStopSec?: number; minTripBreakSec?: number; maxPoints?: number } = {},
): TripAnalyticsResult {
  const minStopSec = options.minStopSec ?? DEFAULT_MIN_STOP_SEC;
  const minTripBreakSec = options.minTripBreakSec ?? DEFAULT_MIN_TRIP_BREAK_SEC;
  const maxPoints = options.maxPoints ?? DEFAULT_MAX_POINTS;

  const points = rawPoints
    .filter((p) => isValidCoordinate(p.latitude, p.longitude))
    .slice()
    .sort((a, b) => a.deviceTimestamp.getTime() - b.deviceTimestamp.getTime());

  if (points.length === 0) {
    return {
      summary: {
        totalDistanceKm: 0,
        maxSpeedKmh: 0,
        avgMovingSpeedKmh: 0,
        movingDurationSec: 0,
        stoppedDurationSec: 0,
        startTime: null,
        endTime: null,
        totalPoints: 0,
        returnedPoints: 0,
      },
      trips: [],
      stops: [],
      points: [],
    };
  }

  const metrics = computeSegmentMetrics(points);
  const { stops, boundaryIndices: stopBoundaries } = detectStopsWithBoundaries(
    points,
    minStopSec,
  );
  const { trips, boundaryIndices: tripBoundaries } = segmentTripsWithBoundaries(
    points,
    minTripBreakSec,
    minStopSec,
  );
  const requiredIndices = new Set<number>([...stopBoundaries, ...tripBoundaries]);
  const sampledPoints = downsamplePoints(points, maxPoints, requiredIndices);

  return {
    summary: {
      totalDistanceKm: metrics.distanceKm,
      maxSpeedKmh: metrics.maxSpeedKmh,
      avgMovingSpeedKmh: metrics.avgMovingSpeedKmh,
      movingDurationSec: metrics.movingDurationSec,
      stoppedDurationSec: metrics.stoppedDurationSec,
      startTime: points[0].deviceTimestamp,
      endTime: points[points.length - 1].deviceTimestamp,
      totalPoints: points.length,
      returnedPoints: sampledPoints.length,
    },
    trips,
    stops,
    points: sampledPoints,
  };
}

/**
 * Queries `GpsTelemetry` for a vehicle within `[from, to]` using the `{ vehicleId, deviceTimestamp }` index
 * and returns computed trip summary, segmented trips, detected stops, and downsampled points.
 */
export async function getVehicleHistory(
  options: GetVehicleHistoryOptions,
): Promise<TripAnalyticsResult> {
  const vehicleObjectId =
    options.vehicleId instanceof Types.ObjectId
      ? options.vehicleId
      : new Types.ObjectId(options.vehicleId);

  const docs = await GpsTelemetry.find({
    vehicleId: vehicleObjectId,
    deviceTimestamp: { $gte: options.from, $lte: options.to },
  })
    .select("location.coordinates speed deviceTimestamp")
    .sort({ deviceTimestamp: 1 })
    .lean();

  const points = normalizeTelemetryPoints(docs);
  return computeTripAnalytics(points, {
    minStopSec: options.minStopSec,
    minTripBreakSec: options.minTripBreakSec,
    maxPoints: options.maxPoints,
  });
}

/**
 * Builds a complete IST daily report (summary, segmented trips, stops, and route points) for one vehicle.
 */
export async function getDailyVehicleReport(
  options: GetDailyVehicleReportOptions,
): Promise<DailyVehicleReportResult> {
  const date = options.date ?? getTodayIstDateString();
  const range = istDateToUtcRange(date);
  const [analytics, geofences] = await Promise.all([
    getVehicleHistory({
      vehicleId: options.vehicleId,
      from: range.from,
      to: range.to,
      minStopSec: options.minStopSec,
      minTripBreakSec: options.minTripBreakSec,
      maxPoints: options.maxPoints,
    }),
    Geofence.find().select("name center radiusMeters").lean(),
  ]);

  if (geofences.length > 0) {
    analytics.stops = attachZoneNamesToStops(analytics.stops, geofences);
    analytics.trips = analytics.trips.map((t) => ({
      ...t,
      stops: attachZoneNamesToStops(t.stops, geofences),
    }));
  }

  return {
    date,
    timezone: IST_TIMEZONE,
    range,
    ...analytics,
  };
}

export interface GetFleetDailyReportOptions {
  date?: string;
  minStopSec?: number;
  minTripBreakSec?: number;
}

export interface FleetDailyVehicleReport {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  deviceId: string | null;
  deviceName: string | null;
  status: DeviceStatus;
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

export interface FleetDailyReportResult {
  date: string;
  timezone: typeof IST_TIMEZONE;
  fleetSummary: FleetDailyReportSummary;
  vehicles: FleetDailyVehicleReport[];
}

export interface FleetReportVehicleInput {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  deviceId: string | null;
  deviceName: string | null;
  status: DeviceStatus;
  telemetryRecords: RawTelemetryRecord[];
}

/**
 * Computes the fleet-wide IST daily report from pre-fetched vehicle metadata and raw telemetry slices.
 */
export function buildFleetDailyReport(
  date: string,
  inputs: FleetReportVehicleInput[],
  options: { minStopSec?: number; minTripBreakSec?: number } = {},
): FleetDailyReportResult {
  let vehiclesWithActivity = 0;
  let totalDistanceKm = 0;
  let totalTrips = 0;
  let totalStops = 0;
  let totalMovingDurationSec = 0;
  let totalStoppedDurationSec = 0;

  const vehicles: FleetDailyVehicleReport[] = inputs.map((item) => {
    const points = normalizeTelemetryPoints(item.telemetryRecords);
    const analytics = computeTripAnalytics(points, {
      minStopSec: options.minStopSec,
      minTripBreakSec: options.minTripBreakSec,
      // Keep points un-truncated internally so trip/stop analytics use full fidelity; omit from output.
      maxPoints: Math.max(points.length, 1),
    });

    if (analytics.summary.totalPoints > 0 || analytics.trips.length > 0) {
      vehiclesWithActivity++;
    }
    totalDistanceKm += analytics.summary.totalDistanceKm;
    totalTrips += analytics.trips.length;
    totalStops += analytics.stops.length;
    totalMovingDurationSec += analytics.summary.movingDurationSec;
    totalStoppedDurationSec += analytics.summary.stoppedDurationSec;

    return {
      vehicleId: item.vehicleId,
      vehicleNumber: item.vehicleNumber,
      vehicleName: item.vehicleName,
      deviceId: item.deviceId,
      deviceName: item.deviceName,
      status: item.status,
      summary: {
        ...analytics.summary,
        returnedPoints: 0,
      },
      trips: analytics.trips,
      stops: analytics.stops,
    };
  });

  return {
    date,
    timezone: IST_TIMEZONE,
    fleetSummary: {
      totalVehicles: vehicles.length,
      vehiclesWithActivity,
      totalDistanceKm: roundTo(totalDistanceKm, 3),
      totalTrips,
      totalStops,
      totalMovingDurationSec,
      totalStoppedDurationSec,
    },
    vehicles,
  };
}

function findGeofenceNameForCoord(
  latitude: number,
  longitude: number,
  geofences: ReadonlyArray<{
    name: string;
    radiusMeters: number;
    center: { coordinates: number[] };
  }>,
): string | null {
  for (const fence of geofences) {
    const [fenceLng, fenceLat] = fence.center.coordinates;
    if (
      typeof fenceLat === "number" &&
      typeof fenceLng === "number" &&
      haversineMeters({ latitude, longitude }, { latitude: fenceLat, longitude: fenceLng }) <=
        fence.radiusMeters
    ) {
      return fence.name;
    }
  }
  return null;
}

function attachZoneNamesToStops(
  stops: HistoryStop[],
  geofences: ReadonlyArray<{
    name: string;
    radiusMeters: number;
    center: { coordinates: number[] };
  }>,
): HistoryStop[] {
  return stops.map((stop) => ({
    ...stop,
    zoneName: findGeofenceNameForCoord(stop.latitude, stop.longitude, geofences),
  }));
}

/**
 * Builds an IST daily fleet report across ALL registered vehicles (online, delayed, and offline).
 * Uses the `{ vehicleId, deviceTimestamp }` index on `GpsTelemetry` and omits raw GPS point arrays.
 */
export async function getFleetDailyReport(
  options: GetFleetDailyReportOptions & { vehicleIds?: string[] } = {},
): Promise<FleetDailyReportResult> {
  const date = options.date ?? getTodayIstDateString();
  const range = istDateToUtcRange(date);

  const vehicleFilter: Record<string, unknown> = {};
  if (options.vehicleIds && options.vehicleIds.length > 0) {
    vehicleFilter._id = {
      $in: options.vehicleIds.map((id) => new Types.ObjectId(id)),
    };
  }

  const [vehicles, devices, latestLocations, geofences] = await Promise.all([
    Vehicle.find(vehicleFilter)
      .select("vehicleNumber vehicleName")
      .sort({ vehicleNumber: 1 })
      .lean(),
    Device.find({ vehicleId: { $ne: null } })
      .select("deviceId deviceName vehicleId lastSeenAt")
      .lean(),
    LatestLocation.find()
      .select("vehicleId deviceId receivedAt")
      .lean(),
    Geofence.find().select("name center radiusMeters").lean(),
  ]);

  const vehicleIds = vehicles.map((v) => v._id);
  const telemetryDocs =
    vehicleIds.length > 0
      ? await GpsTelemetry.find({
          vehicleId: { $in: vehicleIds },
          deviceTimestamp: { $gte: range.from, $lte: range.to },
        })
          .select("vehicleId location.coordinates speed deviceTimestamp")
          .sort({ vehicleId: 1, deviceTimestamp: 1 })
          .lean()
      : [];

  const telemetryByVehicleId = new Map<string, RawTelemetryRecord[]>();
  for (const doc of telemetryDocs) {
    const key = doc.vehicleId.toString();
    let list = telemetryByVehicleId.get(key);
    if (!list) {
      list = [];
      telemetryByVehicleId.set(key, list);
    }
    list.push(doc);
  }

  const deviceByVehicleId = new Map<string, (typeof devices)[number]>();
  for (const device of devices) {
    if (device.vehicleId) {
      deviceByVehicleId.set(device.vehicleId.toString(), device);
    }
  }

  const latestByVehicleId = new Map(
    latestLocations.map((loc) => [loc.vehicleId.toString(), loc]),
  );

  const now = new Date();
  const inputs: FleetReportVehicleInput[] = vehicles.map((vehicle) => {
    const vehicleId = vehicle._id.toString();
    const device = deviceByVehicleId.get(vehicleId);
    const latest = latestByVehicleId.get(vehicleId);

    return {
      vehicleId,
      vehicleNumber: vehicle.vehicleNumber,
      vehicleName: vehicle.vehicleName,
      deviceId: device?.deviceId ?? latest?.deviceId ?? null,
      deviceName: device?.deviceName ?? null,
      status: computeHeartbeatStatus(
        device?.lastSeenAt ?? latest?.receivedAt ?? null,
        now,
      ),
      telemetryRecords: telemetryByVehicleId.get(vehicleId) ?? [],
    };
  });

  const result = buildFleetDailyReport(date, inputs, {
    minStopSec: options.minStopSec,
    minTripBreakSec: options.minTripBreakSec,
  });

  if (geofences.length > 0) {
    result.vehicles = result.vehicles.map((v) => ({
      ...v,
      stops: attachZoneNamesToStops(v.stops, geofences),
      trips: v.trips.map((t) => ({
        ...t,
        stops: attachZoneNamesToStops(t.stops, geofences),
      })),
    }));
  }

  return result;
}

export type ReportPeriodMode = "daily" | "range" | "monthly" | "yearly";

export interface MultiPeriodAnalyticsOptions {
  mode: ReportPeriodMode;
  date?: string;
  from?: string;
  to?: string;
  year?: string;
  vehicleIds?: string[];
  minStopSec?: number;
  minTripBreakSec?: number;
}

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
  month: string; // YYYY-MM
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
  totalCost: number;
  costPerKm: number | null;
}

function computeCostMetrics(
  distanceKm: number,
  fuelCost: number,
  maintenanceCost: number,
): { totalCost: number; costPerKm: number | null } {
  const totalCost = roundTo(fuelCost + maintenanceCost, 2);
  const costPerKm = distanceKm > 0 ? roundTo(totalCost / distanceKm, 2) : null;
  return { totalCost, costPerKm };
}

export interface MultiPeriodVehicleReport {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  deviceId: string | null;
  deviceName: string | null;
  status: DeviceStatus;
  totals: PeriodVehicleSummaryTotals;
  dailyRows?: PeriodDailyRow[];
  monthlyRows?: PeriodMonthlyRow[];
  summary?: HistorySummary;
  trips?: HistoryTrip[];
  stops?: HistoryStop[];
}

export interface MultiPeriodAnalyticsResult {
  mode: ReportPeriodMode;
  fromDate: string;
  toDate: string;
  year?: string;
  timezone: typeof IST_TIMEZONE;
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
    totalCost: number;
    costPerKm: number | null;
  };
  vehicles: MultiPeriodVehicleReport[];
}

interface DayTelemetryMetrics {
  pointCount: number;
  distanceKm: number;
  tripCount: number;
  stopCount: number;
  movingDurationSec: number;
  stoppedDurationSec: number;
  maxSpeedKmh: number;
  avgMovingSpeedKmh: number;
}

function enumerateIstDates(fromDate: string, toDate: string): string[] {
  const start = new Date(`${fromDate}T00:00:00Z`);
  const end = new Date(`${toDate}T00:00:00Z`);
  const dates: string[] = [];
  for (let ms = start.getTime(); ms <= end.getTime(); ms += 86_400_000) {
    const d = new Date(ms);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

function enumerateMonths(fromMonth: string, toMonth: string): string[] {
  const [fy, fm] = fromMonth.split("-").map(Number);
  const [ty, tm] = toMonth.split("-").map(Number);
  const months: string[] = [];
  let y = fy;
  let m = fm;
  while (y < ty || (y === ty && m <= tm)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

function lastDayOfMonth(yearMonth: string): string {
  const [y, m] = yearMonth.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0));
  return last.toISOString().slice(0, 10);
}

/**
 * Multi-period analytics across Daily (granular trips & stops), Range (day-by-day),
 * Monthly (month-by-month), and Yearly (annual scorecard), joining FuelLog & MaintenanceLog in IST.
 */
export async function getMultiPeriodAnalytics(
  options: MultiPeriodAnalyticsOptions,
): Promise<MultiPeriodAnalyticsResult> {
  const todayIst = getTodayIstDateString();
  const minStopSec = options.minStopSec ?? DEFAULT_MIN_STOP_SEC;
  const minTripBreakSec = options.minTripBreakSec ?? DEFAULT_MIN_TRIP_BREAK_SEC;

  if (options.mode === "daily") {
    const date = options.date ?? todayIst;
    const daily = await getFleetDailyReport({
      date,
      minStopSec,
      minTripBreakSec,
      vehicleIds: options.vehicleIds,
    });

    const utcRange = istDateToUtcRange(date);
    const vehicleObjectIds = daily.vehicles.map((v) => new Types.ObjectId(v.vehicleId));

    const [fuelAgg, maintAgg] =
      vehicleObjectIds.length > 0
        ? await Promise.all([
            FuelLog.aggregate<{
              _id: Types.ObjectId;
              liters: number;
              cost: number;
            }>([
              {
                $match: {
                  vehicleId: { $in: vehicleObjectIds },
                  date: { $gte: utcRange.from, $lte: utcRange.to },
                },
              },
              {
                $group: {
                  _id: "$vehicleId",
                  liters: { $sum: "$liters" },
                  cost: { $sum: "$totalCost" },
                },
              },
            ]),
            MaintenanceLog.aggregate<{
              _id: Types.ObjectId;
              cost: number;
              count: number;
            }>([
              {
                $match: {
                  vehicleId: { $in: vehicleObjectIds },
                  serviceDate: { $gte: utcRange.from, $lte: utcRange.to },
                },
              },
              {
                $group: {
                  _id: "$vehicleId",
                  cost: { $sum: "$cost" },
                  count: { $sum: 1 },
                },
              },
            ]),
          ])
        : [[], []];

    const fuelMap = new Map(fuelAgg.map((r) => [r._id.toString(), r]));
    const maintMap = new Map(maintAgg.map((r) => [r._id.toString(), r]));

    let totalFuelLiters = 0;
    let totalFuelCost = 0;
    let totalMaintenanceCost = 0;
    let totalMaintenanceCount = 0;

    const vehicles: MultiPeriodVehicleReport[] = daily.vehicles.map((v) => {
      const f = fuelMap.get(v.vehicleId);
      const m = maintMap.get(v.vehicleId);
      const fuelLiters = roundTo(f?.liters ?? 0, 2);
      const fuelCost = roundTo(f?.cost ?? 0, 2);
      const maintenanceCost = roundTo(m?.cost ?? 0, 2);
      const maintenanceCount = m?.count ?? 0;

      totalFuelLiters += fuelLiters;
      totalFuelCost += fuelCost;
      totalMaintenanceCost += maintenanceCost;
      totalMaintenanceCount += maintenanceCount;

      const costMetrics = computeCostMetrics(
        v.summary.totalDistanceKm,
        fuelCost,
        maintenanceCost,
      );

      return {
        vehicleId: v.vehicleId,
        vehicleNumber: v.vehicleNumber,
        vehicleName: v.vehicleName,
        deviceId: v.deviceId,
        deviceName: v.deviceName,
        status: v.status,
        totals: {
          distanceKm: v.summary.totalDistanceKm,
          activeDays: v.summary.totalPoints > 0 || v.trips.length > 0 ? 1 : 0,
          trips: v.trips.length,
          stops: v.stops.length,
          movingDurationSec: v.summary.movingDurationSec,
          stoppedDurationSec: v.summary.stoppedDurationSec,
          avgMovingSpeedKmh: v.summary.avgMovingSpeedKmh,
          maxSpeedKmh: v.summary.maxSpeedKmh,
          fuelLiters,
          fuelCost,
          avgKmPerLiter:
            fuelLiters > 0 && v.summary.totalDistanceKm > 0
              ? roundTo(v.summary.totalDistanceKm / fuelLiters, 2)
              : null,
          maintenanceCost,
          maintenanceCount,
          ...costMetrics,
        },
        summary: v.summary,
        trips: v.trips,
        stops: v.stops,
      };
    });

    const totalDistanceKm = daily.fleetSummary.totalDistanceKm;
    const roundedFuelCost = roundTo(totalFuelCost, 2);
    const roundedMaintCost = roundTo(totalMaintenanceCost, 2);
    const fleetCostMetrics = computeCostMetrics(
      totalDistanceKm,
      roundedFuelCost,
      roundedMaintCost,
    );
    return {
      mode: "daily",
      fromDate: date,
      toDate: date,
      timezone: IST_TIMEZONE,
      fleetSummary: {
        ...daily.fleetSummary,
        totalFuelLiters: roundTo(totalFuelLiters, 2),
        totalFuelCost: roundedFuelCost,
        avgKmPerLiter:
          totalFuelLiters > 0 && totalDistanceKm > 0
            ? roundTo(totalDistanceKm / totalFuelLiters, 2)
            : null,
        totalMaintenanceCost: roundedMaintCost,
        totalMaintenanceCount,
        ...fleetCostMetrics,
      },
      vehicles,
    };
  }

  let fromDate: string;
  let toDate: string;
  let resolvedYear: string | undefined;

  if (options.mode === "range") {
    toDate = options.to ?? todayIst;
    fromDate =
      options.from ??
      toIstDateString(new Date(istDateToUtcRange(toDate).from.getTime() - 6 * 86_400_000));
  } else if (options.mode === "monthly") {
    const currentYear = todayIst.slice(0, 4);
    const rawFromMonth = (options.from ?? `${currentYear}-01`).slice(0, 7);
    const rawToMonth = (options.to ?? todayIst.slice(0, 7)).slice(0, 7);
    fromDate = `${rawFromMonth}-01`;
    toDate = lastDayOfMonth(rawToMonth);
  } else {
    resolvedYear = options.year ?? todayIst.slice(0, 4);
    fromDate = `${resolvedYear}-01-01`;
    toDate = `${resolvedYear}-12-31`;
  }

  const utcFrom = istDateToUtcRange(fromDate).from;
  const utcTo = istDateToUtcRange(toDate).to;

  const vehicleFilter: Record<string, unknown> = {};
  if (options.vehicleIds && options.vehicleIds.length > 0) {
    vehicleFilter._id = {
      $in: options.vehicleIds.map((id) => new Types.ObjectId(id)),
    };
  }

  const [vehicles, devices, latestLocations] = await Promise.all([
    Vehicle.find(vehicleFilter)
      .select("vehicleNumber vehicleName")
      .sort({ vehicleNumber: 1 })
      .lean(),
    Device.find({ vehicleId: { $ne: null } })
      .select("deviceId deviceName vehicleId lastSeenAt")
      .lean(),
    LatestLocation.find()
      .select("vehicleId deviceId receivedAt")
      .lean(),
  ]);

  const vehicleObjectIds = vehicles.map((v) => v._id);
  if (vehicleObjectIds.length === 0) {
    return {
      mode: options.mode,
      fromDate,
      toDate,
      ...(resolvedYear ? { year: resolvedYear } : {}),
      timezone: IST_TIMEZONE,
      fleetSummary: {
        totalVehicles: 0,
        vehiclesWithActivity: 0,
        totalDistanceKm: 0,
        totalTrips: 0,
        totalStops: 0,
        totalMovingDurationSec: 0,
        totalStoppedDurationSec: 0,
        totalFuelLiters: 0,
        totalFuelCost: 0,
        avgKmPerLiter: null,
        totalMaintenanceCost: 0,
        totalMaintenanceCount: 0,
        totalCost: 0,
        costPerKm: null,
      },
      vehicles: [],
    };
  }

  const [pointCountsAgg, cachedSummaries, fuelAgg, maintAgg] = await Promise.all([
    GpsTelemetry.aggregate<{
      _id: { vehicleId: Types.ObjectId; date: string };
      pointCount: number;
    }>([
      {
        $match: {
          vehicleId: { $in: vehicleObjectIds },
          deviceTimestamp: { $gte: utcFrom, $lte: utcTo },
        },
      },
      {
        $group: {
          _id: {
            vehicleId: "$vehicleId",
            date: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$deviceTimestamp",
                timezone: IST_TIMEZONE,
              },
            },
          },
          pointCount: { $sum: 1 },
        },
      },
    ]),
    DailyVehicleSummary.find({
      vehicleId: { $in: vehicleObjectIds },
      date: { $gte: fromDate, $lte: toDate, $lt: todayIst },
    }).lean(),
    FuelLog.aggregate<{
      _id: { vehicleId: Types.ObjectId; date: string };
      liters: number;
      cost: number;
    }>([
      {
        $match: {
          vehicleId: { $in: vehicleObjectIds },
          date: { $gte: utcFrom, $lte: utcTo },
        },
      },
      {
        $group: {
          _id: {
            vehicleId: "$vehicleId",
            date: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$date",
                timezone: IST_TIMEZONE,
              },
            },
          },
          liters: { $sum: "$liters" },
          cost: { $sum: "$totalCost" },
        },
      },
    ]),
    MaintenanceLog.aggregate<{
      _id: { vehicleId: Types.ObjectId; date: string };
      cost: number;
      count: number;
    }>([
      {
        $match: {
          vehicleId: { $in: vehicleObjectIds },
          serviceDate: { $gte: utcFrom, $lte: utcTo },
        },
      },
      {
        $group: {
          _id: {
            vehicleId: "$vehicleId",
            date: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$serviceDate",
                timezone: IST_TIMEZONE,
              },
            },
          },
          cost: { $sum: "$cost" },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const cachedMap = new Map<string, (typeof cachedSummaries)[number]>();
  for (const c of cachedSummaries) {
    cachedMap.set(`${c.vehicleId.toString()}|${c.date}`, c);
  }

  const dayMetricsMap = new Map<string, DayTelemetryMetrics>();
  const missKeys = new Set<string>();
  const missVehicleIdSet = new Set<string>();
  let minMissDate: string | null = null;
  let maxMissDate: string | null = null;

  for (const row of pointCountsAgg) {
    const vId = row._id.vehicleId.toString();
    const dStr = row._id.date;
    const key = `${vId}|${dStr}`;
    const cached = dStr < todayIst ? cachedMap.get(key) : undefined;

    if (
      cached &&
      cached.pointCount === row.pointCount &&
      cached.minStopSec === minStopSec &&
      cached.minTripBreakSec === minTripBreakSec
    ) {
      dayMetricsMap.set(key, {
        pointCount: cached.pointCount,
        distanceKm: cached.distanceKm,
        tripCount: cached.tripCount,
        stopCount: cached.stopCount,
        movingDurationSec: cached.movingDurationSec,
        stoppedDurationSec: cached.stoppedDurationSec,
        maxSpeedKmh: cached.maxSpeedKmh,
        avgMovingSpeedKmh: cached.avgMovingSpeedKmh,
      });
    } else {
      missKeys.add(key);
      missVehicleIdSet.add(vId);
      if (minMissDate === null || dStr < minMissDate) minMissDate = dStr;
      if (maxMissDate === null || dStr > maxMissDate) maxMissDate = dStr;
    }
  }

  if (missKeys.size > 0 && minMissDate !== null && maxMissDate !== null) {
    const missUtcFrom = istDateToUtcRange(minMissDate).from;
    const missUtcTo = istDateToUtcRange(maxMissDate).to;
    const missVehicleObjIds = Array.from(missVehicleIdSet).map(
      (id) => new Types.ObjectId(id),
    );

    const canCacheDefault =
      minStopSec === DEFAULT_MIN_STOP_SEC &&
      minTripBreakSec === DEFAULT_MIN_TRIP_BREAK_SEC;
    const cacheUpserts: Array<{
      updateOne: {
        filter: { vehicleId: Types.ObjectId; date: string };
        update: { $set: Record<string, unknown> };
        upsert: true;
      };
    }> = [];

    let activeKey: string | null = null;
    let activeVehicleId = "";
    let activeDate = "";
    let bucket: RawTelemetryRecord[] = [];

    const flushBucket = () => {
      if (!activeKey || bucket.length === 0 || !missKeys.has(activeKey)) {
        bucket = [];
        return;
      }
      const points = normalizeTelemetryPoints(bucket);
      const analytics = computeTripAnalytics(points, {
        minStopSec,
        minTripBreakSec,
        maxPoints: Math.max(points.length, 1),
      });
      const metrics: DayTelemetryMetrics = {
        pointCount: bucket.length,
        distanceKm: analytics.summary.totalDistanceKm,
        tripCount: analytics.trips.length,
        stopCount: analytics.stops.length,
        movingDurationSec: analytics.summary.movingDurationSec,
        stoppedDurationSec: analytics.summary.stoppedDurationSec,
        maxSpeedKmh: analytics.summary.maxSpeedKmh,
        avgMovingSpeedKmh: analytics.summary.avgMovingSpeedKmh,
      };
      dayMetricsMap.set(activeKey, metrics);

      // Only cache completed past IST days, never today's incomplete IST day.
      if (canCacheDefault && activeDate < todayIst) {
        cacheUpserts.push({
          updateOne: {
            filter: {
              vehicleId: new Types.ObjectId(activeVehicleId),
              date: activeDate,
            },
            update: {
              $set: {
                minStopSec,
                minTripBreakSec,
                ...metrics,
              },
            },
            upsert: true,
          },
        });
      }
      bucket = [];
    };

    const cursor = GpsTelemetry.find({
      vehicleId: { $in: missVehicleObjIds },
      deviceTimestamp: { $gte: missUtcFrom, $lte: missUtcTo },
    })
      .select("vehicleId location.coordinates speed deviceTimestamp")
      .sort({ vehicleId: 1, deviceTimestamp: 1 })
      .lean()
      .cursor();

    try {
      for await (const doc of cursor) {
        const vId = doc.vehicleId.toString();
        const dStr = toIstDateString(doc.deviceTimestamp);
        const key = `${vId}|${dStr}`;
        if (!missKeys.has(key)) {
          continue;
        }
        if (key !== activeKey) {
          flushBucket();
          activeKey = key;
          activeVehicleId = vId;
          activeDate = dStr;
        }
        bucket.push(doc);
      }
      flushBucket();
    } finally {
      await cursor.close();
    }

    if (cacheUpserts.length > 0) {
      await DailyVehicleSummary.bulkWrite(cacheUpserts, { ordered: false }).catch(
        () => undefined,
      );
    }
  }

  const fuelByKey = new Map(
    fuelAgg.map((r) => [`${r._id.vehicleId.toString()}|${r._id.date}`, r]),
  );
  const maintByKey = new Map(
    maintAgg.map((r) => [`${r._id.vehicleId.toString()}|${r._id.date}`, r]),
  );

  // Collect all IST dates that have any telemetry, fuel, or maintenance per vehicle
  const allDatesByVehicle = new Map<string, Set<string>>();
  for (const key of dayMetricsMap.keys()) {
    const [vId, dStr] = key.split("|");
    let set = allDatesByVehicle.get(vId);
    if (!set) {
      set = new Set();
      allDatesByVehicle.set(vId, set);
    }
    set.add(dStr);
  }
  for (const key of [...fuelByKey.keys(), ...maintByKey.keys()]) {
    const [vId, dStr] = key.split("|");
    let set = allDatesByVehicle.get(vId);
    if (!set) {
      set = new Set();
      allDatesByVehicle.set(vId, set);
    }
    set.add(dStr);
  }

  const deviceByVehicleId = new Map<string, (typeof devices)[number]>();
  for (const device of devices) {
    if (device.vehicleId) {
      deviceByVehicleId.set(device.vehicleId.toString(), device);
    }
  }
  const latestByVehicleId = new Map(
    latestLocations.map((loc) => [loc.vehicleId.toString(), loc]),
  );

  const rangeDateList =
    options.mode === "range" ? enumerateIstDates(fromDate, toDate) : [];
  const monthList =
    options.mode === "monthly"
      ? enumerateMonths(fromDate.slice(0, 7), toDate.slice(0, 7))
      : [];

  const now = new Date();
  let fleetActiveVehicles = 0;
  let fleetDistanceKm = 0;
  let fleetTrips = 0;
  let fleetStops = 0;
  let fleetMovingSec = 0;
  let fleetStoppedSec = 0;
  let fleetFuelLiters = 0;
  let fleetFuelCost = 0;
  let fleetMaintCost = 0;
  let fleetMaintCount = 0;

  const vehicleReports: MultiPeriodVehicleReport[] = vehicles.map((vehicle) => {
    const vId = vehicle._id.toString();
    const device = deviceByVehicleId.get(vId);
    const latest = latestByVehicleId.get(vId);

    const buildDayRow = (dStr: string): PeriodDailyRow => {
      const key = `${vId}|${dStr}`;
      const tel = dayMetricsMap.get(key);
      const fuel = fuelByKey.get(key);
      const maint = maintByKey.get(key);
      return {
        date: dStr,
        distanceKm: roundTo(tel?.distanceKm ?? 0, 3),
        trips: tel?.tripCount ?? 0,
        stops: tel?.stopCount ?? 0,
        movingDurationSec: tel?.movingDurationSec ?? 0,
        stoppedDurationSec: tel?.stoppedDurationSec ?? 0,
        avgMovingSpeedKmh: roundTo(tel?.avgMovingSpeedKmh ?? 0, 2),
        maxSpeedKmh: roundTo(tel?.maxSpeedKmh ?? 0, 2),
        fuelLiters: roundTo(fuel?.liters ?? 0, 2),
        fuelCost: roundTo(fuel?.cost ?? 0, 2),
        maintenanceCost: roundTo(maint?.cost ?? 0, 2),
        maintenanceCount: maint?.count ?? 0,
      };
    };

    const datesForTotals =
      options.mode === "range"
        ? rangeDateList
        : Array.from(allDatesByVehicle.get(vId) ?? []).sort();

    let vDistanceKm = 0;
    let vActiveDays = 0;
    let vTrips = 0;
    let vStops = 0;
    let vMovingSec = 0;
    let vStoppedSec = 0;
    let vMaxSpeed = 0;
    let vWeightedSpeedSum = 0;
    let vFuelLiters = 0;
    let vFuelCost = 0;
    let vMaintCost = 0;
    let vMaintCount = 0;

    const dailyRows: PeriodDailyRow[] = [];
    const monthBuckets = new Map<
      string,
      {
        distanceKm: number;
        activeDays: number;
        trips: number;
        stops: number;
        movingDurationSec: number;
        stoppedDurationSec: number;
        maxSpeedKmh: number;
        weightedSpeedSum: number;
        fuelLiters: number;
        fuelCost: number;
        maintenanceCost: number;
        maintenanceCount: number;
      }
    >();

    for (const dStr of datesForTotals) {
      const row = buildDayRow(dStr);
      if (options.mode === "range") {
        dailyRows.push(row);
      }

      const tel = dayMetricsMap.get(`${vId}|${dStr}`);
      const isActiveDay = (tel?.pointCount ?? 0) > 0 || row.trips > 0;

      vDistanceKm += row.distanceKm;
      if (isActiveDay) vActiveDays += 1;
      vTrips += row.trips;
      vStops += row.stops;
      vMovingSec += row.movingDurationSec;
      vStoppedSec += row.stoppedDurationSec;
      if (row.maxSpeedKmh > vMaxSpeed) vMaxSpeed = row.maxSpeedKmh;
      if (row.movingDurationSec > 0 && row.avgMovingSpeedKmh > 0) {
        vWeightedSpeedSum += row.avgMovingSpeedKmh * row.movingDurationSec;
      }
      vFuelLiters += row.fuelLiters;
      vFuelCost += row.fuelCost;
      vMaintCost += row.maintenanceCost;
      vMaintCount += row.maintenanceCount;

      if (options.mode === "monthly") {
        const mKey = dStr.slice(0, 7);
        const mb = monthBuckets.get(mKey) ?? {
          distanceKm: 0,
          activeDays: 0,
          trips: 0,
          stops: 0,
          movingDurationSec: 0,
          stoppedDurationSec: 0,
          maxSpeedKmh: 0,
          weightedSpeedSum: 0,
          fuelLiters: 0,
          fuelCost: 0,
          maintenanceCost: 0,
          maintenanceCount: 0,
        };
        mb.distanceKm += row.distanceKm;
        if (isActiveDay) mb.activeDays += 1;
        mb.trips += row.trips;
        mb.stops += row.stops;
        mb.movingDurationSec += row.movingDurationSec;
        mb.stoppedDurationSec += row.stoppedDurationSec;
        if (row.maxSpeedKmh > mb.maxSpeedKmh) mb.maxSpeedKmh = row.maxSpeedKmh;
        if (row.movingDurationSec > 0 && row.avgMovingSpeedKmh > 0) {
          mb.weightedSpeedSum += row.avgMovingSpeedKmh * row.movingDurationSec;
        }
        mb.fuelLiters += row.fuelLiters;
        mb.fuelCost += row.fuelCost;
        mb.maintenanceCost += row.maintenanceCost;
        mb.maintenanceCount += row.maintenanceCount;
        monthBuckets.set(mKey, mb);
      }
    }

    const monthlyRows: PeriodMonthlyRow[] | undefined =
      options.mode === "monthly"
        ? monthList.map((mKey) => {
            const mb = monthBuckets.get(mKey);
            const dist = roundTo(mb?.distanceKm ?? 0, 3);
            const liters = roundTo(mb?.fuelLiters ?? 0, 2);
            const movSec = mb?.movingDurationSec ?? 0;
            return {
              month: mKey,
              distanceKm: dist,
              activeDays: mb?.activeDays ?? 0,
              trips: mb?.trips ?? 0,
              stops: mb?.stops ?? 0,
              movingDurationSec: movSec,
              stoppedDurationSec: mb?.stoppedDurationSec ?? 0,
              avgMovingSpeedKmh:
                movSec > 0 ? roundTo((mb?.weightedSpeedSum ?? 0) / movSec, 2) : 0,
              maxSpeedKmh: roundTo(mb?.maxSpeedKmh ?? 0, 2),
              fuelLiters: liters,
              fuelCost: roundTo(mb?.fuelCost ?? 0, 2),
              avgKmPerLiter: liters > 0 && dist > 0 ? roundTo(dist / liters, 2) : null,
              maintenanceCost: roundTo(mb?.maintenanceCost ?? 0, 2),
              maintenanceCount: mb?.maintenanceCount ?? 0,
            };
          })
        : undefined;

    const roundedDist = roundTo(vDistanceKm, 3);
    const roundedLiters = roundTo(vFuelLiters, 2);
    if (vActiveDays > 0) fleetActiveVehicles += 1;
    fleetDistanceKm += roundedDist;
    fleetTrips += vTrips;
    fleetStops += vStops;
    fleetMovingSec += vMovingSec;
    fleetStoppedSec += vStoppedSec;
    fleetFuelLiters += roundedLiters;
    fleetFuelCost += vFuelCost;
    fleetMaintCost += vMaintCost;
    fleetMaintCount += vMaintCount;

    const roundedFuelCost = roundTo(vFuelCost, 2);
    const roundedMaintCost = roundTo(vMaintCost, 2);
    const vCostMetrics = computeCostMetrics(
      roundedDist,
      roundedFuelCost,
      roundedMaintCost,
    );

    return {
      vehicleId: vId,
      vehicleNumber: vehicle.vehicleNumber,
      vehicleName: vehicle.vehicleName,
      deviceId: device?.deviceId ?? latest?.deviceId ?? null,
      deviceName: device?.deviceName ?? null,
      status: computeHeartbeatStatus(
        device?.lastSeenAt ?? latest?.receivedAt ?? null,
        now,
      ),
      totals: {
        distanceKm: roundedDist,
        activeDays: vActiveDays,
        trips: vTrips,
        stops: vStops,
        movingDurationSec: vMovingSec,
        stoppedDurationSec: vStoppedSec,
        avgMovingSpeedKmh:
          vMovingSec > 0 ? roundTo(vWeightedSpeedSum / vMovingSec, 2) : 0,
        maxSpeedKmh: roundTo(vMaxSpeed, 2),
        fuelLiters: roundedLiters,
        fuelCost: roundedFuelCost,
        avgKmPerLiter:
          roundedLiters > 0 && roundedDist > 0
            ? roundTo(roundedDist / roundedLiters, 2)
            : null,
        maintenanceCost: roundedMaintCost,
        maintenanceCount: vMaintCount,
        ...vCostMetrics,
      },
      ...(options.mode === "range" ? { dailyRows } : {}),
      ...(options.mode === "monthly" ? { monthlyRows } : {}),
    };
  });

  const roundedFleetDist = roundTo(fleetDistanceKm, 3);
  const roundedFleetLiters = roundTo(fleetFuelLiters, 2);
  const roundedFleetFuelCost = roundTo(fleetFuelCost, 2);
  const roundedFleetMaintCost = roundTo(fleetMaintCost, 2);
  const fleetCostMetrics = computeCostMetrics(
    roundedFleetDist,
    roundedFleetFuelCost,
    roundedFleetMaintCost,
  );

  return {
    mode: options.mode,
    fromDate,
    toDate,
    ...(resolvedYear ? { year: resolvedYear } : {}),
    timezone: IST_TIMEZONE,
    fleetSummary: {
      totalVehicles: vehicleReports.length,
      vehiclesWithActivity: fleetActiveVehicles,
      totalDistanceKm: roundedFleetDist,
      totalTrips: fleetTrips,
      totalStops: fleetStops,
      totalMovingDurationSec: fleetMovingSec,
      totalStoppedDurationSec: fleetStoppedSec,
      totalFuelLiters: roundedFleetLiters,
      totalFuelCost: roundedFleetFuelCost,
      avgKmPerLiter:
        roundedFleetLiters > 0 && roundedFleetDist > 0
          ? roundTo(roundedFleetDist / roundedFleetLiters, 2)
          : null,
      totalMaintenanceCost: roundedFleetMaintCost,
      totalMaintenanceCount: fleetMaintCount,
      ...fleetCostMetrics,
    },
    vehicles: vehicleReports,
  };
}
