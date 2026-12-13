import { Schema, Types, model } from "mongoose";

export interface IGeoPoint {
  type: "Point";
  coordinates: [number, number]; // [longitude, latitude]
}

export interface IGpsTelemetry {
  deviceId: string;
  vehicleId: Types.ObjectId;
  location: IGeoPoint;
  speed: number;
  heading?: number;
  altitude?: number;
  satellites?: number;
  batteryVoltage?: number;
  deviceTimestamp: Date;
  receivedAt: Date;
}

const geoPointSchema = new Schema<IGeoPoint>(
  {
    type: {
      type: String,
      enum: ["Point"],
      required: true,
      default: "Point",
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: (coords: number[]) => coords.length === 2,
        message: "Point coordinates must be [longitude, latitude]",
      },
    },
  },
  { _id: false },
);

const gpsTelemetrySchema = new Schema<IGpsTelemetry>(
  {
    deviceId: {
      type: String,
      required: true,
      trim: true,
    },
    vehicleId: {
      type: Schema.Types.ObjectId,
      ref: "Vehicle",
      required: true,
    },
    location: {
      type: geoPointSchema,
      required: true,
    },
    speed: {
      type: Number,
      required: true,
      min: 0,
    },
    heading: {
      type: Number,
    },
    altitude: {
      type: Number,
    },
    satellites: {
      type: Number,
    },
    batteryVoltage: {
      type: Number,
    },
    deviceTimestamp: {
      type: Date,
      required: true,
    },
    receivedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  { collection: "gpsTelemetry" },
);

gpsTelemetrySchema.index({ location: "2dsphere" });
gpsTelemetrySchema.index({ deviceId: 1, deviceTimestamp: -1 }, { unique: true });
gpsTelemetrySchema.index({ vehicleId: 1, deviceTimestamp: -1 });

export const GpsTelemetry = model<IGpsTelemetry>("GpsTelemetry", gpsTelemetrySchema);
