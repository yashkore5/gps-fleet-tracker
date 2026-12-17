import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { Alert } from "../models/Alert";

const alertsRouter = Router();

const alertsQuerySchema = z.object({
  unreadOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  vehicleId: z
    .string()
    .trim()
    .refine((val) => Types.ObjectId.isValid(val), "Invalid vehicleId")
    .optional(),
  limit: z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (val === undefined || val === "") return 100;
      if (!/^\d+$/.test(val)) {
        ctx.addIssue({ code: "custom", message: "limit must be a positive integer" });
        return z.NEVER;
      }
      const n = Number(val);
      if (n < 1 || n > 200) {
        ctx.addIssue({ code: "custom", message: "limit must be between 1 and 200" });
        return z.NEVER;
      }
      return n;
    }),
});

alertsRouter.get(
  "/",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = alertsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const { unreadOnly, vehicleId, limit } = parsed.data;
      const filter: Record<string, unknown> = {};
      if (unreadOnly) filter.isRead = false;
      if (vehicleId) filter.vehicleId = new Types.ObjectId(vehicleId);

      const unreadFilter: Record<string, unknown> = { isRead: false };
      if (vehicleId) unreadFilter.vehicleId = new Types.ObjectId(vehicleId);

      const [alerts, unreadCount] = await Promise.all([
        Alert.find(filter)
          .sort({ triggeredAt: -1 })
          .limit(limit)
          .populate("vehicleId", "vehicleNumber vehicleName")
          .populate("geofenceId", "name category")
          .lean(),
        Alert.countDocuments(unreadFilter),
      ]);

      const serialized = alerts.map((doc) => {
        const vehicle = doc.vehicleId as unknown as
          | { _id: Types.ObjectId; vehicleNumber: string; vehicleName: string }
          | null;
        const fence = doc.geofenceId as unknown as
          | { _id: Types.ObjectId; name: string; category: string }
          | null;

        return {
          id: doc._id.toString(),
          vehicleId: vehicle?._id ? vehicle._id.toString() : doc.vehicleId ? String(doc.vehicleId) : "",
          vehicleNumber: vehicle?.vehicleNumber ?? null,
          vehicleName: vehicle?.vehicleName ?? null,
          geofenceId: fence?._id ? fence._id.toString() : doc.geofenceId ? String(doc.geofenceId) : null,
          geofenceName: fence?.name ?? null,
          geofenceCategory: fence?.category ?? null,
          type: doc.type,
          message: doc.message,
          triggeredAt: doc.triggeredAt,
          isRead: doc.isRead,
        };
      });

      res.status(200).json({ alerts: serialized, unreadCount });
    } catch (err) {
      next(err);
    }
  },
);

alertsRouter.patch(
  "/read-all",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawVehicleId =
        typeof req.query.vehicleId === "string"
          ? req.query.vehicleId.trim()
          : undefined;
      if (rawVehicleId && !Types.ObjectId.isValid(rawVehicleId)) {
        res.status(400).json({ error: "Invalid vehicleId" });
        return;
      }

      const filter: Record<string, unknown> = { isRead: false };
      if (rawVehicleId) {
        filter.vehicleId = new Types.ObjectId(rawVehicleId);
      }

      const result = await Alert.updateMany(filter, { $set: { isRead: true } });
      res.status(200).json({ modifiedCount: result.modifiedCount });
    } catch (err) {
      next(err);
    }
  },
);

alertsRouter.patch(
  "/:id/read",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ error: "Invalid alert id" });
        return;
      }

      const updated = await Alert.findByIdAndUpdate(
        id,
        { $set: { isRead: true } },
        { new: true },
      ).lean();

      if (!updated) {
        res.status(404).json({ error: `Alert "${id}" not found` });
        return;
      }

      res.status(200).json({
        alert: {
          id: updated._id.toString(),
          isRead: updated.isRead,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default alertsRouter;
