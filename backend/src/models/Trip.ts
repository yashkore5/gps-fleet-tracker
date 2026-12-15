import { Schema, Types, model } from "mongoose";

export type TripStatus = "scheduled" | "active" | "completed" | "cancelled";

export interface ITrip {
  vehicleId: Types.ObjectId;
  driverName: string;
  originZoneId: Types.ObjectId;
  destinationZoneId: Types.ObjectId;
  scheduledStart: Date;
  actualStart: Date | null;
  actualEnd: Date | null;
  distanceKm: number;
  status: TripStatus;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const tripSchema = new Schema<ITrip>(
  {
    vehicleId: {
      type: Schema.Types.ObjectId,
      ref: "Vehicle",
      required: true,
    },
    driverName: {
      type: String,
      required: true,
      trim: true,
    },
    originZoneId: {
      type: Schema.Types.ObjectId,
      ref: "Geofence",
      required: true,
    },
    destinationZoneId: {
      type: Schema.Types.ObjectId,
      ref: "Geofence",
      required: true,
    },
    scheduledStart: {
      type: Date,
      required: true,
    },
    actualStart: {
      type: Date,
      default: null,
    },
    actualEnd: {
      type: Date,
      default: null,
    },
    distanceKm: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ["scheduled", "active", "completed", "cancelled"],
      required: true,
      default: "scheduled",
    },
    notes: {
      type: String,
      default: "",
      trim: true,
    },
  },
  { timestamps: true },
);

tripSchema.index({ vehicleId: 1, status: 1, scheduledStart: -1 });

export const Trip = model<ITrip>("Trip", tripSchema);
