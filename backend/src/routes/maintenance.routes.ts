import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { FuelLog } from "../models/FuelLog";
import {
  MaintenanceLog,
  type MaintenanceServiceType,
} from "../models/MaintenanceLog";
import { Vehicle } from "../models/Vehicle";

const maintenanceRouter = Router();

export type MaintenanceReminderStatus = "ok" | "due_soon" | "overdue";

const DUE_SOON_DAYS = 7;
const DUE_SOON_KM = 500;
const MS_PER_DAY = 86_400_000;

const objectIdString = z
  .string()
  .trim()
  .refine((val) => Types.ObjectId.isValid(val), "Invalid ObjectId");

const serviceTypeEnum = z.enum([
  "Oil Change",
  "Tyres",
  "Repair",
  "Insurance/PUC",
  "General",
]);

const dateInputSchema = z
  .string()
  .trim()
  .min(1)
  .transform((val, ctx) => {
    const parsed = new Date(val);
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({ code: "custom", message: "Invalid date string" });
      return z.NEVER;
    }
    return parsed;
  });

const createMaintenanceSchema = z.object({
  vehicleId: objectIdString,
  serviceType: serviceTypeEnum,
  serviceDate: dateInputSchema,
  cost: z.number().finite().min(0),
  odometerKm: z.number().finite().min(0),
  nextDueDate: dateInputSchema.nullable().optional().default(null),
  nextDueOdometerKm: z.number().finite().min(0).nullable().optional().default(null),
  notes: z.string().trim().max(500).optional().default(""),
});

const updateMaintenanceSchema = z.object({
  serviceType: serviceTypeEnum.optional(),
  serviceDate: dateInputSchema.optional(),
  cost: z.number().finite().min(0).optional(),
  odometerKm: z.number().finite().min(0).optional(),
  nextDueDate: dateInputSchema.nullable().optional(),
  nextDueOdometerKm: z.number().finite().min(0).nullable().optional(),
  notes: z.string().trim().max(500).optional(),
});

/**
 * Computes reminder status ("ok" | "due_soon" | "overdue") from nextDueDate and nextDueOdometerKm.
 */
export function computeMaintenanceReminderStatus(
  params: {
    nextDueDate: Date | null;
    nextDueOdometerKm: number | null;
  },
  currentVehicleOdometerKm: number | null,
  now: Date = new Date(),
): MaintenanceReminderStatus {
  let status: MaintenanceReminderStatus = "ok";

  if (params.nextDueDate) {
    const diffDays = (params.nextDueDate.getTime() - now.getTime()) / MS_PER_DAY;
    if (diffDays < 0) {
      return "overdue";
    }
    if (diffDays <= DUE_SOON_DAYS) {
      status = "due_soon";
    }
  }

  if (
    params.nextDueOdometerKm !== null &&
    currentVehicleOdometerKm !== null &&
    Number.isFinite(currentVehicleOdometerKm)
  ) {
    if (currentVehicleOdometerKm >= params.nextDueOdometerKm) {
      return "overdue";
    }
    if (params.nextDueOdometerKm - currentVehicleOdometerKm <= DUE_SOON_KM) {
      status = "due_soon";
    }
  }

  return status;
}

function serializeMaintenanceLog(
  doc: {
    _id: Types.ObjectId;
    vehicleId: unknown;
    serviceType: MaintenanceServiceType;
    serviceDate: Date;
    cost: number;
    odometerKm: number;
    nextDueDate: Date | null;
    nextDueOdometerKm: number | null;
    notes: string;
    createdAt: Date;
    updatedAt: Date;
  },
  reminderStatus: MaintenanceReminderStatus,
) {
  const vehicle = doc.vehicleId as
    | { _id?: Types.ObjectId; vehicleNumber?: string; vehicleName?: string }
    | Types.ObjectId;
  const vId =
    vehicle && typeof vehicle === "object" && "_id" in vehicle && vehicle._id
      ? String(vehicle._id)
      : String(vehicle);

  return {
    id: doc._id.toString(),
    vehicleId: vId,
    vehicleNumber:
      vehicle && typeof vehicle === "object" && "vehicleNumber" in vehicle
        ? vehicle.vehicleNumber ?? null
        : null,
    vehicleName:
      vehicle && typeof vehicle === "object" && "vehicleName" in vehicle
        ? vehicle.vehicleName ?? null
        : null,
    serviceType: doc.serviceType,
    serviceDate: doc.serviceDate,
    cost: doc.cost,
    odometerKm: doc.odometerKm,
    nextDueDate: doc.nextDueDate,
    nextDueOdometerKm: doc.nextDueOdometerKm,
    reminderStatus,
    notes: doc.notes,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function getMaxOdometerMap(): Promise<Map<string, number>> {
  const [fuelMax, maintMax] = await Promise.all([
    FuelLog.aggregate<{ _id: Types.ObjectId; maxOdo: number }>([
      { $group: { _id: "$vehicleId", maxOdo: { $max: "$odometerKm" } } },
    ]),
    MaintenanceLog.aggregate<{ _id: Types.ObjectId; maxOdo: number }>([
      { $group: { _id: "$vehicleId", maxOdo: { $max: "$odometerKm" } } },
    ]),
  ]);

  const map = new Map<string, number>();
  for (const row of [...fuelMax, ...maintMax]) {
    const key = row._id.toString();
    map.set(key, Math.max(map.get(key) ?? 0, row.maxOdo ?? 0));
  }
  return map;
}

maintenanceRouter.get(
  "/",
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

      const filter: Record<string, unknown> = {};
      if (rawVehicleId) {
        filter.vehicleId = new Types.ObjectId(rawVehicleId);
      }

      const [logs, maxOdometerMap] = await Promise.all([
        MaintenanceLog.find(filter)
          .sort({ serviceDate: -1, createdAt: -1 })
          .populate("vehicleId", "vehicleNumber vehicleName")
          .lean(),
        getMaxOdometerMap(),
      ]);

      const now = new Date();
      const serialized = logs.map((doc) => {
        const vehicle = doc.vehicleId as
          | { _id?: Types.ObjectId }
          | Types.ObjectId;
        const vId =
          vehicle && typeof vehicle === "object" && "_id" in vehicle && vehicle._id
            ? String(vehicle._id)
            : String(vehicle);
        const currentOdo = maxOdometerMap.get(vId) ?? doc.odometerKm;
        const reminderStatus = computeMaintenanceReminderStatus(
          {
            nextDueDate: doc.nextDueDate,
            nextDueOdometerKm: doc.nextDueOdometerKm,
          },
          currentOdo,
          now,
        );
        return serializeMaintenanceLog(doc, reminderStatus);
      });

      res.status(200).json({ logs: serialized });
    } catch (err) {
      next(err);
    }
  },
);

maintenanceRouter.post(
  "/",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = createMaintenanceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const data = parsed.data;
      const vehicleExists = await Vehicle.exists({ _id: data.vehicleId });
      if (!vehicleExists) {
        res.status(404).json({ error: `Vehicle "${data.vehicleId}" not found` });
        return;
      }

      const created = await MaintenanceLog.create({
        vehicleId: new Types.ObjectId(data.vehicleId),
        serviceType: data.serviceType,
        serviceDate: data.serviceDate,
        cost: data.cost,
        odometerKm: data.odometerKm,
        nextDueDate: data.nextDueDate,
        nextDueOdometerKm: data.nextDueOdometerKm,
        notes: data.notes,
      });

      const [populated, maxOdometerMap] = await Promise.all([
        MaintenanceLog.findById(created._id)
          .populate("vehicleId", "vehicleNumber vehicleName")
          .lean(),
        getMaxOdometerMap(),
      ]);

      const doc = populated ?? created;
      const reminderStatus = computeMaintenanceReminderStatus(
        {
          nextDueDate: doc.nextDueDate,
          nextDueOdometerKm: doc.nextDueOdometerKm,
        },
        maxOdometerMap.get(data.vehicleId) ?? doc.odometerKm,
      );

      res.status(201).json({
        log: serializeMaintenanceLog(doc, reminderStatus),
      });
    } catch (err) {
      next(err);
    }
  },
);

maintenanceRouter.patch(
  "/:id",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ error: "Invalid maintenance log id" });
        return;
      }

      const parsed = updateMaintenanceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const log = await MaintenanceLog.findById(id);
      if (!log) {
        res.status(404).json({ error: `Maintenance log "${id}" not found` });
        return;
      }

      const data = parsed.data;
      if (data.serviceType !== undefined) log.serviceType = data.serviceType;
      if (data.serviceDate !== undefined) log.serviceDate = data.serviceDate;
      if (data.cost !== undefined) log.cost = data.cost;
      if (data.odometerKm !== undefined) log.odometerKm = data.odometerKm;
      if (data.nextDueDate !== undefined) log.nextDueDate = data.nextDueDate;
      if (data.nextDueOdometerKm !== undefined) {
        log.nextDueOdometerKm = data.nextDueOdometerKm;
      }
      if (data.notes !== undefined) log.notes = data.notes;

      await log.save();

      const [populated, maxOdometerMap] = await Promise.all([
        MaintenanceLog.findById(log._id)
          .populate("vehicleId", "vehicleNumber vehicleName")
          .lean(),
        getMaxOdometerMap(),
      ]);

      const doc = populated ?? log;
      const reminderStatus = computeMaintenanceReminderStatus(
        {
          nextDueDate: doc.nextDueDate,
          nextDueOdometerKm: doc.nextDueOdometerKm,
        },
        maxOdometerMap.get(log.vehicleId.toString()) ?? doc.odometerKm,
      );

      res.status(200).json({
        log: serializeMaintenanceLog(doc, reminderStatus),
      });
    } catch (err) {
      next(err);
    }
  },
);

maintenanceRouter.delete(
  "/:id",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ error: "Invalid maintenance log id" });
        return;
      }

      const deleted = await MaintenanceLog.findByIdAndDelete(id).lean();
      if (!deleted) {
        res.status(404).json({ error: `Maintenance log "${id}" not found` });
        return;
      }

      res.status(200).json({ deleted: true, id });
    } catch (err) {
      next(err);
    }
  },
);

export default maintenanceRouter;
