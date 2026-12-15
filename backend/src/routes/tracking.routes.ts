import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { Device, type DeviceStatus } from "../models/Device";
import { LatestLocation } from "../models/LatestLocation";
import { Vehicle } from "../models/Vehicle";
import {
  DEFAULT_MAX_POINTS,
  DEFAULT_MIN_STOP_SEC,
  DEFAULT_MIN_TRIP_BREAK_SEC,
  IST_TIMEZONE,
  getDailyVehicleReport,
  getVehicleHistory,
  istDateToUtcRange,
  type TripAnalyticsResult,
} from "../services/history.service";
import { computeHeartbeatStatus } from "../services/telemetry.service";

const trackingRouter = Router();

const historyParamsSchema = z.object({
  vehicleId: z
    .string()
    .trim()
    .refine((val) => Types.ObjectId.isValid(val), "Invalid vehicleId"),
});

function optionalPositiveInt(defaultValue: number, name: string) {
  return z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (val === undefined) {
        return defaultValue;
      }
      if (!/^\d+$/.test(val)) {
        ctx.addIssue({
          code: "custom",
          message: `${name} must be a positive integer`,
        });
        return z.NEVER;
      }
      const parsed = Number(val);
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        ctx.addIssue({
          code: "custom",
          message: `${name} must be >= 1`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

const historyQuerySchema = z
  .object({
    date: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be in YYYY-MM-DD format")
      .refine((val) => {
        try {
          istDateToUtcRange(val);
          return true;
        } catch {
          return false;
        }
      }, "Invalid calendar date")
      .optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    minStopSec: optionalPositiveInt(DEFAULT_MIN_STOP_SEC, "minStopSec"),
    minTripBreakSec: optionalPositiveInt(
      DEFAULT_MIN_TRIP_BREAK_SEC,
      "minTripBreakSec",
    ),
    maxPoints: optionalPositiveInt(DEFAULT_MAX_POINTS, "maxPoints"),
  })
  .superRefine((data, ctx) => {
    if (
      data.date !== undefined &&
      (data.from !== undefined || data.to !== undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Provide either date or from/to, not both",
        path: ["date"],
      });
    }
    if ((data.from !== undefined) !== (data.to !== undefined)) {
      ctx.addIssue({
        code: "custom",
        message: "Both from and to are required when specifying a custom range",
        path: [data.from === undefined ? "from" : "to"],
      });
    }
    if (
      data.from !== undefined &&
      data.to !== undefined &&
      new Date(data.from).getTime() > new Date(data.to).getTime()
    ) {
      ctx.addIssue({
        code: "custom",
        message: "from must be earlier than or equal to to",
        path: ["from"],
      });
    }
  });

interface LiveVehicleTracking {
  vehicleId: string;
  vehicleNumber: string;
  vehicleName: string;
  vehicleType: string;
  deviceId: string | null;
  deviceName: string | null;
  latitude: number | null;
  longitude: number | null;
  speed: number | null;
  deviceTimestamp: Date | null;
  receivedAt: Date | null;
  status: DeviceStatus;
}

trackingRouter.get(
  "/live",
  async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const [vehicles, devices, latestLocations] = await Promise.all([
        Vehicle.find()
          .select("vehicleNumber vehicleName vehicleType")
          .sort({ vehicleNumber: 1 })
          .lean(),
        Device.find({ vehicleId: { $ne: null } })
          .select("deviceId deviceName vehicleId lastSeenAt")
          .lean(),
        LatestLocation.find()
          .select(
            "vehicleId deviceId latitude longitude speed deviceTimestamp receivedAt",
          )
          .lean(),
      ]);

      const deviceByVehicleId = new Map<string, (typeof devices)[number]>();
      for (const device of devices) {
        if (device.vehicleId) {
          deviceByVehicleId.set(device.vehicleId.toString(), device);
        }
      }

      const latestByVehicleId = new Map(
        latestLocations.map((loc) => [loc.vehicleId.toString(), loc]),
      );

      const liveVehicles: LiveVehicleTracking[] = vehicles.map((vehicle) => {
        const vehicleId = vehicle._id.toString();
        const device = deviceByVehicleId.get(vehicleId);
        const latest = latestByVehicleId.get(vehicleId);

        return {
          vehicleId,
          vehicleNumber: vehicle.vehicleNumber,
          vehicleName: vehicle.vehicleName,
          vehicleType: vehicle.vehicleType,
          deviceId: device?.deviceId ?? latest?.deviceId ?? null,
          deviceName: device?.deviceName ?? null,
          latitude: latest?.latitude ?? null,
          longitude: latest?.longitude ?? null,
          speed: latest?.speed ?? null,
          deviceTimestamp: latest?.deviceTimestamp ?? null,
          receivedAt: latest?.receivedAt ?? null,
          status: computeHeartbeatStatus(device?.lastSeenAt ?? null),
        };
      });

      res.status(200).json({ vehicles: liveVehicles });
    } catch (err) {
      next(err);
    }
  },
);

trackingRouter.get(
  "/:vehicleId/history",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsedParams = historyParamsSchema.safeParse(req.params);
      if (!parsedParams.success) {
        res.status(400).json({
          error: "Invalid vehicleId",
          details: parsedParams.error.issues,
        });
        return;
      }

      const parsedQuery = historyQuerySchema.safeParse(req.query);
      if (!parsedQuery.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsedQuery.error.issues,
        });
        return;
      }

      const { vehicleId } = parsedParams.data;
      const [vehicle, device] = await Promise.all([
        Vehicle.findById(vehicleId)
          .select("vehicleNumber vehicleName vehicleType status")
          .lean(),
        Device.findOne({ vehicleId }).select("deviceId deviceName").lean(),
      ]);

      if (!vehicle) {
        res.status(404).json({ error: `Vehicle "${vehicleId}" not found` });
        return;
      }

      const {
        date,
        from: rawFrom,
        to: rawTo,
        minStopSec,
        minTripBreakSec,
        maxPoints,
      } = parsedQuery.data;

      let resolvedRange: { from: Date; to: Date };
      let history: TripAnalyticsResult;
      if (rawFrom !== undefined && rawTo !== undefined) {
        resolvedRange = { from: new Date(rawFrom), to: new Date(rawTo) };
        history = await getVehicleHistory({
          vehicleId: vehicle._id,
          from: resolvedRange.from,
          to: resolvedRange.to,
          minStopSec,
          minTripBreakSec,
          maxPoints,
        });
      } else {
        const report = await getDailyVehicleReport({
          vehicleId: vehicle._id,
          date,
          minStopSec,
          minTripBreakSec,
          maxPoints,
        });
        resolvedRange = report.range;
        history = report;
      }

      res.status(200).json({
        vehicle: {
          vehicleId: vehicle._id.toString(),
          vehicleNumber: vehicle.vehicleNumber,
          vehicleName: vehicle.vehicleName,
          vehicleType: vehicle.vehicleType,
          status: vehicle.status,
          deviceId: device?.deviceId ?? null,
          deviceName: device?.deviceName ?? null,
        },
        range: {
          from: resolvedRange.from,
          to: resolvedRange.to,
          timezone: IST_TIMEZONE,
        },
        summary: history.summary,
        trips: history.trips,
        stops: history.stops,
        points: history.points,
      });
    } catch (err) {
      next(err);
    }
  },
);

export default trackingRouter;
