import { Types } from "mongoose";
import { GpsTelemetry } from "../models/GpsTelemetry";

export const IST_TIMEZONE = "Asia/Kolkata" as const;
const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30

export const DEFAULT_MIN_STOP_SEC = 120;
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

export interface HistoryStop {
  latitude: number;
  longitude: number;
  startTime: Date;
  endTime: Date;
  durationSec: number;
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
  maxPoints?: number;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Returns today's calendar date (`YYYY-MM-DD`) in IST (`Asia/Kolkata`).
 */
export function getTodayIstDateString(now: Date = new Date()): string {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const year = istNow.getUTCFullYear();
  const month = String(istNow.getUTCMonth() + 1).padStart(2, "0");
  const day = String(istNow.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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
 * Computes trip summary metrics, stop clusters, and downsampled track points from clean sorted points.
 */
export function computeTripAnalytics(
  rawPoints: HistoryPoint[],
  options: { minStopSec?: number; maxPoints?: number } = {},
): TripAnalyticsResult {
  const minStopSec = options.minStopSec ?? DEFAULT_MIN_STOP_SEC;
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
      stops: [],
      points: [],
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

  const { stops, boundaryIndices } = detectStopsWithBoundaries(points, minStopSec);
  const sampledPoints = downsamplePoints(points, maxPoints, boundaryIndices);

  return {
    summary: {
      totalDistanceKm: roundTo(totalDistanceMeters / 1000, 3),
      maxSpeedKmh: roundTo(maxSpeedKmh, 2),
      avgMovingSpeedKmh:
        movingSpeedCount > 0 ? roundTo(movingSpeedSum / movingSpeedCount, 2) : 0,
      movingDurationSec: Math.round(movingSec),
      stoppedDurationSec: Math.round(stoppedSec),
      startTime: points[0].deviceTimestamp,
      endTime: points[points.length - 1].deviceTimestamp,
      totalPoints: points.length,
      returnedPoints: sampledPoints.length,
    },
    stops,
    points: sampledPoints,
  };
}

/**
 * Queries `GpsTelemetry` for a vehicle within `[from, to]` using the `{ vehicleId, deviceTimestamp }` index
 * and returns computed trip summary, detected stops, and downsampled points.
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
    maxPoints: options.maxPoints,
  });
}
