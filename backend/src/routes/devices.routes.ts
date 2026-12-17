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
import { Vehicle } from "../models/Vehicle";
import { computeHeartbeatStatus } from "../services/telemetry.service";

const devicesRouter = Router();

const createDeviceSchema = z.object({
  deviceId: z.string().trim().min(1, "deviceId is required").max(80),
  deviceName: z.string().trim().min(1, "deviceName is required").max(80),
  vehicleId: z
    .union([
      z
        .string()
        .trim()
        .refine((val) => Types.ObjectId.isValid(val), "Invalid vehicleId"),
      z.null(),
    ])
    .optional()
    .default(null),
});

const updateDeviceSchema = z
  .object({
    deviceName: z.string().trim().min(1, "deviceName cannot be empty").optional(),
    vehicleId: z
      .union([
        z
          .string()
          .trim()
          .refine((val) => Types.ObjectId.isValid(val), "Invalid vehicleId"),
        z.null(),
      ])
      .optional(),
  })
  .refine(
    (data) => data.deviceName !== undefined || data.vehicleId !== undefined,
    { message: "Provide deviceName and/or vehicleId" },
  );

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  );
}

interface DeviceSummary {
  deviceId: string;
  deviceName: string;
  status: DeviceStatus;
  lastSeenAt: Date | null;
  vehicleId: string | null;
}

function toDeviceSummary(doc: {
  deviceId: string;
  deviceName: string;
  lastSeenAt: Date | null;
  vehicleId: Types.ObjectId | null;
}): DeviceSummary {
  return {
    deviceId: doc.deviceId,
    deviceName: doc.deviceName,
    status: computeHeartbeatStatus(doc.lastSeenAt),
    lastSeenAt: doc.lastSeenAt,
    vehicleId: doc.vehicleId ? doc.vehicleId.toString() : null,
  };
}

async function assignDeviceToVehicle(
  deviceId: string,
  nextVehicleId: Types.ObjectId | null,
  now: Date,
): Promise<void> {
  await DeviceAssignment.updateMany(
    { deviceId, unassignedAt: null },
    { $set: { unassignedAt: now } },
  );

  if (nextVehicleId !== null) {
    // Keep 1 active tracker per vehicle by closing any prior device assignment on the target vehicle.
    await Promise.all([
      DeviceAssignment.updateMany(
        { vehicleId: nextVehicleId, deviceId: { $ne: deviceId }, unassignedAt: null },
        { $set: { unassignedAt: now } },
      ),
      Device.updateMany(
        { vehicleId: nextVehicleId, deviceId: { $ne: deviceId } },
        { $set: { vehicleId: null } },
      ),
    ]);

    await DeviceAssignment.create({
      deviceId,
      vehicleId: nextVehicleId,
      assignedAt: now,
      unassignedAt: null,
    });
  }
}

devicesRouter.get(
  "/",
  async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const devices = await Device.find()
        .select("deviceId deviceName status lastSeenAt vehicleId")
        .sort({ deviceId: 1 })
        .lean();

      res.status(200).json({
        devices: devices.map(toDeviceSummary),
      });
    } catch (err) {
      next(err);
    }
  },
);

devicesRouter.post(
  "/",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = createDeviceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const { deviceId, deviceName, vehicleId } = parsed.data;
      const existing = await Device.exists({ deviceId });
      if (existing) {
        res.status(409).json({ error: `Device "${deviceId}" already exists` });
        return;
      }

      let vehicleObjectId: Types.ObjectId | null = null;
      if (vehicleId !== null) {
        const vehicleExists = await Vehicle.exists({ _id: vehicleId });
        if (!vehicleExists) {
          res.status(404).json({ error: `Vehicle "${vehicleId}" not found` });
          return;
        }
        vehicleObjectId = new Types.ObjectId(vehicleId);
      }

      let created;
      try {
        created = await Device.create({
          deviceId,
          deviceName,
          vehicleId: vehicleObjectId,
          status: "offline",
          lastSeenAt: null,
        });
      } catch (err) {
        if (isDuplicateKeyError(err)) {
          res.status(409).json({ error: `Device "${deviceId}" already exists` });
          return;
        }
        throw err;
      }

      if (vehicleObjectId !== null) {
        await assignDeviceToVehicle(created.deviceId, vehicleObjectId, new Date());
      }

      res.status(201).json({ device: toDeviceSummary(created) });
    } catch (err) {
      next(err);
    }
  },
);

devicesRouter.patch(
  "/:deviceId",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deviceId = String(req.params.deviceId ?? "").trim();
      if (!deviceId) {
        res.status(400).json({ error: "deviceId parameter is required" });
        return;
      }

      const parsed = updateDeviceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const device = await Device.findOne({ deviceId });
      if (!device) {
        res.status(404).json({ error: `Device "${deviceId}" not found` });
        return;
      }

      const { deviceName, vehicleId } = parsed.data;
      if (deviceName !== undefined) {
        device.deviceName = deviceName;
      }

      if (vehicleId !== undefined) {
        if (vehicleId !== null) {
          const vehicleExists = await Vehicle.exists({ _id: vehicleId });
          if (!vehicleExists) {
            res.status(404).json({ error: `Vehicle "${vehicleId}" not found` });
            return;
          }
        }

        const prevVehicleId = device.vehicleId
          ? device.vehicleId.toString()
          : null;

        if (prevVehicleId !== vehicleId) {
          const nextObjectId = vehicleId !== null ? new Types.ObjectId(vehicleId) : null;
          await assignDeviceToVehicle(device.deviceId, nextObjectId, new Date());
          device.vehicleId = nextObjectId;
        }
      }

      await device.save();
      res.status(200).json({ device: toDeviceSummary(device) });
    } catch (err) {
      next(err);
    }
  },
);

devicesRouter.delete(
  "/:deviceId",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deviceId = String(req.params.deviceId ?? "").trim();
      if (!deviceId) {
        res.status(400).json({ error: "deviceId parameter is required" });
        return;
      }

      const deleted = await Device.findOneAndDelete({ deviceId }).lean();
      if (!deleted) {
        res.status(404).json({ error: `Device "${deviceId}" not found` });
        return;
      }

      await DeviceAssignment.updateMany(
        { deviceId: deleted.deviceId, unassignedAt: null },
        { $set: { unassignedAt: new Date() } },
      );

      res.status(200).json({ deleted: true, deviceId: deleted.deviceId });
    } catch (err) {
      next(err);
    }
  },
);

export default devicesRouter;
