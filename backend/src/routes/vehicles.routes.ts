import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { Device, type DeviceStatus } from "../models/Device";
import { DeviceAssignment } from "../models/DeviceAssignment";
import { GpsTelemetry } from "../models/GpsTelemetry";
import { LatestLocation } from "../models/LatestLocation";
import { Vehicle, type VehicleStatus } from "../models/Vehicle";
import { computeHeartbeatStatus } from "../services/telemetry.service";

const vehiclesRouter = Router();

const vehicleStatusEnum = z.enum(["active", "inactive"]);

const createVehicleSchema = z.object({
  vehicleNumber: z
    .string()
    .trim()
    .min(1, "vehicleNumber is required")
    .max(40)
    .transform((v) => v.toUpperCase()),
  vehicleName: z.string().trim().min(1, "vehicleName is required").max(80),
  vehicleType: z.string().trim().min(1, "vehicleType is required").max(60),
  status: vehicleStatusEnum.optional().default("active"),
  deviceId: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  deviceName: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

const updateVehicleSchema = z
  .object({
    vehicleNumber: z
      .string()
      .trim()
      .min(1, "vehicleNumber cannot be empty")
      .max(40)
      .transform((v) => v.toUpperCase())
      .optional(),
    vehicleName: z.string().trim().min(1, "vehicleName cannot be empty").max(80).optional(),
    vehicleType: z.string().trim().min(1, "vehicleType cannot be empty").max(60).optional(),
    status: vehicleStatusEnum.optional(),
  })
  .refine(
    (data) =>
      data.vehicleNumber !== undefined ||
      data.vehicleName !== undefined ||
      data.vehicleType !== undefined ||
      data.status !== undefined,
    { message: "Provide at least one field to update" },
  );

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  );
}

interface VehicleDeviceDto {
  deviceId: string;
  deviceName: string;
  status: DeviceStatus;
  lastSeenAt: Date | null;
}

interface VehicleDto {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  vehicleType: string;
  status: VehicleStatus;
  device: VehicleDeviceDto | null;
  createdAt: Date;
  updatedAt: Date;
}

function serializeVehicle(
  doc: {
    _id: Types.ObjectId;
    vehicleNumber: string;
    vehicleName: string;
    vehicleType: string;
    status: VehicleStatus;
    createdAt: Date;
    updatedAt: Date;
  },
  device: {
    deviceId: string;
    deviceName: string;
    lastSeenAt: Date | null;
  } | null,
): VehicleDto {
  return {
    vehicleId: doc._id.toString(),
    vehicleNumber: doc.vehicleNumber,
    vehicleName: doc.vehicleName,
    vehicleType: doc.vehicleType,
    status: doc.status,
    device: device
      ? {
          deviceId: device.deviceId,
          deviceName: device.deviceName,
          status: computeHeartbeatStatus(device.lastSeenAt),
          lastSeenAt: device.lastSeenAt,
        }
      : null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

vehiclesRouter.get(
  "/",
  async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const [vehicles, devices] = await Promise.all([
        Vehicle.find()
          .select("vehicleNumber vehicleName vehicleType status createdAt updatedAt")
          .sort({ vehicleNumber: 1 })
          .lean(),
        Device.find({ vehicleId: { $ne: null } })
          .select("deviceId deviceName vehicleId lastSeenAt")
          .lean(),
      ]);

      const deviceByVehicleId = new Map<string, (typeof devices)[number]>();
      for (const device of devices) {
        if (device.vehicleId) {
          deviceByVehicleId.set(device.vehicleId.toString(), device);
        }
      }

      res.status(200).json({
        vehicles: vehicles.map((v) =>
          serializeVehicle(v, deviceByVehicleId.get(v._id.toString()) ?? null),
        ),
      });
    } catch (err) {
      next(err);
    }
  },
);

vehiclesRouter.post(
  "/",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = createVehicleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const { vehicleNumber, vehicleName, vehicleType, status, deviceId, deviceName } =
        parsed.data;

      const existingVehicle = await Vehicle.exists({ vehicleNumber });
      if (existingVehicle) {
        res.status(409).json({
          error: `Vehicle number "${vehicleNumber}" already exists`,
        });
        return;
      }

      const existingDevice = deviceId ? await Device.findOne({ deviceId }) : null;
      if (existingDevice && existingDevice.vehicleId !== null) {
        res.status(409).json({
          error: `Device "${deviceId}" is already assigned to another vehicle`,
        });
        return;
      }

      let createdVehicle;
      try {
        createdVehicle = await Vehicle.create({
          vehicleNumber,
          vehicleName,
          vehicleType,
          status,
        });
      } catch (err) {
        if (isDuplicateKeyError(err)) {
          res.status(409).json({
            error: `Vehicle number "${vehicleNumber}" already exists`,
          });
          return;
        }
        throw err;
      }

      let linkedDevice: {
        deviceId: string;
        deviceName: string;
        lastSeenAt: Date | null;
      } | null = null;

      if (deviceId) {
        const now = new Date();
        try {
          if (existingDevice) {
            existingDevice.vehicleId = createdVehicle._id;
            if (deviceName) {
              existingDevice.deviceName = deviceName;
            }
            await existingDevice.save();
            await DeviceAssignment.updateMany(
              { deviceId: existingDevice.deviceId, unassignedAt: null },
              { $set: { unassignedAt: now } },
            );
            await DeviceAssignment.create({
              deviceId: existingDevice.deviceId,
              vehicleId: createdVehicle._id,
              assignedAt: now,
              unassignedAt: null,
            });
            linkedDevice = {
              deviceId: existingDevice.deviceId,
              deviceName: existingDevice.deviceName,
              lastSeenAt: existingDevice.lastSeenAt,
            };
          } else {
            const createdDevice = await Device.create({
              deviceId,
              deviceName: deviceName ?? `${vehicleNumber} Tracker`,
              vehicleId: createdVehicle._id,
              status: "offline",
              lastSeenAt: null,
            });
            await DeviceAssignment.create({
              deviceId: createdDevice.deviceId,
              vehicleId: createdVehicle._id,
              assignedAt: now,
              unassignedAt: null,
            });
            linkedDevice = {
              deviceId: createdDevice.deviceId,
              deviceName: createdDevice.deviceName,
              lastSeenAt: createdDevice.lastSeenAt,
            };
          }
        } catch (err) {
          await Vehicle.findByIdAndDelete(createdVehicle._id).catch(() => undefined);
          if (isDuplicateKeyError(err)) {
            res.status(409).json({
              error: `Device "${deviceId}" already exists`,
            });
            return;
          }
          throw err;
        }
      }

      res.status(201).json({
        vehicle: serializeVehicle(createdVehicle, linkedDevice),
      });
    } catch (err) {
      next(err);
    }
  },
);

vehiclesRouter.patch(
  "/:id",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ error: "Invalid vehicle id" });
        return;
      }

      const parsed = updateVehicleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const vehicle = await Vehicle.findById(id);
      if (!vehicle) {
        res.status(404).json({ error: `Vehicle "${id}" not found` });
        return;
      }

      const data = parsed.data;
      if (data.vehicleNumber !== undefined && data.vehicleNumber !== vehicle.vehicleNumber) {
        const dup = await Vehicle.exists({
          vehicleNumber: data.vehicleNumber,
          _id: { $ne: vehicle._id },
        });
        if (dup) {
          res.status(409).json({
            error: `Vehicle number "${data.vehicleNumber}" already exists`,
          });
          return;
        }
        vehicle.vehicleNumber = data.vehicleNumber;
      }

      if (data.vehicleName !== undefined) vehicle.vehicleName = data.vehicleName;
      if (data.vehicleType !== undefined) vehicle.vehicleType = data.vehicleType;
      if (data.status !== undefined) vehicle.status = data.status;

      try {
        await vehicle.save();
      } catch (err) {
        if (isDuplicateKeyError(err)) {
          res.status(409).json({
            error: `Vehicle number "${vehicle.vehicleNumber}" already exists`,
          });
          return;
        }
        throw err;
      }

      const device = await Device.findOne({ vehicleId: vehicle._id })
        .select("deviceId deviceName lastSeenAt")
        .lean();

      res.status(200).json({
        vehicle: serializeVehicle(vehicle, device),
      });
    } catch (err) {
      next(err);
    }
  },
);

vehiclesRouter.delete(
  "/:id",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ error: "Invalid vehicle id" });
        return;
      }

      const vehicleObjectId = new Types.ObjectId(id);
      const deleted = await Vehicle.findByIdAndDelete(vehicleObjectId).lean();
      if (!deleted) {
        res.status(404).json({ error: `Vehicle "${id}" not found` });
        return;
      }

      const now = new Date();
      const deleteHistory = req.query.deleteHistory === "true";

      await Promise.all([
        DeviceAssignment.updateMany(
          { vehicleId: vehicleObjectId, unassignedAt: null },
          { $set: { unassignedAt: now } },
        ),
        Device.updateMany(
          { vehicleId: vehicleObjectId },
          { $set: { vehicleId: null } },
        ),
        LatestLocation.deleteMany({ vehicleId: vehicleObjectId }),
        ...(deleteHistory
          ? [GpsTelemetry.deleteMany({ vehicleId: vehicleObjectId })]
          : []),
      ]);

      res.status(200).json({
        deleted: true,
        id,
        historyDeleted: deleteHistory,
      });
    } catch (err) {
      next(err);
    }
  },
);

export default vehiclesRouter;
