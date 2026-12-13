import type { LiveVehicle, LocationUpdatePayload, VehicleStatus } from "../types/tracking";

const ONLINE_THRESHOLD_MS = 30_000;
const DELAYED_THRESHOLD_MS = 60_000;
export const MAX_TRAIL_POINTS = 30;

export interface VehicleTrack {
  points: Array<[number, number]>;
  bearing: number;
}

const istFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "medium",
});

/** Compute online (<30s), delayed (30-60s), or offline (>60s) from receivedAt. */
export function computeVehicleStatus(
  receivedAt: string | null,
  nowMs: number = Date.now(),
): VehicleStatus {
  if (!receivedAt) {
    return "offline";
  }
  const ts = Date.parse(receivedAt);
  if (Number.isNaN(ts)) {
    return "offline";
  }
  const elapsedMs = nowMs - ts;
  if (elapsedMs < ONLINE_THRESHOLD_MS) {
    return "online";
  }
  if (elapsedMs <= DELAYED_THRESHOLD_MS) {
    return "delayed";
  }
  return "offline";
}

export function hasValidCoordinates(
  vehicle: Pick<LiveVehicle, "latitude" | "longitude">,
): vehicle is { latitude: number; longitude: number } {
  return (
    typeof vehicle.latitude === "number" &&
    Number.isFinite(vehicle.latitude) &&
    typeof vehicle.longitude === "number" &&
    Number.isFinite(vehicle.longitude) &&
    !(vehicle.latitude === 0 && vehicle.longitude === 0)
  );
}

export function computeBearingDeg(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const lat1 = toRad(fromLat);
  const lat2 = toRad(toLat);
  const dLng = toRad(toLng - fromLng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export function updateVehicleTracks(
  prev: Record<string, VehicleTrack>,
  vehicles: LiveVehicle[],
): Record<string, VehicleTrack> {
  let changed = false;
  const next: Record<string, VehicleTrack> = { ...prev };

  for (const vehicle of vehicles) {
    if (!hasValidCoordinates(vehicle)) {
      continue;
    }
    const coord: [number, number] = [vehicle.latitude, vehicle.longitude];
    const existing = prev[vehicle.vehicleId];

    if (!existing) {
      next[vehicle.vehicleId] = { points: [coord], bearing: 0 };
      changed = true;
      continue;
    }

    const last = existing.points[existing.points.length - 1];
    if (last && last[0] === coord[0] && last[1] === coord[1]) {
      continue;
    }

    const bearing = last
      ? computeBearingDeg(last[0], last[1], coord[0], coord[1])
      : existing.bearing;
    const points = [...existing.points, coord].slice(-MAX_TRAIL_POINTS);
    next[vehicle.vehicleId] = { points, bearing };
    changed = true;
  }

  return changed ? next : prev;
}

export function formatIst(utcIso: string | null): string {
  if (!utcIso) {
    return "Never";
  }
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) {
    return "Invalid time";
  }
  return `${istFormatter.format(date)} IST`;
}

export function mergeLocationUpdate(
  vehicles: LiveVehicle[],
  update: LocationUpdatePayload,
  nowMs: number = Date.now(),
): LiveVehicle[] {
  const incomingTs = Date.parse(update.deviceTimestamp);
  const idx = vehicles.findIndex((v) => v.vehicleId === update.vehicleId);
  const computedStatus = computeVehicleStatus(update.receivedAt, nowMs);

  if (idx === -1) {
    return [
      ...vehicles,
      {
        vehicleId: update.vehicleId,
        vehicleNumber: update.vehicleNumber,
        vehicleName: update.vehicleName,
        vehicleType: "",
        deviceId: update.deviceId,
        deviceName: update.deviceName,
        latitude: update.latitude,
        longitude: update.longitude,
        speed: update.speed,
        deviceTimestamp: update.deviceTimestamp,
        receivedAt: update.receivedAt,
        status: computedStatus,
      },
    ];
  }

  const existing = vehicles[idx];
  const existingTs = existing.deviceTimestamp
    ? Date.parse(existing.deviceTimestamp)
    : Number.NaN;

  // Ignore delayed/out-of-order packets so newer positions are never overwritten.
  if (!Number.isNaN(existingTs) && !Number.isNaN(incomingTs) && incomingTs < existingTs) {
    return vehicles;
  }

  const next = vehicles.slice();
  next[idx] = {
    ...existing,
    vehicleNumber: update.vehicleNumber,
    vehicleName: update.vehicleName,
    deviceId: update.deviceId,
    deviceName: update.deviceName,
    latitude: update.latitude,
    longitude: update.longitude,
    speed: update.speed,
    deviceTimestamp: update.deviceTimestamp,
    receivedAt: update.receivedAt,
    status: computedStatus,
  };
  return next;
}
