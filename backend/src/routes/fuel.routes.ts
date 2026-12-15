import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { FuelLog } from "../models/FuelLog";
import { MaintenanceLog } from "../models/MaintenanceLog";
import { Vehicle } from "../models/Vehicle";
import { getVehicleHistory } from "../services/history.service";

const fuelRouter = Router();

const objectIdString = z
  .string()
  .trim()
  .refine((val) => Types.ObjectId.isValid(val), "Invalid ObjectId");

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

const createFuelSchema = z.object({
  vehicleId: objectIdString,
  date: dateInputSchema,
  liters: z.number().finite().positive("liters must be > 0"),
  costPerLiter: z.number().finite().min(0),
  totalCost: z.number().finite().min(0).optional(),
  odometerKm: z.number().finite().min(0).optional(),
  stationName: z.string().trim().max(120).optional().default(""),
  notes: z.string().trim().max(500).optional().default(""),
});

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Calculates fuel mileage (km/L) from odometer delta first, falling back to GPS distance when available.
 */
export function calculateMileageKmpl(params: {
  liters: number;
  odometerKm: number;
  previousOdometerKm: number | null;
  gpsDistanceKm?: number | null;
}): number | null {
  if (!Number.isFinite(params.liters) || params.liters <= 0) {
    return null;
  }

  if (
    params.previousOdometerKm !== null &&
    params.odometerKm > params.previousOdometerKm
  ) {
    return roundTo((params.odometerKm - params.previousOdometerKm) / params.liters, 2);
  }

  if (
    typeof params.gpsDistanceKm === "number" &&
    Number.isFinite(params.gpsDistanceKm) &&
    params.gpsDistanceKm > 0
  ) {
    return roundTo(params.gpsDistanceKm / params.liters, 2);
  }

  return null;
}

function serializeFuelLog(doc: {
  _id: Types.ObjectId;
  vehicleId: unknown;
  date: Date;
  liters: number;
  costPerLiter: number;
  totalCost: number;
  odometerKm: number;
  stationName: string;
  calculatedMileageKmpl: number | null;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}) {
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
    date: doc.date,
    liters: doc.liters,
    costPerLiter: doc.costPerLiter,
    totalCost: doc.totalCost,
    odometerKm: doc.odometerKm,
    stationName: doc.stationName,
    calculatedMileageKmpl: doc.calculatedMileageKmpl,
    notes: doc.notes,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

fuelRouter.get(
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

      const [logs, latestFuelByVehicle, latestMaintByVehicle] = await Promise.all([
        FuelLog.find(filter)
          .sort({ date: -1, createdAt: -1 })
          .populate("vehicleId", "vehicleNumber vehicleName")
          .lean(),
        FuelLog.aggregate<{ _id: Types.ObjectId; maxOdometerKm: number }>([
          { $group: { _id: "$vehicleId", maxOdometerKm: { $max: "$odometerKm" } } },
        ]),
        MaintenanceLog.aggregate<{ _id: Types.ObjectId; maxOdometerKm: number }>([
          { $group: { _id: "$vehicleId", maxOdometerKm: { $max: "$odometerKm" } } },
        ]),
      ]);

      const latestOdometerByVehicle: Record<string, number> = {};
      for (const row of [...latestFuelByVehicle, ...latestMaintByVehicle]) {
        const key = row._id.toString();
        latestOdometerByVehicle[key] = Math.max(
          latestOdometerByVehicle[key] ?? 0,
          row.maxOdometerKm ?? 0,
        );
      }

      let totalLiters = 0;
      let totalCost = 0;
      let mileageSum = 0;
      let mileageCount = 0;

      for (const log of logs) {
        totalLiters += log.liters;
        totalCost += log.totalCost;
        if (
          typeof log.calculatedMileageKmpl === "number" &&
          Number.isFinite(log.calculatedMileageKmpl)
        ) {
          mileageSum += log.calculatedMileageKmpl;
          mileageCount++;
        }
      }

      res.status(200).json({
        logs: logs.map(serializeFuelLog),
        summary: {
          totalLiters: roundTo(totalLiters, 2),
          totalCost: roundTo(totalCost, 2),
          avgMileageKmpl:
            mileageCount > 0 ? roundTo(mileageSum / mileageCount, 2) : null,
          logCount: logs.length,
        },
        latestOdometerByVehicle,
      });
    } catch (err) {
      next(err);
    }
  },
);

fuelRouter.post(
  "/",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = createFuelSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const {
        vehicleId,
        date,
        liters,
        costPerLiter,
        totalCost: providedTotalCost,
        odometerKm: providedOdometerKm,
        stationName,
        notes,
      } = parsed.data;

      const vehicleExists = await Vehicle.exists({ _id: vehicleId });
      if (!vehicleExists) {
        res.status(404).json({ error: `Vehicle "${vehicleId}" not found` });
        return;
      }

      const vehicleObjectId = new Types.ObjectId(vehicleId);
      const previousLog = await FuelLog.findOne({
        vehicleId: vehicleObjectId,
        date: { $lte: date },
      })
        .sort({ date: -1, createdAt: -1 })
        .lean();

      let gpsDistanceKm: number | null = null;
      if (previousLog && previousLog.date.getTime() < date.getTime()) {
        try {
          const history = await getVehicleHistory({
            vehicleId: vehicleObjectId,
            from: previousLog.date,
            to: date,
            maxPoints: 10000,
          });
          gpsDistanceKm = history.summary.totalDistanceKm;
        } catch {
          gpsDistanceKm = null;
        }
      }

      const resolvedOdometerKm =
        providedOdometerKm !== undefined
          ? roundTo(providedOdometerKm, 1)
          : roundTo((previousLog?.odometerKm ?? 0) + (gpsDistanceKm ?? 0), 1);

      const calculatedMileageKmpl = calculateMileageKmpl({
        liters,
        odometerKm: resolvedOdometerKm,
        previousOdometerKm: previousLog?.odometerKm ?? null,
        gpsDistanceKm,
      });

      const resolvedTotalCost =
        providedTotalCost !== undefined
          ? roundTo(providedTotalCost, 2)
          : roundTo(liters * costPerLiter, 2);

      const created = await FuelLog.create({
        vehicleId: vehicleObjectId,
        date,
        liters,
        costPerLiter,
        totalCost: resolvedTotalCost,
        odometerKm: resolvedOdometerKm,
        stationName,
        calculatedMileageKmpl,
        notes,
      });

      const populated = await FuelLog.findById(created._id)
        .populate("vehicleId", "vehicleNumber vehicleName")
        .lean();

      res.status(201).json({
        log: populated ? serializeFuelLog(populated) : serializeFuelLog(created),
      });
    } catch (err) {
      next(err);
    }
  },
);

fuelRouter.delete(
  "/:id",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ error: "Invalid fuel log id" });
        return;
      }

      const deleted = await FuelLog.findByIdAndDelete(id).lean();
      if (!deleted) {
        res.status(404).json({ error: `Fuel log "${id}" not found` });
        return;
      }

      res.status(200).json({ deleted: true, id });
    } catch (err) {
      next(err);
    }
  },
);

export default fuelRouter;
