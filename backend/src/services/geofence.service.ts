import { Types } from "mongoose";
import { Alert } from "../models/Alert";
import { Geofence } from "../models/Geofence";
import { Trip } from "../models/Trip";
import { emitAlertNew } from "../realtime/socket";
import {
  getVehicleHistory,
  haversineMeters,
  isValidCoordinate,
} from "./history.service";

export type ZoneTransition = "zone_enter" | "zone_exit" | null;

export function detectZoneTransition(
  wasInside: boolean,
  isInside: boolean,
): ZoneTransition {
  if (!wasInside && isInside) {
    return "zone_enter";
  }
  if (wasInside && !isInside) {
    return "zone_exit";
  }
  return null;
}

export interface EvaluateTelemetryGeofencesInput {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  latitude: number;
  longitude: number;
  deviceTimestamp: Date;
  prevLatitude: number | null;
  prevLongitude: number | null;
}

/**
 * Evaluates active geofences for a newly accepted latest vehicle position.
 * Creates deduplicated Alert records, emits `alert:new`, and auto-transitions matching Trips.
 */
export async function evaluateTelemetryGeofences(
  input: EvaluateTelemetryGeofencesInput,
): Promise<void> {
  if (!isValidCoordinate(input.latitude, input.longitude)) {
    return;
  }

  const geofences = await Geofence.find().lean();
  if (geofences.length === 0) {
    return;
  }

  const vehicleObjId = new Types.ObjectId(input.vehicleId);
  const hasPrev =
    input.prevLatitude !== null &&
    input.prevLongitude !== null &&
    isValidCoordinate(input.prevLatitude, input.prevLongitude);

  const geofenceMap = new Map(geofences.map((g) => [g._id.toString(), g]));

  for (const fence of geofences) {
    const [fenceLng, fenceLat] = fence.center.coordinates;
    const fencePoint = { latitude: fenceLat, longitude: fenceLng };

    const isInsideNow =
      haversineMeters(
        { latitude: input.latitude, longitude: input.longitude },
        fencePoint,
      ) <= fence.radiusMeters;

    const wasInsideBefore = hasPrev
      ? haversineMeters(
          { latitude: input.prevLatitude!, longitude: input.prevLongitude! },
          fencePoint,
        ) <= fence.radiusMeters
      : false;

    const transition = detectZoneTransition(wasInsideBefore, isInsideNow);
    if (!transition) {
      continue;
    }

    const shouldAlert =
      (transition === "zone_enter" && fence.alertOnEnter) ||
      (transition === "zone_exit" && fence.alertOnExit);

    if (shouldAlert) {
      // Prevent duplicate alert spam on initial fix or identical-timestamp replays while allowing re-entry when alertOnExit is false.
      const lastAlert = await Alert.findOne({
        vehicleId: vehicleObjId,
        geofenceId: fence._id,
      })
        .sort({ triggeredAt: -1 })
        .select("type triggeredAt")
        .lean();

      const isDuplicateReplay =
        lastAlert !== null &&
        lastAlert.type === transition &&
        (!hasPrev ||
          lastAlert.triggeredAt.getTime() === input.deviceTimestamp.getTime());

      if (!isDuplicateReplay) {
        const verb = transition === "zone_enter" ? "entered" : "exited";
        const message = `${input.vehicleNumber} (${input.vehicleName}) ${verb} ${fence.name}`;
        const created = await Alert.create({
          vehicleId: vehicleObjId,
          geofenceId: fence._id,
          type: transition,
          message,
          triggeredAt: input.deviceTimestamp,
          isRead: false,
        });

        emitAlertNew({
          id: created._id.toString(),
          vehicleId: input.vehicleId,
          vehicleNumber: input.vehicleNumber,
          vehicleName: input.vehicleName,
          geofenceId: fence._id.toString(),
          geofenceName: fence.name,
          geofenceCategory: fence.category,
          type: created.type,
          message: created.message,
          triggeredAt: created.triggeredAt,
          isRead: created.isRead,
        });
      }
    }

    if (transition === "zone_exit") {
      await Trip.updateMany(
        {
          vehicleId: vehicleObjId,
          originZoneId: fence._id,
          status: "scheduled",
        },
        {
          $set: {
            status: "active",
            actualStart: input.deviceTimestamp,
          },
        },
      );
    }

    if (transition === "zone_enter") {
      const activeTrips = await Trip.find({
        vehicleId: vehicleObjId,
        destinationZoneId: fence._id,
        status: "active",
      }).lean();

      for (const trip of activeTrips) {
        let distanceKm = trip.distanceKm ?? 0;
        const startAt = trip.actualStart ?? trip.scheduledStart;
        if (startAt && startAt.getTime() <= input.deviceTimestamp.getTime()) {
          try {
            const history = await getVehicleHistory({
              vehicleId: vehicleObjId,
              from: startAt,
              to: input.deviceTimestamp,
              maxPoints: 10000,
            });
            if (history.summary.totalDistanceKm > 0) {
              distanceKm = history.summary.totalDistanceKm;
            }
          } catch {
            // Fall back to straight-line distance below if history query fails.
          }
        }

        if (distanceKm <= 0) {
          const originFence = geofenceMap.get(trip.originZoneId.toString());
          if (originFence) {
            const [origLng, origLat] = originFence.center.coordinates;
            distanceKm =
              Math.round(
                (haversineMeters(
                  { latitude: origLat, longitude: origLng },
                  fencePoint,
                ) /
                  1000) *
                  1000,
              ) / 1000;
          }
        }

        await Trip.updateOne(
          { _id: trip._id, status: "active" },
          {
            $set: {
              status: "completed",
              actualEnd: input.deviceTimestamp,
              distanceKm,
            },
          },
        );
      }
    }
  }
}
