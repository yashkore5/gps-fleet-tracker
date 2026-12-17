import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { Geofence } from "../models/Geofence";
import { Trip } from "../models/Trip";
import { Vehicle } from "../models/Vehicle";

const tripsRouter = Router();

const objectIdString = z
  .string()
  .trim()
  .refine((val) => Types.ObjectId.isValid(val), "Invalid ObjectId");

const tripStatusEnum = z.enum(["scheduled", "active", "completed", "cancelled"]);

function parseValidDate(val: string): Date | null {
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

const dateInputSchema = z
  .string()
  .trim()
  .min(1)
  .transform((val, ctx) => {
    const parsed = parseValidDate(val);
    if (!parsed) {
      ctx.addIssue({ code: "custom", message: "Invalid date/time string" });
      return z.NEVER;
    }
    return parsed;
  });

const createTripSchema = z.object({
  vehicleId: objectIdString,
  driverName: z.string().trim().min(1, "driverName is required").max(80),
  originZoneId: objectIdString,
  destinationZoneId: objectIdString,
  scheduledStart: dateInputSchema,
  notes: z.string().trim().max(500).optional().default(""),
});

const updateTripSchema = z.object({
  driverName: z.string().trim().min(1).max(80).optional(),
  originZoneId: objectIdString.optional(),
  destinationZoneId: objectIdString.optional(),
  scheduledStart: dateInputSchema.optional(),
  actualStart: dateInputSchema.nullable().optional(),
  actualEnd: dateInputSchema.nullable().optional(),
  distanceKm: z.number().finite().min(0).optional(),
  status: tripStatusEnum.optional(),
  notes: z.string().trim().max(500).optional(),
});

const listTripsQuerySchema = z.object({
  status: tripStatusEnum.optional(),
  vehicleId: objectIdString.optional(),
});

function serializeTrip(doc: {
  _id: Types.ObjectId;
  vehicleId: unknown;
  driverName: string;
  originZoneId: unknown;
  destinationZoneId: unknown;
  scheduledStart: Date;
  actualStart: Date | null;
  actualEnd: Date | null;
  distanceKm: number;
  status: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  const vehicle = doc.vehicleId as
    | { _id?: Types.ObjectId; vehicleNumber?: string; vehicleName?: string }
    | Types.ObjectId;
  const origin = doc.originZoneId as
    | { _id?: Types.ObjectId; name?: string; category?: string }
    | Types.ObjectId;
  const dest = doc.destinationZoneId as
    | { _id?: Types.ObjectId; name?: string; category?: string }
    | Types.ObjectId;

  const extractId = (ref: unknown) => {
    if (!ref) return "";
    if (typeof ref === "object" && "_id" in ref && ref._id) {
      return String(ref._id);
    }
    return String(ref);
  };

  return {
    id: doc._id.toString(),
    vehicleId: extractId(vehicle),
    vehicleNumber:
      vehicle && typeof vehicle === "object" && "vehicleNumber" in vehicle
        ? vehicle.vehicleNumber ?? null
        : null,
    vehicleName:
      vehicle && typeof vehicle === "object" && "vehicleName" in vehicle
        ? vehicle.vehicleName ?? null
        : null,
    driverName: doc.driverName,
    originZoneId: extractId(origin),
    originZoneName:
      origin && typeof origin === "object" && "name" in origin
        ? origin.name ?? null
        : null,
    destinationZoneId: extractId(dest),
    destinationZoneName:
      dest && typeof dest === "object" && "name" in dest
        ? dest.name ?? null
        : null,
    scheduledStart: doc.scheduledStart,
    actualStart: doc.actualStart,
    actualEnd: doc.actualEnd,
    distanceKm: doc.distanceKm,
    status: doc.status,
    notes: doc.notes,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

tripsRouter.get(
  "/",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = listTripsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const filter: Record<string, unknown> = {};
      if (parsed.data.status) filter.status = parsed.data.status;
      if (parsed.data.vehicleId) {
        filter.vehicleId = new Types.ObjectId(parsed.data.vehicleId);
      }

      const trips = await Trip.find(filter)
        .sort({ scheduledStart: -1, createdAt: -1 })
        .populate("vehicleId", "vehicleNumber vehicleName")
        .populate("originZoneId", "name category")
        .populate("destinationZoneId", "name category")
        .lean();

      res.status(200).json({ trips: trips.map(serializeTrip) });
    } catch (err) {
      next(err);
    }
  },
);

tripsRouter.post(
  "/",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = createTripSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const {
        vehicleId,
        driverName,
        originZoneId,
        destinationZoneId,
        scheduledStart,
        notes,
      } = parsed.data;

      const [vehicleExists, originExists, destExists] = await Promise.all([
        Vehicle.exists({ _id: vehicleId }),
        Geofence.exists({ _id: originZoneId }),
        Geofence.exists({ _id: destinationZoneId }),
      ]);

      if (!vehicleExists) {
        res.status(404).json({ error: `Vehicle "${vehicleId}" not found` });
        return;
      }
      if (!originExists) {
        res.status(404).json({ error: `Origin zone "${originZoneId}" not found` });
        return;
      }
      if (!destExists) {
        res.status(404).json({ error: `Destination zone "${destinationZoneId}" not found` });
        return;
      }

      const created = await Trip.create({
        vehicleId: new Types.ObjectId(vehicleId),
        driverName,
        originZoneId: new Types.ObjectId(originZoneId),
        destinationZoneId: new Types.ObjectId(destinationZoneId),
        scheduledStart,
        notes,
      });

      const populated = await Trip.findById(created._id)
        .populate("vehicleId", "vehicleNumber vehicleName")
        .populate("originZoneId", "name category")
        .populate("destinationZoneId", "name category")
        .lean();

      res.status(201).json({
        trip: populated ? serializeTrip(populated) : serializeTrip(created),
      });
    } catch (err) {
      next(err);
    }
  },
);

tripsRouter.patch(
  "/:id",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ error: "Invalid trip id" });
        return;
      }

      const parsed = updateTripSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues,
        });
        return;
      }

      const trip = await Trip.findById(id);
      if (!trip) {
        res.status(404).json({ error: `Trip "${id}" not found` });
        return;
      }

      const data = parsed.data;
      if (data.originZoneId !== undefined) {
        const exists = await Geofence.exists({ _id: data.originZoneId });
        if (!exists) {
          res.status(404).json({ error: `Origin zone "${data.originZoneId}" not found` });
          return;
        }
        trip.originZoneId = new Types.ObjectId(data.originZoneId);
      }
      if (data.destinationZoneId !== undefined) {
        const exists = await Geofence.exists({ _id: data.destinationZoneId });
        if (!exists) {
          res.status(404).json({ error: `Destination zone "${data.destinationZoneId}" not found` });
          return;
        }
        trip.destinationZoneId = new Types.ObjectId(data.destinationZoneId);
      }
      if (data.driverName !== undefined) trip.driverName = data.driverName;
      if (data.scheduledStart !== undefined) trip.scheduledStart = data.scheduledStart;
      if (data.actualStart !== undefined) trip.actualStart = data.actualStart;
      if (data.actualEnd !== undefined) trip.actualEnd = data.actualEnd;
      if (data.distanceKm !== undefined) trip.distanceKm = data.distanceKm;
      if (data.notes !== undefined) trip.notes = data.notes;
      if (data.status !== undefined) {
        trip.status = data.status;
        if (data.status === "active" && !trip.actualStart) {
          trip.actualStart = new Date();
        }
        if (data.status === "completed") {
          if (!trip.actualStart) trip.actualStart = trip.scheduledStart;
          if (!trip.actualEnd) trip.actualEnd = new Date();
        }
      }

      await trip.save();
      const populated = await Trip.findById(trip._id)
        .populate("vehicleId", "vehicleNumber vehicleName")
        .populate("originZoneId", "name category")
        .populate("destinationZoneId", "name category")
        .lean();

      res.status(200).json({
        trip: populated ? serializeTrip(populated) : serializeTrip(trip),
      });
    } catch (err) {
      next(err);
    }
  },
);

tripsRouter.delete(
  "/:id",
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!Types.ObjectId.isValid(id)) {
        res.status(400).json({ error: "Invalid trip id" });
        return;
      }

      const deleted = await Trip.findByIdAndDelete(id).lean();
      if (!deleted) {
        res.status(404).json({ error: `Trip "${id}" not found` });
        return;
      }

      res.status(200).json({ deleted: true, id });
    } catch (err) {
      next(err);
    }
  },
);

export default tripsRouter;
