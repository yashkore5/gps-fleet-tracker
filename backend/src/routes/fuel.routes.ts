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
import { getTodayIstDateString, getVehicleHistory, toIstDateString } from "../services/history.service";
import {
  buildSpreadsheetBuffer,
  normalizeRowKeys,
  parseExcelOrStringDate,
  parseExcelOrStringTime,
  parseSpreadsheetBuffer,
  pickOptionalNumber,
  pickString,
  resolveIstDateTime,
} from "../utils/bulkImport";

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
      : vehicle && typeof vehicle !== "object"
        ? String(vehicle)
        : "";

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

const bulkFuelRequestSchema = z.object({
  dryRun: z.boolean().optional().default(false),
  rows: z.array(z.record(z.string(), z.unknown())).min(1, "Provide at least one row").max(1000),
});

const parseBulkFileSchema = z.object({
  fileName: z.string().trim().min(1),
  fileBase64: z.string().min(1),
});

interface ValidatedFuelRow {
  rowIndex: number;
  valid: boolean;
  errors: string[];
  normalized: {
    vehicleNumber: string;
    date: string;
    time: string;
    liters: number | null;
    pricePerLiter: number | null;
    totalCost: number | null;
    odometerKm: number | null;
    stationName: string;
    notes: string;
  };
  resolved?: {
    vehicleId: Types.ObjectId;
    dateObj: Date;
    liters: number;
    costPerLiter: number;
    totalCost: number;
    odometerKm?: number;
    stationName: string;
    notes: string;
  };
}

async function validateFuelBulkRows(
  rawRows: Array<Record<string, unknown>>,
): Promise<ValidatedFuelRow[]> {
  const vehicles = await Vehicle.find()
    .select("_id vehicleNumber")
    .lean();
  const vehicleByNumber = new Map(
    vehicles.map((v) => [v.vehicleNumber.trim().toUpperCase(), v]),
  );

  return rawRows.map((raw, idx) => {
    const r = normalizeRowKeys(raw);
    const errors: string[] = [];

    const vehicleNumberRaw = pickString(
      r.vehiclenumber ?? r.vehicle ?? r.vehicleno,
    ).toUpperCase();
    const matchedVehicle = vehicleNumberRaw
      ? vehicleByNumber.get(vehicleNumberRaw)
      : undefined;

    if (!vehicleNumberRaw) {
      errors.push("vehicleNumber is required");
    } else if (!matchedVehicle) {
      errors.push(`Unknown vehicleNumber "${vehicleNumberRaw}"`);
    }

    const rawDate = r.date ?? r.refueldate;
    const rawTime = r.time;
    const parsedDateMeta = parseExcelOrStringDate(rawDate);
    const parsedTimeMeta = parseExcelOrStringTime(rawTime);
    const resolvedDate = resolveIstDateTime(rawDate, rawTime, "12:00:00");
    if (!resolvedDate) {
      errors.push("Invalid date or time (expected YYYY-MM-DD or Excel date)");
    }

    const liters = pickOptionalNumber(r.liters ?? r.qty ?? r.quantity);
    if (liters === undefined || Number.isNaN(liters) || liters <= 0) {
      errors.push("liters must be > 0");
    }

    const pricePerLiter = pickOptionalNumber(
      r.priceperliter ?? r.costperliter ?? r.rate,
    );
    const totalCost = pickOptionalNumber(r.totalcost ?? r.amount ?? r.total);

    if (pricePerLiter !== undefined && (Number.isNaN(pricePerLiter) || pricePerLiter < 0)) {
      errors.push("pricePerLiter must be >= 0");
    }
    if (totalCost !== undefined && (Number.isNaN(totalCost) || totalCost < 0)) {
      errors.push("totalCost must be >= 0");
    }
    if (pricePerLiter === undefined && totalCost === undefined) {
      errors.push("Provide pricePerLiter or totalCost");
    }

    const odometerKm = pickOptionalNumber(r.odometerkm ?? r.odometer);
    if (odometerKm !== undefined && (Number.isNaN(odometerKm) || odometerKm < 0)) {
      errors.push("odometerKm must be >= 0");
    }

    const stationName = pickString(r.stationname ?? r.station).slice(0, 120);
    const notes = pickString(r.notes).slice(0, 500);

    let resolvedPrice: number | null = null;
    let resolvedTotal: number | null = null;
    if (
      liters !== undefined &&
      !Number.isNaN(liters) &&
      liters > 0
    ) {
      if (pricePerLiter !== undefined && !Number.isNaN(pricePerLiter) && pricePerLiter >= 0) {
        resolvedPrice = roundTo(pricePerLiter, 2);
        resolvedTotal =
          totalCost !== undefined && !Number.isNaN(totalCost) && totalCost >= 0
            ? roundTo(totalCost, 2)
            : roundTo(liters * resolvedPrice, 2);
      } else if (totalCost !== undefined && !Number.isNaN(totalCost) && totalCost >= 0) {
        resolvedTotal = roundTo(totalCost, 2);
        resolvedPrice = roundTo(resolvedTotal / liters, 2);
      }
    }

    const displayDate =
      parsedDateMeta.dateStr ??
      (resolvedDate ? toIstDateString(resolvedDate) : pickString(rawDate));
    const displayTime =
      parsedTimeMeta ?? parsedDateMeta.timeStr?.slice(0, 5) ?? "";

    const valid = errors.length === 0 && matchedVehicle !== undefined && resolvedDate !== null && resolvedPrice !== null && resolvedTotal !== null && liters !== undefined;

    return {
      rowIndex: idx + 1,
      valid,
      errors,
      normalized: {
        vehicleNumber: vehicleNumberRaw,
        date: displayDate,
        time: displayTime,
        liters: liters !== undefined && !Number.isNaN(liters) ? roundTo(liters, 2) : null,
        pricePerLiter: resolvedPrice,
        totalCost: resolvedTotal,
        odometerKm:
          odometerKm !== undefined && !Number.isNaN(odometerKm)
            ? roundTo(odometerKm, 1)
            : null,
        stationName,
        notes,
      },
      ...(valid && matchedVehicle && resolvedDate && resolvedPrice !== null && resolvedTotal !== null && liters !== undefined
        ? {
            resolved: {
              vehicleId: matchedVehicle._id,
              dateObj: resolvedDate,
              liters: roundTo(liters, 2),
              costPerLiter: resolvedPrice,
              totalCost: resolvedTotal,
              ...(odometerKm !== undefined && !Number.isNaN(odometerKm)
                ? { odometerKm: roundTo(odometerKm, 1) }
                : {}),
              stationName,
              notes,
            },
          }
        : {}),
    };
  });
}

async function recalculateVehicleFuelMileage(
  vehicleId: Types.ObjectId,
): Promise<void> {
  const logs = await FuelLog.find({ vehicleId })
    .sort({ date: 1, createdAt: 1 })
    .exec();

  let prevOdo: number | null = null;
  let prevDate: Date | null = null;

  for (const log of logs) {
    let gpsDistanceKm: number | null = null;
    if (prevDate && prevDate.getTime() < log.date.getTime()) {
      try {
        const history = await getVehicleHistory({
          vehicleId,
          from: prevDate,
          to: log.date,
          maxPoints: 10000,
        });
        gpsDistanceKm = history.summary.totalDistanceKm;
      } catch {
        gpsDistanceKm = null;
      }
    }

    const nextMileage = calculateMileageKmpl({
      liters: log.liters,
      odometerKm: log.odometerKm,
      previousOdometerKm: prevOdo,
      gpsDistanceKm,
    });
    if (log.calculatedMileageKmpl !== nextMileage) {
      log.calculatedMileageKmpl = nextMileage;
      await log.save();
    }
    prevOdo = log.odometerKm;
    prevDate = log.date;
  }
}

fuelRouter.get(
  "/template",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const format = req.query.format === "csv" ? "csv" : "xlsx";
      const sampleVehicles = await Vehicle.find()
        .select("vehicleNumber")
        .sort({ vehicleNumber: 1 })
        .limit(2)
        .lean();

      const v1 = sampleVehicles[0]?.vehicleNumber ?? "MH02AB1234";
      const v2 = sampleVehicles[1]?.vehicleNumber ?? v1;
      const todayIst = getTodayIstDateString();

      const sampleRows = [
        {
          vehicleNumber: v1,
          date: todayIst,
          time: "09:30",
          liters: 42.5,
          pricePerLiter: 94.8,
          totalCost: 4029,
          odometerKm: 45210,
          stationName: "HPCL Highway Pump",
          notes: "Full tank",
        },
        {
          vehicleNumber: v2,
          date: todayIst,
          time: "14:15",
          liters: 30,
          pricePerLiter: 95.0,
          totalCost: 2850,
          odometerKm: 31840,
          stationName: "IOCL City Depot",
          notes: "",
        },
      ];

      const buffer = buildSpreadsheetBuffer(sampleRows, format, "FuelLogs");
      res.setHeader(
        "Content-Type",
        format === "csv"
          ? "text/csv; charset=utf-8"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="fuel-import-template.${format}"`,
      );
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  },
);

fuelRouter.post(
  "/bulk/parse",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parseBulkFileSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const rawRows = parseSpreadsheetBuffer(parsed.data.fileBase64);
      if (rawRows.length === 0) {
        res.status(400).json({ error: "Uploaded file contains no data rows" });
        return;
      }

      const validated = await validateFuelBulkRows(rawRows);
      const validCount = validated.filter((r) => r.valid).length;
      const errorCount = validated.length - validCount;

      res.status(200).json({
        dryRun: true,
        totalRows: validated.length,
        validCount,
        errorCount,
        insertedCount: 0,
        rows: validated.map(({ rowIndex, valid, errors, normalized }) => ({
          rowIndex,
          valid,
          errors,
          normalized,
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

fuelRouter.post(
  "/bulk",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = bulkFuelRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const { dryRun, rows: rawRows } = parsed.data;
      const validated = await validateFuelBulkRows(rawRows);
      const validRows = validated.filter(
        (r): r is ValidatedFuelRow & { resolved: NonNullable<ValidatedFuelRow["resolved"]> } =>
          r.valid && r.resolved !== undefined,
      );
      const validCount = validRows.length;
      const errorCount = validated.length - validCount;

      if (dryRun) {
        res.status(200).json({
          dryRun: true,
          totalRows: validated.length,
          validCount,
          errorCount,
          insertedCount: 0,
          rows: validated.map(({ rowIndex, valid, errors, normalized }) => ({
            rowIndex,
            valid,
            errors,
            normalized,
          })),
        });
        return;
      }

      if (validRows.length === 0) {
        res.status(400).json({
          error: "No valid fuel rows to import",
          totalRows: validated.length,
          validCount: 0,
          errorCount,
          insertedCount: 0,
          rows: validated.map(({ rowIndex, valid, errors, normalized }) => ({
            rowIndex,
            valid,
            errors,
            normalized,
          })),
        });
        return;
      }

      const sortedValid = validRows
        .slice()
        .sort((a, b) => a.resolved.dateObj.getTime() - b.resolved.dateObj.getTime());

      const affectedVehicleIds = new Set<string>();
      const lastOdoByVehicle = new Map<string, number>();

      for (const row of sortedValid) {
        const vKey = row.resolved.vehicleId.toString();
        affectedVehicleIds.add(vKey);

        let odo = row.resolved.odometerKm;
        if (odo === undefined) {
          if (!lastOdoByVehicle.has(vKey)) {
            const latestPrev = await FuelLog.findOne({
              vehicleId: row.resolved.vehicleId,
              date: { $lte: row.resolved.dateObj },
            })
              .sort({ date: -1, createdAt: -1 })
              .select("odometerKm")
              .lean();
            lastOdoByVehicle.set(vKey, latestPrev?.odometerKm ?? 0);
          }
          odo = lastOdoByVehicle.get(vKey) ?? 0;
        }
        lastOdoByVehicle.set(vKey, odo);

        await FuelLog.create({
          vehicleId: row.resolved.vehicleId,
          date: row.resolved.dateObj,
          liters: row.resolved.liters,
          costPerLiter: row.resolved.costPerLiter,
          totalCost: row.resolved.totalCost,
          odometerKm: odo,
          stationName: row.resolved.stationName,
          calculatedMileageKmpl: null,
          notes: row.resolved.notes,
        });
      }

      await Promise.all(
        Array.from(affectedVehicleIds).map((vId) =>
          recalculateVehicleFuelMileage(new Types.ObjectId(vId)),
        ),
      );

      res.status(201).json({
        dryRun: false,
        totalRows: validated.length,
        validCount,
        errorCount,
        insertedCount: validRows.length,
        rows: validated.map(({ rowIndex, valid, errors, normalized }) => ({
          rowIndex,
          valid,
          errors,
          normalized,
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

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
