import { Device, type DeviceStatus } from "../models/Device";
import { GpsTelemetry } from "../models/GpsTelemetry";
import { LatestLocation } from "../models/LatestLocation";
import { Vehicle } from "../models/Vehicle";
import { validateTelemetryPayload } from "../mqtt/telemetryValidator";
import type { LocationUpdatePayload } from "../realtime/socket";

const ONLINE_THRESHOLD_MS = 30_000;
const DELAYED_THRESHOLD_MS = 60_000;

export interface ProcessGpsReadingResult {
  accepted: boolean;
  duplicate: boolean;
  latestUpdated: boolean;
  deviceId: string;
  vehicleId: string;
  deviceTimestamp: Date;
  locationUpdate?: LocationUpdatePayload;
}

export function computeHeartbeatStatus(
  lastSeenAt: Date | null,
  now: Date = new Date(),
): DeviceStatus {
  if (!lastSeenAt) {
    return "offline";
  }
  const elapsedMs = now.getTime() - lastSeenAt.getTime();
  if (elapsedMs < ONLINE_THRESHOLD_MS) {
    return "online";
  }
  if (elapsedMs <= DELAYED_THRESHOLD_MS) {
    return "delayed";
  }
  return "offline";
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  );
}

export async function processGpsReading(
  rawPayload: unknown,
): Promise<ProcessGpsReadingResult> {
  const reading = validateTelemetryPayload(rawPayload);

  const device = await Device.findOne({ deviceId: reading.deviceId })
    .select("_id deviceName vehicleId")
    .lean();

  if (!device || !device.vehicleId) {
    throw new Error(
      `Device "${reading.deviceId}" is unknown or not assigned to a vehicle`,
    );
  }

  const receivedAt = new Date();
  const vehicleIdStr = device.vehicleId.toString();

  try {
    await GpsTelemetry.create({
      deviceId: reading.deviceId,
      vehicleId: device.vehicleId,
      location: {
        type: "Point",
        coordinates: [reading.longitude, reading.latitude],
      },
      speed: reading.speed,
      heading: reading.heading,
      altitude: reading.altitude,
      satellites: reading.satellites,
      batteryVoltage: reading.batteryVoltage,
      deviceTimestamp: reading.deviceTimestamp,
      receivedAt,
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      return {
        accepted: false,
        duplicate: true,
        latestUpdated: false,
        deviceId: reading.deviceId,
        vehicleId: vehicleIdStr,
        deviceTimestamp: reading.deviceTimestamp,
      };
    }
    throw err;
  }

  const deviceStatus = computeHeartbeatStatus(receivedAt, receivedAt);

  await Device.updateOne(
    { _id: device._id },
    { $set: { lastSeenAt: receivedAt, status: deviceStatus } },
  );

  const latestFields = {
    deviceId: reading.deviceId,
    latitude: reading.latitude,
    longitude: reading.longitude,
    speed: reading.speed,
    deviceTimestamp: reading.deviceTimestamp,
    receivedAt,
    status: deviceStatus,
  };

  let latestUpdated = false;
  try {
    const result = await LatestLocation.updateOne(
      {
        vehicleId: device.vehicleId,
        deviceTimestamp: { $lt: reading.deviceTimestamp },
      },
      {
        $set: latestFields,
        $setOnInsert: { vehicleId: device.vehicleId },
      },
      { upsert: true },
    );
    latestUpdated = result.modifiedCount > 0 || result.upsertedCount > 0;
  } catch (err) {
    if (!isDuplicateKeyError(err)) {
      throw err;
    }
    // Existing record has deviceTimestamp >= incoming, or lost a concurrent initial upsert.
    const retry = await LatestLocation.updateOne(
      {
        vehicleId: device.vehicleId,
        deviceTimestamp: { $lt: reading.deviceTimestamp },
      },
      { $set: latestFields },
    );
    latestUpdated = retry.modifiedCount > 0;
  }

  let locationUpdate: LocationUpdatePayload | undefined;
  if (latestUpdated) {
    const vehicle = await Vehicle.findById(device.vehicleId)
      .select("vehicleNumber vehicleName")
      .lean();
    if (vehicle) {
      locationUpdate = {
        vehicleId: vehicleIdStr,
        vehicleNumber: vehicle.vehicleNumber,
        vehicleName: vehicle.vehicleName,
        deviceId: reading.deviceId,
        deviceName: device.deviceName,
        latitude: reading.latitude,
        longitude: reading.longitude,
        speed: reading.speed,
        deviceTimestamp: reading.deviceTimestamp,
        receivedAt,
        status: deviceStatus,
      };
    }
  }

  return {
    accepted: true,
    duplicate: false,
    latestUpdated,
    deviceId: reading.deviceId,
    vehicleId: vehicleIdStr,
    deviceTimestamp: reading.deviceTimestamp,
    ...(locationUpdate ? { locationUpdate } : {}),
  };
}
