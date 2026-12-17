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
import { getTodayIstDateString, toIstDateString } from "../services/history.service";
import {
  buildSpreadsheetBuffer,
  normalizeRowKeys,
  parseExcelOrStringDate,
  parseSpreadsheetBuffer,
  pickOptionalNumber,
  pickString,
  resolveIstDateTime,
} from "../utils/bulkImport";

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

function normalizeServiceType(raw: unknown): MaintenanceServiceType | null {
  const s = pickString(raw).toLowerCase();
  if (!s) return null;
  if (s === "oil change" || s === "oil") return "Oil Change";
  if (s === "tyres" || s === "tires" || s === "tyre" || s === "tire") return "Tyres";
  if (s === "repair" || s === "repairs") return "Repair";
  if (s === "insurance/puc" || s === "insurance" || s === "puc") return "Insurance/PUC";
  if (s === "general" || s === "service") return "General";
  return null;
}

const bulkMaintRequestSchema = z.object({
  dryRun: z.boolean().optional().default(false),
  rows: z.array(z.record(z.string(), z.unknown())).min(1, "Provide at least one row").max(1000),
});

const parseBulkFileSchema = z.object({
  fileName: z.string().trim().min(1),
  fileBase64: z.string().min(1),
});

interface ValidatedMaintRow {
  rowIndex: number;
  valid: boolean;
  errors: string[];
  normalized: {
    vehicleNumber: string;
    serviceDate: string;
    serviceType: string;
    cost: number | null;
    odometerKm: number | null;
    nextDueDate: string;
    nextDueKm: number | null;
    vendorOrNotes: string;
  };
  resolved?: {
    vehicleId: Types.ObjectId;
    serviceDateObj: Date;
    serviceType: MaintenanceServiceType;
    cost: number;
    odometerKm: number;
    nextDueDateObj: Date | null;
    nextDueOdometerKm: number | null;
    notes: string;
  };
}

async function validateMaintenanceBulkRows(
  rawRows: Array<Record<string, unknown>>,
): Promise<ValidatedMaintRow[]> {
  const [vehicles, maxOdometerMap] = await Promise.all([
    Vehicle.find().select("_id vehicleNumber").lean(),
    getMaxOdometerMap(),
  ]);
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

    const rawServiceDate = r.servicedate ?? r.date;
    const parsedServiceDateMeta = parseExcelOrStringDate(rawServiceDate);
    const serviceDateObj = resolveIstDateTime(rawServiceDate, undefined, "12:00:00");
    if (!serviceDateObj) {
      errors.push("Invalid serviceDate (expected YYYY-MM-DD or Excel date)");
    }

    const rawServiceType = pickString(r.servicetype ?? r.type);
    const serviceType = normalizeServiceType(rawServiceType);
    if (!serviceType) {
      errors.push(
        `Invalid serviceType "${rawServiceType}" (use Oil Change, Tyres, Repair, Insurance/PUC, or General)`,
      );
    }

    const cost = pickOptionalNumber(r.cost ?? r.amount);
    if (cost === undefined || Number.isNaN(cost) || cost < 0) {
      errors.push("cost must be >= 0");
    }

    const odometerRaw = pickOptionalNumber(r.odometerkm ?? r.odometer);
    if (odometerRaw !== undefined && (Number.isNaN(odometerRaw) || odometerRaw < 0)) {
      errors.push("odometerKm must be >= 0");
    }
    const resolvedOdometer =
      odometerRaw !== undefined && !Number.isNaN(odometerRaw)
        ? Math.round(odometerRaw * 10) / 10
        : matchedVehicle
          ? maxOdometerMap.get(matchedVehicle._id.toString()) ?? 0
          : 0;

    const rawNextDueDate = r.nextduedate;
    let nextDueDateObj: Date | null = null;
    let nextDueDateDisplay = "";
    if (rawNextDueDate !== undefined && rawNextDueDate !== null && String(rawNextDueDate).trim() !== "") {
      const parsedDue = parseExcelOrStringDate(rawNextDueDate);
      nextDueDateObj = resolveIstDateTime(rawNextDueDate, undefined, "09:00:00");
      if (!nextDueDateObj) {
        errors.push("Invalid nextDueDate");
      } else {
        nextDueDateDisplay = parsedDue.dateStr ?? toIstDateString(nextDueDateObj);
      }
    }

    const nextDueKmRaw = pickOptionalNumber(r.nextduekm ?? r.nextdueodometerkm);
    if (nextDueKmRaw !== undefined && (Number.isNaN(nextDueKmRaw) || nextDueKmRaw < 0)) {
      errors.push("nextDueKm must be >= 0");
    }
    const nextDueKm =
      nextDueKmRaw !== undefined && !Number.isNaN(nextDueKmRaw)
        ? Math.round(nextDueKmRaw)
        : null;

    const vendorOrNotes = pickString(
      r.vendorornotes ?? r.notes ?? r.vendor,
    ).slice(0, 500);

    const displayServiceDate =
      parsedServiceDateMeta.dateStr ??
      (serviceDateObj ? toIstDateString(serviceDateObj) : pickString(rawServiceDate));

    const valid =
      errors.length === 0 &&
      matchedVehicle !== undefined &&
      serviceDateObj !== null &&
      serviceType !== null &&
      cost !== undefined &&
      !Number.isNaN(cost);

    return {
      rowIndex: idx + 1,
      valid,
      errors,
      normalized: {
        vehicleNumber: vehicleNumberRaw,
        serviceDate: displayServiceDate,
        serviceType: serviceType ?? rawServiceType,
        cost: cost !== undefined && !Number.isNaN(cost) ? Math.round(cost * 100) / 100 : null,
        odometerKm: odometerRaw !== undefined && !Number.isNaN(odometerRaw) ? resolvedOdometer : matchedVehicle ? resolvedOdometer : null,
        nextDueDate: nextDueDateDisplay,
        nextDueKm,
        vendorOrNotes,
      },
      ...(valid && matchedVehicle && serviceDateObj && serviceType && cost !== undefined
        ? {
            resolved: {
              vehicleId: matchedVehicle._id,
              serviceDateObj,
              serviceType,
              cost: Math.round(cost * 100) / 100,
              odometerKm: resolvedOdometer,
              nextDueDateObj,
              nextDueOdometerKm: nextDueKm,
              notes: vendorOrNotes,
            },
          }
        : {}),
    };
  });
}

maintenanceRouter.get(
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
          serviceDate: todayIst,
          serviceType: "Oil Change",
          cost: 3850,
          odometerKm: 45200,
          nextDueDate: "",
          nextDueKm: 55200,
          vendorOrNotes: "Authorized Service Center - 10W40 synthetic",
        },
        {
          vehicleNumber: v2,
          serviceDate: todayIst,
          serviceType: "Insurance/PUC",
          cost: 12500,
          odometerKm: 31800,
          nextDueDate: todayIst,
          nextDueKm: "",
          vendorOrNotes: "Annual renewal",
        },
      ];

      const buffer = buildSpreadsheetBuffer(sampleRows, format, "MaintenanceLogs");
      res.setHeader(
        "Content-Type",
        format === "csv"
          ? "text/csv; charset=utf-8"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="maintenance-import-template.${format}"`,
      );
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  },
);

maintenanceRouter.post(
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

      const validated = await validateMaintenanceBulkRows(rawRows);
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

maintenanceRouter.post(
  "/bulk",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = bulkMaintRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const { dryRun, rows: rawRows } = parsed.data;
      const validated = await validateMaintenanceBulkRows(rawRows);
      const validRows = validated.filter(
        (r): r is ValidatedMaintRow & { resolved: NonNullable<ValidatedMaintRow["resolved"]> } =>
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
          error: "No valid maintenance rows to import",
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

      await MaintenanceLog.insertMany(
        validRows.map((row) => ({
          vehicleId: row.resolved.vehicleId,
          serviceType: row.resolved.serviceType,
          serviceDate: row.resolved.serviceDateObj,
          cost: row.resolved.cost,
          odometerKm: row.resolved.odometerKm,
          nextDueDate: row.resolved.nextDueDateObj,
          nextDueOdometerKm: row.resolved.nextDueOdometerKm,
          notes: row.resolved.notes,
        })),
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
            : vehicle && typeof vehicle !== "object"
              ? String(vehicle)
              : "";
        const currentOdo = vId
          ? maxOdometerMap.get(vId) ?? doc.odometerKm
          : doc.odometerKm;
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
