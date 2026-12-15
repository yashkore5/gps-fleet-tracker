import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { z } from "zod";
import {
  DEFAULT_MIN_STOP_SEC,
  DEFAULT_MIN_TRIP_BREAK_SEC,
  getFleetDailyReport,
  istDateToUtcRange,
} from "../services/history.service";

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

const dailyReportQuerySchema = z.object({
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
  minStopSec: optionalPositiveInt(DEFAULT_MIN_STOP_SEC, "minStopSec"),
  minTripBreakSec: optionalPositiveInt(
    DEFAULT_MIN_TRIP_BREAK_SEC,
    "minTripBreakSec",
  ),
});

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

export default reportsRouter;
