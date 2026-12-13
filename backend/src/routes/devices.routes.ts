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
          const now = new Date();
          await DeviceAssignment.updateMany(
            { deviceId: device.deviceId, unassignedAt: null },
            { $set: { unassignedAt: now } },
          );

          if (vehicleId !== null) {
            const nextObjectId = new Types.ObjectId(vehicleId);
            await DeviceAssignment.create({
              deviceId: device.deviceId,
              vehicleId: nextObjectId,
              assignedAt: now,
              unassignedAt: null,
            });
            device.vehicleId = nextObjectId;
          } else {
            device.vehicleId = null;
          }
        }
      }

      await device.save();
      res.status(200).json({ device: toDeviceSummary(device) });
    } catch (err) {
      next(err);
    }
  },
);

export default devicesRouter;
