import { Schema, Types, model } from "mongoose";

export interface IDailyVehicleSummary {
  vehicleId: Types.ObjectId;
  date: string; // YYYY-MM-DD in Asia/Kolkata
  minStopSec: number;
  minTripBreakSec: number;
  pointCount: number;
  distanceKm: number;
  tripCount: number;
  stopCount: number;
  movingDurationSec: number;
  stoppedDurationSec: number;
  maxSpeedKmh: number;
  avgMovingSpeedKmh: number;
  updatedAt: Date;
}

const dailyVehicleSummarySchema = new Schema<IDailyVehicleSummary>(
  {
    vehicleId: {
      type: Schema.Types.ObjectId,
      ref: "Vehicle",
      required: true,
    },
    date: {
      type: String,
      required: true,
      trim: true,
    },
    minStopSec: {
      type: Number,
      required: true,
    },
    minTripBreakSec: {
      type: Number,
      required: true,
    },
    pointCount: {
      type: Number,
      required: true,
      min: 0,
    },
    distanceKm: {
      type: Number,
      required: true,
      min: 0,
    },
    tripCount: {
      type: Number,
      required: true,
      min: 0,
    },
    stopCount: {
      type: Number,
      required: true,
      min: 0,
    },
    movingDurationSec: {
      type: Number,
      required: true,
      min: 0,
    },
    stoppedDurationSec: {
      type: Number,
      required: true,
      min: 0,
    },
    maxSpeedKmh: {
      type: Number,
      required: true,
      min: 0,
    },
    avgMovingSpeedKmh: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  {
    timestamps: { createdAt: false, updatedAt: true },
    collection: "dailyVehicleSummaries",
  },
);

dailyVehicleSummarySchema.index({ vehicleId: 1, date: 1 }, { unique: true });

export const DailyVehicleSummary = model<IDailyVehicleSummary>(
  "DailyVehicleSummary",
  dailyVehicleSummarySchema,
);
