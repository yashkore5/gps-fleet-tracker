import { once } from "node:events";
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { Device, type DeviceStatus } from "../models/Device";
import { GpsTelemetry } from "../models/GpsTelemetry";
import { LatestLocation } from "../models/LatestLocation";
import { Vehicle } from "../models/Vehicle";
import {
  DEFAULT_MAX_POINTS,
  DEFAULT_MIN_STOP_SEC,
  DEFAULT_MIN_TRIP_BREAK_SEC,
  IST_TIMEZONE,
  getDailyVehicleReport,
  getTodayIstDateString,
  getVehicleHistory,
  isValidCoordinate,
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

const exportQuerySchema = z
  .object({
    from: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "from must be in YYYY-MM-DD format")
      .refine((val) => {
        try {
          istDateToUtcRange(val);
          return true;
        } catch {
          return false;
        }
      }, "Invalid from calendar date")
      .optional(),
    to: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "to must be in YYYY-MM-DD format")
      .refine((val) => {
        try {
          istDateToUtcRange(val);
          return true;
        } catch {
          return false;
        }
      }, "Invalid to calendar date")
      .optional(),
    timeFormat: z.enum(["12h", "24h"]).optional().default("12h"),
  })
  .superRefine((data, ctx) => {
    if (data.from && data.to && data.from > data.to) {
      ctx.addIssue({
        code: "custom",
        message: "from must be earlier than or equal to to",
        path: ["from"],
      });
    }
  });

const exportIstFormatters: Record<"12h" | "24h", Intl.DateTimeFormat> = {
  "12h": new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }),
  "24h": new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }),
};

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

trackingRouter.get(
  "/:vehicleId/export",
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

      const parsedQuery = exportQuerySchema.safeParse(req.query);
      if (!parsedQuery.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsedQuery.error.issues,
        });
        return;
      }

      const { vehicleId } = parsedParams.data;
      const vehicle = await Vehicle.findById(vehicleId)
        .select("vehicleNumber")
        .lean();
      if (!vehicle) {
        res.status(404).json({ error: `Vehicle "${vehicleId}" not found` });
        return;
      }

      const todayIst = getTodayIstDateString();
      const fromDate = parsedQuery.data.from ?? parsedQuery.data.to ?? todayIst;
      const toDate = parsedQuery.data.to ?? parsedQuery.data.from ?? todayIst;
      if (fromDate > toDate) {
        res.status(400).json({ error: "from must be earlier than or equal to to" });
        return;
      }

      const utcFrom = istDateToUtcRange(fromDate).from;
      const utcTo = istDateToUtcRange(toDate).to;
      const formatter = exportIstFormatters[parsedQuery.data.timeFormat];
      const safeVehicle = vehicle.vehicleNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
      const filename = `${safeVehicle}-${fromDate}-to-${toDate}-gps.csv`;

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("Cache-Control", "no-store");

      const cursor = GpsTelemetry.find({
        vehicleId: vehicle._id,
        deviceTimestamp: { $gte: utcFrom, $lte: utcTo },
      })
        .select("location.coordinates speed deviceTimestamp")
        .sort({ deviceTimestamp: 1 })
        .lean()
        .cursor();

      let closed = false;
      req.on("close", () => {
        closed = true;
        void cursor.close();
      });

      const writeLine = async (line: string): Promise<boolean> => {
        if (closed || res.writableEnded) return false;
        const ok = res.write(line);
        if (!ok && !closed) {
          await once(res, "drain");
        }
        return !closed;
      };

      try {
        await writeLine("Timestamp (IST),Latitude,Longitude,Speed (km/h)\r\n");

        for await (const doc of cursor) {
          if (closed) break;
          const coords = doc.location?.coordinates;
          if (!Array.isArray(coords) || coords.length !== 2) continue;
          const [lng, lat] = coords;
          if (!isValidCoordinate(lat, lng)) continue;
          const speed = typeof doc.speed === "number" && Number.isFinite(doc.speed) ? doc.speed : 0;
          const tsStr = formatter.format(doc.deviceTimestamp).replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());
          const line = `${escapeCsvCell(tsStr)},${lat.toFixed(6)},${lng.toFixed(6)},${speed.toFixed(1)}\r\n`;
          const canContinue = await writeLine(line);
          if (!canContinue) break;
        }
      } finally {
        await cursor.close().catch(() => undefined);
        if (!res.writableEnded) {
          res.end();
        }
      }
    } catch (err) {
      if (!res.headersSent) {
        next(err);
      } else {
        res.end();
      }
    }
  },
);

export default trackingRouter;
