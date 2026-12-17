import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { Types } from "mongoose";
import { z } from "zod";
import {
  DEFAULT_MIN_STOP_SEC,
  DEFAULT_MIN_TRIP_BREAK_SEC,
  getFleetDailyReport,
  getMultiPeriodAnalytics,
  istDateToUtcRange,
} from "../services/history.service";
import { generateFleetReportExport } from "../services/reportExport.service";

const reportsRouter = Router();

function optionalPositiveInt(defaultValue: number, name: string) {
  return z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (val === undefined || val === "") {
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

function isValidIstDate(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  try {
    istDateToUtcRange(val);
    return true;
  } catch {
    return false;
  }
}

const istDateSchema = z
  .string()
  .trim()
  .refine(isValidIstDate, "Invalid YYYY-MM-DD calendar date");

const dailyReportQuerySchema = z.object({
  date: istDateSchema.optional(),
  minStopSec: optionalPositiveInt(DEFAULT_MIN_STOP_SEC, "minStopSec"),
  minTripBreakSec: optionalPositiveInt(
    DEFAULT_MIN_TRIP_BREAK_SEC,
    "minTripBreakSec",
  ),
});

function optionalBooleanQuery(defaultValue: boolean, name: string) {
  return z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (val === undefined || val === "") {
        return defaultValue;
      }
      if (val === "true") return true;
      if (val === "false") return false;
      ctx.addIssue({
        code: "custom",
        message: `${name} must be "true" or "false"`,
      });
      return z.NEVER;
    });
}

const analyticsBaseFields = {
  mode: z.enum(["daily", "range", "monthly", "yearly"]).default("daily"),
  date: istDateSchema.optional(),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  year: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "year must be YYYY")
    .optional(),
  vehicleIds: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((val, ctx) => {
      if (val === undefined) return undefined;
      const rawList = Array.isArray(val) ? val : val.split(",");
      const ids = rawList.map((s) => s.trim()).filter(Boolean);
      if (ids.length === 0) return undefined;
      for (const id of ids) {
        if (!Types.ObjectId.isValid(id)) {
          ctx.addIssue({
            code: "custom",
            message: `Invalid vehicleId "${id}"`,
          });
          return z.NEVER;
        }
      }
      return ids;
    }),
  minStopSec: optionalPositiveInt(DEFAULT_MIN_STOP_SEC, "minStopSec"),
  minTripBreakSec: optionalPositiveInt(
    DEFAULT_MIN_TRIP_BREAK_SEC,
    "minTripBreakSec",
  ),
};

function validateAnalyticsRange(
  data: {
    mode: "daily" | "range" | "monthly" | "yearly";
    from?: string;
    to?: string;
  },
  ctx: z.RefinementCtx,
): void {
  if (data.mode === "range") {
    if (data.from !== undefined && !isValidIstDate(data.from)) {
      ctx.addIssue({
        code: "custom",
        message: "from must be YYYY-MM-DD",
        path: ["from"],
      });
    }
    if (data.to !== undefined && !isValidIstDate(data.to)) {
      ctx.addIssue({
        code: "custom",
        message: "to must be YYYY-MM-DD",
        path: ["to"],
      });
    }
    if (
      data.from !== undefined &&
      data.to !== undefined &&
      isValidIstDate(data.from) &&
      isValidIstDate(data.to)
    ) {
      if (data.from > data.to) {
        ctx.addIssue({
          code: "custom",
          message: "from must be earlier than or equal to to",
          path: ["from"],
        });
      } else {
        const days =
          Math.round(
            (new Date(`${data.to}T00:00:00Z`).getTime() -
              new Date(`${data.from}T00:00:00Z`).getTime()) /
              86_400_000,
          ) + 1;
        if (days > 31) {
          ctx.addIssue({
            code: "custom",
            message: "Custom range cannot exceed 31 days",
            path: ["to"],
          });
        }
      }
    }
  }

  if (data.mode === "monthly") {
    const monthRe = /^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/;
    if (data.from !== undefined && !monthRe.test(data.from)) {
      ctx.addIssue({
        code: "custom",
        message: "from must be YYYY-MM or YYYY-MM-DD",
        path: ["from"],
      });
    }
    if (data.to !== undefined && !monthRe.test(data.to)) {
      ctx.addIssue({
        code: "custom",
        message: "to must be YYYY-MM or YYYY-MM-DD",
        path: ["to"],
      });
    }
    if (data.from && data.to && monthRe.test(data.from) && monthRe.test(data.to)) {
      const fm = data.from.slice(0, 7);
      const tm = data.to.slice(0, 7);
      if (fm > tm) {
        ctx.addIssue({
          code: "custom",
          message: "from month must be earlier than or equal to to month",
          path: ["from"],
        });
      } else {
        const [fy, fmo] = fm.split("-").map(Number);
        const [ty, tmo] = tm.split("-").map(Number);
        const months = (ty - fy) * 12 + (tmo - fmo) + 1;
        if (months > 24) {
          ctx.addIssue({
            code: "custom",
            message: "Monthly range cannot exceed 24 months",
            path: ["to"],
          });
        }
      }
    }
  }
}

const analyticsQuerySchema = z
  .object(analyticsBaseFields)
  .superRefine(validateAnalyticsRange);

const exportReportQuerySchema = z
  .object({
    ...analyticsBaseFields,
    format: z.enum(["xlsx", "csv"]).default("xlsx"),
    timeFormat: z.enum(["12h", "24h"]).default("12h"),
    hideEmptyPeriods: optionalBooleanQuery(true, "hideEmptyPeriods"),
    perVehicleSheets: optionalBooleanQuery(false, "perVehicleSheets"),
  })
  .superRefine(validateAnalyticsRange);

reportsRouter.get(
  "/daily",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = dailyReportQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const report = await getFleetDailyReport(parsed.data);
      res.status(200).json(report);
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.get(
  "/analytics",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = analyticsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const report = await getMultiPeriodAnalytics(parsed.data);
      res.status(200).json(report);
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.get(
  "/export",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = exportReportQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const {
        format,
        timeFormat,
        hideEmptyPeriods,
        perVehicleSheets,
        ...analyticsOptions
      } = parsed.data;

      const report = await getMultiPeriodAnalytics(analyticsOptions);
      const exported = await generateFleetReportExport(report, {
        format,
        timeFormat,
        hideEmptyPeriods,
        perVehicleSheets,
      });

      res.setHeader("Content-Type", exported.contentType);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${exported.filename}"`,
      );
      res.setHeader("Cache-Control", "no-store");
      res.status(200).send(Buffer.from(exported.buffer));
    } catch (err) {
      next(err);
    }
  },
);

export default reportsRouter;
