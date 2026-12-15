import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { Device, type DeviceStatus } from "../models/Device";
import { Geofence, type GeofenceCategory } from "../models/Geofence";
import { LatestLocation } from "../models/LatestLocation";
import { Vehicle } from "../models/Vehicle";
import { haversineMeters, isValidCoordinate } from "../services/history.service";
import { computeHeartbeatStatus } from "../utils/heartbeat";

const geofencesRouter = Router();

const categoryEnum = z.enum(["home", "customer", "fuel", "other"]);

const createGeofenceSchema = z
  .object({
    name: z.string().trim().min(1, "name is required").max(80),
    category: categoryEnum.default("other"),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    radiusMeters: z.number().finite().min(50).max(10000),
    alertOnEnter: z.boolean().optional().default(true),
    alertOnExit: z.boolean().optional().default(true),
  })
  .refine((data) => !(data.latitude === 0 && data.longitude === 0), {
    message: "Coordinates (0, 0) are not allowed",
    path: ["latitude"],
  });

const updateGeofenceSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    category: categoryEnum.optional(),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
    radiusMeters: z.number().finite().min(50).max(10000).optional(),
    alertOnEnter: z.boolean().optional(),
    alertOnExit: z.boolean().optional(),
  })
  .refine(
    (data) =>
      (data.latitude === undefined) === (data.longitude === undefined),
    {
      message: "Provide both latitude and longitude when updating coordinates",
      path: ["latitude"],
    },
  )
  .refine(
    (data) =>
      data.latitude === undefined ||
      data.longitude === undefined ||
      !(data.latitude === 0 && data.longitude === 0),
    {
      message: "Coordinates (0, 0) are not allowed",
      path: ["latitude"],
    },
  );

export interface ZoneOccupancyVehicle {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  deviceId: string | null;
  deviceName: string | null;
  status: DeviceStatus;
  speed: number;
  deviceTimestamp: Date;
}

function serializeGeofence(
  doc: {
    _id: Types.ObjectId;
    name: string;
    category: GeofenceCategory;
    center: { type: "Point"; coordinates: [number, number] };
    radiusMeters: number;
    alertOnEnter: boolean;
    alertOnExit: boolean;
    createdAt: Date;
    updatedAt: Date;
  },
  insideVehicles: ZoneOccupancyVehicle[] = [],
) {
  const [longitude, latitude] = doc.center.coordinates;
  return {
    id: doc._id.toString(),
    name: doc.name,
    category: doc.category,
    latitude,
    longitude,
    center: doc.center,
    radiusMeters: doc.radiusMeters,
    alertOnEnter: doc.alertOnEnter,
    alertOnExit: doc.alertOnExit,
    insideVehicles,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

geofencesRouter.get(
  "/",
  async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const [geofences, vehicles, devices, latestLocations] = await Promise.all([
        Geofence.find().sort({ category: 1, name: 1 }).lean(),
        Vehicle.find().select("vehicleNumber vehicleName").lean(),
        Device.find({ vehicleId: { $ne: null } })
          .select("deviceId deviceName vehicleId lastSeenAt")
          .lean(),
        LatestLocation.find()
          .select("vehicleId deviceId latitude longitude speed deviceTimestamp receivedAt")
          .lean(),
      ]);

      const vehicleById = new Map(
        vehicles.map((v) => [v._id.toString(), v]),
      );
      const deviceByVehicleId = new Map<string, (typeof devices)[number]>();
      for (const d of devices) {
        if (d.vehicleId) {
          deviceByVehicleId.set(d.vehicleId.toString(), d);
        }
      }

      const now = new Date();
      const result = geofences.map((fence) => {
        const [fenceLng, fenceLat] = fence.center.coordinates;
        const insideVehicles: ZoneOccupancyVehicle[] = [];

        for (const loc of latestLocations) {
          if (!isValidCoordinate(loc.latitude, loc.longitude)) {
            continue;
          }
          const dist = haversineMeters(
            { latitude: loc.latitude, longitude: loc.longitude },
            { latitude: fenceLat, longitude: fenceLng },
          );
          if (dist <= fence.radiusMeters) {
            const vId = loc.vehicleId.toString();
            const vehicle = vehicleById.get(vId);
            if (!vehicle) {
              continue;
            }
            const device = deviceByVehicleId.get(vId);
            insideVehicles.push({
              vehicleId: vId,
              vehicleNumber: vehicle.vehicleNumber,
              vehicleName: vehicle.vehicleName,
              deviceId: device?.deviceId ?? loc.deviceId,
              deviceName: device?.deviceName ?? null,
              status: computeHeartbeatStatus(
                device?.lastSeenAt ?? loc.receivedAt ?? null,
                now,
              ),
              speed: loc.speed,
              deviceTimestamp: loc.deviceTimestamp,
            });
          }
        }

        insideVehicles.sort((a, b) =>
          a.vehicleNumber.localeCompare(b.vehicleNumber),
        );
        return serializeGeofence(fence, insideVehicles);
      });

      res.status(200).json({
        geofences: result,
        totalVehicles: vehicles.length,
      });
    } catch (err) {
      next(err);
    }
  },
);

geofencesRouter.post(
  "/",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = createGeofenceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const {
        name,
        category,
        latitude,
        longitude,
        radiusMeters,
        alertOnEnter,
        alertOnExit,
      } = parsed.data;

      const created = await Geofence.create({
        name,
        category,
        center: {
          type: "Point",
          coordinates: [longitude, latitude],
        },
        radiusMeters,
        alertOnEnter,
        alertOnExit,
      });

      res.status(201).json({ geofence: serializeGeofence(created) });
    } catch (err) {
      next(err);
    }
  },
);

geofencesRouter.patch(
  "/:id",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ error: "Invalid geofence id" });
        return;
      }

      const parsed = updateGeofenceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const fence = await Geofence.findById(id);
      if (!fence) {
        res.status(404).json({ error: `Geofence "${id}" not found` });
        return;
      }

      const data = parsed.data;
      if (data.name !== undefined) fence.name = data.name;
      if (data.category !== undefined) fence.category = data.category;
      if (data.latitude !== undefined && data.longitude !== undefined) {
        fence.center = {
          type: "Point",
          coordinates: [data.longitude, data.latitude],
        };
      }
      if (data.radiusMeters !== undefined) fence.radiusMeters = data.radiusMeters;
      if (data.alertOnEnter !== undefined) fence.alertOnEnter = data.alertOnEnter;
      if (data.alertOnExit !== undefined) fence.alertOnExit = data.alertOnExit;

      await fence.save();
      res.status(200).json({ geofence: serializeGeofence(fence) });
    } catch (err) {
      next(err);
    }
  },
);

geofencesRouter.delete(
  "/:id",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ error: "Invalid geofence id" });
        return;
      }

      const deleted = await Geofence.findByIdAndDelete(id).lean();
      if (!deleted) {
        res.status(404).json({ error: `Geofence "${id}" not found` });
        return;
      }

      res.status(200).json({ deleted: true, id });
    } catch (err) {
      next(err);
    }
  },
);

export default geofencesRouter;
